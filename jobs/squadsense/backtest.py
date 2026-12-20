"""Backtest: how well would the xP model have predicted real points?

For every gameweek of a season, the model only sees matches played
before that week, predicts each starter's points, and we compare with
what he actually scored. Only players who started (60+ minutes, one
match that week) are scored, because the question is "how good is he
when he plays?". Whether he plays at all is a separate guess the
backtest can't check: old injury news isn't in the data.

Run from jobs/:

    python -m squadsense.backtest                 # current model, every season
    python -m squadsense.backtest --tune          # also search for better weights

What the numbers mean:

- top20: average real points of the model's 20 highest-xP starters each
  week. This is closest to how the app is used (picking players), so
  tuning tries to raise it.
- captain: average real points of the model's single top pick each week.
- slope: how much 1 point of predicted difference turned into real
  difference. 1.0 is ideal; below 1 means predictions are too spread out.
- mae: average gap between predicted and real points.
- bias: average predicted minus real, per position. Near 0 is good.
- buckets: the same bias split by what the player really scored (an
  idea from the OpenFPL paper): blank (2 or fewer), return (3-5), big
  (6-9) and haul (10+). A model can look fine on average while
  missing every haul, and hauls are what win weeks.

Options:

    --elo        start each club from Elo ratings instead of FPL's 1-5 rating
    --odds       blend in bookmaker odds for the coming week
    --horizon 3  also score predictions made 2 and 3 weeks ahead

Elo and odds need the football-data.co.uk files in .data/odds/ (the sync
downloads them; see the README).
"""

import argparse
import dataclasses
import json
import statistics
from contextlib import contextmanager
from copy import deepcopy
from dataclasses import dataclass
from pathlib import Path

from . import crowd
from . import fixtures as fixtures_module
from . import model
from .elo import club_ratings
from .fixtures import FixtureModel, fixtures_by_team_and_week, team_ratings
from .odds import market_goals, parse_matches, season_code
from .past_seasons import current_season, load_season
from .storage import FileStorage

FIRST_TEST_WEEK = 4
# A player is in the all-players pool if he played in one of his last this-many club matches.
POOL_MATCHES = 5  # earlier weeks have almost no history to learn from
TOP_PICKS = 20
POSITION_NAMES = {1: "GK", 2: "DEF", 3: "MID", 4: "FWD"}


@dataclass
class WeekContext:
    """Everything known before one gameweek's matches."""

    week: int
    fixture_model: FixtureModel
    past_histories: dict
    # (ownership, transfers) at the week's deadline (crowd.history_signals), used while crowd.py's weights are set.
    crowd_signals: tuple = ({}, {})


@dataclass
class Prediction:
    week: int
    position: int
    predicted: float
    actual: int
    # 0 for the clubs with the weakest attack rating that week, 1 middle, 2 strongest.
    club_tier: int = 1
    # Minutes he really played that week (all matches added together).
    minutes: int = 90
    # The model's chance he plays 60+ minutes and its expected minutes
    # (None for starters-only runs, which fix both).
    chance_60: float | None = None
    expected_minutes: float | None = None


def season_odds(season, odds_folder):
    """The season's football-data.co.uk rows, or [] if the file wasn't downloaded."""
    start = int(season.name[:4])
    path = Path(odds_folder) / f"E0_{season_code(start)}.csv"
    return parse_matches(path.read_text(encoding="utf-8-sig")) if path.exists() else []


def all_results(odds_folder):
    """Every downloaded season's results, for the Elo ratings."""
    rows = []
    for path in sorted(Path(odds_folder).glob("E0_*.csv")):
        rows.extend(parse_matches(path.read_text(encoding="utf-8-sig")))
    return rows


def first_kickoff(season, week):
    """The date of a gameweek's first match (ISO), or None if unknown."""
    times = [fixture["kickoff_time"] for fixture in season.fixtures if fixture["event"] == week and fixture.get("kickoff_time")]
    return min(times)[:10] if times else None


def week_contexts(season, odds_folder=None, use_elo=False, use_market=False):
    """One WeekContext per testable gameweek, built only from what was known before it.

    With `use_elo`, each club's starting guess comes from Elo ratings as
    of the week's first kick-off. With `use_market`, matches with
    bookmaker odds blend in the odds' expected goals (used only for
    predictions of that same week, since odds for later weeks aren't
    published yet).
    """
    results = all_results(odds_folder) if odds_folder and use_elo else []
    odds_rows = season_odds(season, odds_folder) if odds_folder and use_market else []
    weeks = sorted({row["round"] for rows in season.histories.values() for row in rows})
    contexts = []
    for week in weeks:
        if week < FIRST_TEST_WEEK:
            continue
        past_histories = {player_id: [row for row in rows if row["round"] < week] for player_id, rows in season.histories.items()}
        past_fixtures = [dict(fixture, finished=fixture["finished"] and (fixture["event"] or 99) < week) for fixture in season.fixtures]
        kickoff = first_kickoff(season, week)
        elo = club_ratings(results, season.teams, kickoff) if results and kickoff else None
        market = market_goals(odds_rows, season.teams, season.fixtures, week, week) if odds_rows else {}
        fixture_model = FixtureModel(team_ratings(season.teams, past_fixtures, past_histories, elo), market)
        contexts.append(WeekContext(week, fixture_model, past_histories, crowd.history_signals(season.histories, week)))
    return contexts


def starter_predictions(season, context, target_week=None):
    """Predicted and real points for every player who started once in `target_week`.

    The prediction only uses what `context` knew, so a context from an
    earlier week gives a prediction made further ahead. Odds only exist
    for the coming week, so they're dropped for predictions further out.
    """
    target_week = target_week or context.week
    fixture_model = context.fixture_model if target_week == context.week else FixtureModel(context.fixture_model.ratings)
    schedule = fixtures_by_team_and_week(season.fixtures, target_week, target_week)
    tiers = club_tiers(context.fixture_model.ratings)
    predictions = []
    for player_id, rows in season.histories.items():
        this_week = [row for row in rows if row["round"] == target_week]
        earlier = context.past_histories.get(player_id, [])
        if len(this_week) != 1 or this_week[0]["minutes"] < 60 or not earlier:
            continue
        row = this_week[0]
        player = dict(season.players[player_id], team=row["team"], chance_of_playing_next_round=None)
        # Score him as a starter: the question is how many points he gets when he plays.
        rates = dataclasses.replace(model.player_rates(player, earlier, season.pasts.get(player_id)), chance_60_minutes=1.0, chance_under_60=0.0)
        rates = model.with_crowd({player_id: rates}, context.crowd_signals)[player_id]
        matches = schedule[row["team"]].get(target_week, [])
        predicted = model.expected_points_for_week(player, rates, matches, fixture_model)
        predictions.append(Prediction(target_week, player["element_type"], predicted, row["total_points"], tiers.get(row["team"], 1)))
    return predictions


def player_predictions(season, context, target_week=None):
    """Predicted and real points for every player in the pool, whether he played or not.

    Unlike starter_predictions, this keeps the model's own playing chances,
    so a wrong guess about minutes shows up. The pool is every player with
    a match that week who played in at least one of his last POOL_MATCHES
    club matches, which is roughly who a manager would consider. Old
    injury news isn't in the data, so everyone counts as fit.
    """
    target_week = target_week or context.week
    later_week = target_week != context.week
    fixture_model = context.fixture_model if not later_week else FixtureModel(context.fixture_model.ratings)
    schedule = fixtures_by_team_and_week(season.fixtures, target_week, target_week)
    tiers = club_tiers(context.fixture_model.ratings)
    rates_by_player = league_rates(season, context)
    predictions = []
    for player_id, rows in season.histories.items():
        this_week = [row for row in rows if row["round"] == target_week]
        earlier = context.past_histories.get(player_id, [])
        if not this_week or not any(row["minutes"] > 0 for row in earlier[-POOL_MATCHES:]):
            continue
        team = this_week[0]["team"]
        player = dict(season.players[player_id], team=team, chance_of_playing_next_round=None)
        rates = rates_by_player[player_id]
        matches = schedule[team].get(target_week, [])
        predicted = model.expected_points_for_week(player, rates, matches, fixture_model, later_week=later_week)
        week_rates = [model.rates_for_match(player, rates, match, later_week) for match in matches]
        predictions.append(Prediction(
            target_week, player["element_type"], predicted, sum(row["total_points"] for row in this_week),
            tiers.get(team, 1), sum(row["minutes"] for row in this_week),
            # Doubles count once: the minutes score is about single matches.
            week_rates[0].chance_60_minutes if len(this_week) == 1 and week_rates else None,
            sum(expected_minutes(match_rates) for match_rates in week_rates),
        ))
    return predictions


def league_rates(season, context):
    """{player_id: rates} before this week for everyone with a match so far, club totals applied (model.apply_club_totals)."""
    players, rates = [], {}
    for player_id, earlier in context.past_histories.items():
        if not earlier:
            continue
        player = dict(season.players[player_id], team=earlier[-1]["team"], chance_of_playing_next_round=None)
        players.append(player)
        rates[player_id] = model.player_rates(player, earlier, season.pasts.get(player_id))
    return model.with_crowd(model.apply_club_totals(players, context.past_histories, rates), context.crowd_signals)


def expected_minutes(rates):
    """Expected minutes in one match from the playing chances."""
    return rates.chance_60_minutes * rates.minutes_when_starting + rates.chance_under_60 * rates.minutes_when_subbed


def minutes_scores(predictions):
    """How good the minutes guess was, or None for a starters-only run.

    brier: average squared miss of the 60+ minute chance (0 perfect; 0.25
    is a coin flip), over single-match weeks. miss: average gap in minutes
    between expected and played.
    """
    singles = [item for item in predictions if item.chance_60 is not None]
    if not singles:
        return None
    return {
        "brier": round(statistics.mean((item.chance_60 - (item.minutes >= 60)) ** 2 for item in singles), 4),
        "miss": round(statistics.mean(abs(item.expected_minutes - item.minutes) for item in predictions), 1),
    }


def club_tiers(ratings):
    """Each club's attack tier: 0 for the weakest third, 1 the middle, 2 the strongest third."""
    ranked = sorted(ratings, key=lambda team_id: ratings[team_id]["attack"])
    return {team_id: min(2, index * 3 // len(ranked)) for index, team_id in enumerate(ranked)}


def slope(predictions):
    """How much one point of predicted difference turned into real difference."""
    predicted = [item.predicted for item in predictions]
    actual = [item.actual for item in predictions]
    mean_predicted, mean_actual = statistics.mean(predicted), statistics.mean(actual)
    spread = sum((value - mean_predicted) ** 2 for value in predicted)
    return sum((p - mean_predicted) * (a - mean_actual) for p, a in zip(predicted, actual)) / spread


def score(predictions_by_week):
    """The summary numbers for a list of weeks' predictions."""
    everything = [item for week in predictions_by_week for item in week]
    top_picks = [sorted(week, key=lambda item: item.predicted, reverse=True)[:TOP_PICKS] for week in predictions_by_week]
    return {
        "top20": round(statistics.mean(statistics.mean(item.actual for item in picks) for picks in top_picks), 3),
        "captain": round(statistics.mean(picks[0].actual for picks in top_picks), 2),
        "slope": round(slope(everything), 2),
        "mae": round(statistics.mean(abs(item.predicted - item.actual) for item in everything), 2),
        "bias": {
            name: round(statistics.mean(item.predicted - item.actual for item in everything if item.position == position), 2)
            for position, name in POSITION_NAMES.items()
        },
        "starts": len(everything),
        "minutes": minutes_scores(everything),
        # Average xP of players who then didn't play at all (0 for starters-only runs).
        "zeros": round(statistics.mean(zeros), 2) if (zeros := [item.predicted for item in everything if item.minutes == 0]) else None,
        # Midfielders' and forwards' bias by club attack tier: a model that
        # counts club strength twice over-rates the top tier and under-rates the bottom.
        "tiers": [
            round(statistics.mean(members), 2) if (members := [item.predicted - item.actual for item in everything
                                                              if item.club_tier == tier and item.position in (3, 4)]) else None
            for tier in range(3)
        ],
        "buckets": {
            name: round(statistics.mean(item.predicted - item.actual for item in members), 2) if members else None
            for name, members in bucket_members(everything).items()
        },
    }


# Real-points groups for the bucket scores: (name, lowest, highest).
BUCKETS = (("blank", -99, 2), ("return", 3, 5), ("big", 6, 9), ("haul", 10, 99))


def bucket_members(predictions):
    """Predictions grouped by the real points scored."""
    return {name: [item for item in predictions if low <= item.actual <= high] for name, low, high in BUCKETS}


def evaluate(seasons_with_contexts, weeks_ahead=1, predict=None):
    """Scores the current model settings on each season and on all of them together.

    `weeks_ahead` 1 predicts each week just before it; 2 predicts it a
    week earlier, using only what was known then, and so on. `predict` is
    starter_predictions (the default) or player_predictions.
    """
    predict = predict or starter_predictions
    results, all_weeks = {}, []
    for season, contexts in seasons_with_contexts:
        known = {context.week for context in contexts}
        weeks = [
            predict(season, context, context.week + weeks_ahead - 1)
            for context in contexts
            if context.week + weeks_ahead - 1 in known
        ]
        weeks = [week for week in weeks if week]
        results[season.name] = score(weeks)
        all_weeks.extend(weeks)
    results["all"] = score(all_weeks)
    return results


# fixtures.py settings that are read when predicting, so they can change
# without rebuilding the week contexts.
FIXTURE_SETTINGS = ("MARKET_WEIGHT", "OWN_CLUB_WEIGHT")
# crowd.py's weights. The backtests only have overall ownership, whatever OWNERSHIP_SOURCE says.
CROWD_SETTINGS = ("OWNERSHIP_WEIGHT", "TRANSFER_WEIGHT")


@contextmanager
def model_settings(**settings):
    """Temporarily changes model weights, then puts the originals back.

    Settings are model.py's module-level names, e.g. PRIOR_MINUTES=180.
    Bonus priors go in as bonus_GK, bonus_DEF, bonus_MID or bonus_FWD.
    """
    saved = {name: getattr(model, name) for name in ("PRIOR_MINUTES", "HALF_LIFE_MATCHES", "RECENT_POINTS_WEIGHT", "ASSIST_FACTOR", "PAST_MINUTES_CAP",
                                          "DISCIPLINE_WEIGHT", "DISCIPLINE_PRIOR_MINUTES",
                                          "FIT_PLAY_FACTOR", "LATER_WEEK_PLAY_FACTOR", "ATTACK_SHARE_MODEL", "MINUTES_MODEL",
                                          "DEFCON_MODEL", "DEFCON_PRIOR_MINUTES", "BONUS_FIXTURE_POWER",
                                          "SAVES_FIXTURE_POWER", "SAVES_ROUNDED_DOWN", "CLUB_START_TOTALS", "CLUB_TOTAL_MATCHES", "CLUB_TOTAL_CAP",
                                          "MINUTES_SPLIT", "USUAL_MINUTES_PRIOR_MATCHES", "SET_PIECE_ROLES")}
    saved_fixture_settings = {name: getattr(fixtures_module, name) for name in FIXTURE_SETTINGS}
    saved_crowd_settings = {name: getattr(crowd, name) for name in CROWD_SETTINGS}
    saved_priors = deepcopy(model.POSITION_PRIORS)
    try:
        for name, value in settings.items():
            if name.startswith("bonus_"):
                position = {short: position for position, short in POSITION_NAMES.items()}[name[len("bonus_"):]]
                model.POSITION_PRIORS[position]["bonus"] = value
            elif name in saved:
                setattr(model, name, value)
            elif name in FIXTURE_SETTINGS:
                setattr(fixtures_module, name, value)
            elif name in CROWD_SETTINGS:
                setattr(crowd, name, value)
            else:
                raise ValueError(f"Unknown model setting: {name}")
        yield
    finally:
        for name, value in saved.items():
            setattr(model, name, value)
        model.POSITION_PRIORS.clear()
        model.POSITION_PRIORS.update(saved_priors)
        for name, value in saved_fixture_settings.items():
            setattr(fixtures_module, name, value)
        for name, value in saved_crowd_settings.items():
            setattr(crowd, name, value)


# The settings tuning tries, one at a time, with candidate values.
TUNING_GRID = {
    "PRIOR_MINUTES": [90, 180, 270, 450, 720],
    "HALF_LIFE_MATCHES": [3, 6, 10, 20],
    "RECENT_POINTS_WEIGHT": [0.0, 0.15, 0.3],
    "ASSIST_FACTOR": [1.0, 1.2, 1.4],
    "bonus_GK": [0.15, 0.25, 0.35],
    "bonus_DEF": [0.15, 0.25, 0.35],
    "bonus_MID": [0.2, 0.3, 0.4],
    "bonus_FWD": [0.4, 0.55, 0.7],
}


def tune(seasons_with_contexts, grid=TUNING_GRID, rounds=2):
    """Coordinate search: improve one setting at a time, keeping each win.

    Judged on top20 across all tuning seasons. Two rounds, because a
    change to one setting can shift the best value of another. Returns
    the chosen settings and a log of every value tried.
    """
    chosen, log = {}, []
    with model_settings():
        best = evaluate(seasons_with_contexts)["all"]["top20"]
    for _ in range(rounds):
        for name, candidates in grid.items():
            for value in candidates:
                trial = dict(chosen, **{name: value})
                with model_settings(**trial):
                    result = evaluate(seasons_with_contexts)["all"]
                log.append({"setting": name, "value": value, **result})
                if result["top20"] > best:
                    best, chosen = result["top20"], trial
    return chosen, log


def load_seasons(past_folder, live_folder, include_current):
    """Past seasons from the download folder, plus this season from the live cache if asked."""
    seasons = [load_season(folder) for folder in sorted(Path(past_folder).iterdir()) if folder.is_dir()]
    if include_current:
        live = Path(live_folder)
        bootstrap = json.loads((live / "raw_bootstrap-static.json").read_text())
        fixtures = json.loads((live / "raw_fixtures.json").read_text())
        storage = FileStorage(live)
        histories = model.played_histories(storage.load_player_histories(), fixtures)
        seasons.append(current_season(bootstrap, fixtures, histories, storage.load_player_pasts()))
    return seasons


def format_results(title, results):
    """A small plain-text table, one line per season."""
    bucket_names = " ".join(name for name, _, _ in BUCKETS)
    lines = [title, f'{"season":8} {"top20":>6} {"captain":>7} {"slope":>5} {"mae":>5}  bias (GK DEF MID FWD)   starts  bias by real points ({bucket_names})  attackers by club (weak mid strong)  zeros  minutes (Brier, miss)']
    for name, result in results.items():
        bias = " ".join(f'{result["bias"][position]:+.2f}' for position in POSITION_NAMES.values())
        buckets = " ".join("  n/a" if value is None else f"{value:+.2f}" for value in result["buckets"].values())
        tiers = " ".join("  n/a" if value is None else f"{value:+.2f}" for value in result["tiers"])
        zeros = "  n/a" if result["zeros"] is None else f'{result["zeros"]:5.2f}'
        played = "" if result["minutes"] is None else f'  {result["minutes"]["brier"]:.4f} {result["minutes"]["miss"]:4.1f}'
        lines.append(f'{name:8} {result["top20"]:6.2f} {result["captain"]:7.2f} {result["slope"]:5.2f} {result["mae"]:5.2f}  {bias}  {result["starts"]:6}  {buckets}  {tiers}  {zeros}{played}')
    return "\n".join(lines)


def parse_setting(text):
    """Turns "NAME=VALUE" into (name, value), reading VALUE as True, False or a number when it is one."""
    name, _, value = text.partition("=")
    if value in ("True", "False"):
        return name, value == "True"
    try:
        return name, float(value)
    except ValueError:
        return name, value


def main():
    parser = argparse.ArgumentParser(description="Backtest the xP model against real points.")
    parser.add_argument("--past-folder", default=".data/past", help="Folder with one subfolder per downloaded season")
    parser.add_argument("--live-folder", default=".data", help="The sync job's local data folder")
    parser.add_argument("--odds-folder", default=".data/odds", help="Folder with football-data.co.uk E0_<season>.csv files")
    parser.add_argument("--tune", action="store_true", help="Search for better weights on the past seasons")
    parser.add_argument("--elo", action="store_true", help="Start clubs from Elo ratings")
    parser.add_argument("--odds", action="store_true", help="Blend in bookmaker odds for the coming week")
    parser.add_argument("--horizon", type=int, default=1, help="Also score predictions made up to this many weeks ahead")
    parser.add_argument("--all-players", action="store_true",
                        help="Score every likely player, minutes guesses included, not only those who started")
    parser.add_argument("--set", action="append", default=[], metavar="NAME=VALUE",
                        help="Score with a model setting changed, e.g. --set ATTACK_BASELINE=league (repeatable)")
    args = parser.parse_args()
    settings = dict(parse_setting(text) for text in args.set)

    options = {"odds_folder": args.odds_folder, "use_elo": args.elo, "use_market": args.odds}
    past = [(season, week_contexts(season, **options)) for season in load_seasons(args.past_folder, args.live_folder, False)]
    current = [(season, week_contexts(season, **options)) for season in load_seasons(args.past_folder, args.live_folder, True)[-1:]]
    label = "Current model" if not settings else "With " + ", ".join(args.set)
    predict = player_predictions if args.all_players else starter_predictions
    if args.all_players:
        label += " (all players)"
    with model_settings(**settings):
        for weeks_ahead in range(1, args.horizon + 1):
            ahead = "" if weeks_ahead == 1 else f", predicted {weeks_ahead} weeks ahead"
            print(format_results(f"{label}, past seasons{ahead}", evaluate(past, weeks_ahead, predict)))
            print(format_results(f"{label}, this season{ahead}", evaluate(current, weeks_ahead, predict)))
    if args.tune:
        chosen, _ = tune(past)
        print(f"\nBest settings on past seasons: {chosen}")
        with model_settings(**chosen):
            print(format_results("Tuned, past seasons", evaluate(past)))
            print(format_results("Tuned, this season (not used for tuning)", evaluate(current)))


if __name__ == "__main__":
    main()
