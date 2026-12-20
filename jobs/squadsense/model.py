"""Expected points (xP) for each player in each upcoming gameweek.

The idea: work out how often a player shoots, creates and defends per 90
minutes, guess how many minutes he'll play, then scale by how kind the
fixture is. The weights are simple and explainable, and each one notes
what the backtest (squadsense/backtest.py) found about it.
"""

import math
from collections import defaultdict
from dataclasses import dataclass, replace

from . import crowd, minutes, rules
from .availability import match_availability, next_week_chance
from .fixtures import LEAGUE_AVERAGE_GOALS

# Weights below were checked with the backtest (python -m squadsense.backtest)
# on 2022-23 to 2024-25 and on 2026-27 GW4-10. See docs/backtest-results.md.
# "No clear difference" means other values moved the results by less than
# the noise, so the original guess stays.

# A match this many appearances ago counts half as much as the latest one.
HALF_LIFE_MATCHES = 6  # backtest: 3 to 20 made no clear difference
# How many minutes of "typical player for his position" we blend in.
# With 450 here, a player on 900 minutes is two-thirds his own numbers.
PRIOR_MINUTES = 450  # backtest: 90 to 720 made no clear difference
# Share of the final number that comes from recent actual FPL points.
RECENT_POINTS_WEIGHT = 0.15  # backtest: 0 to 0.3 made no clear difference
RECENT_MATCHES = 5
# Most minutes of last season's numbers that count towards a player's
# starting point. 0 turns the past-season prior off.
PAST_MINUTES_CAP = 900  # backtest 2026-27 GW4-10: captain 6.43 to 7.43, top20 4.84 to 5.02 (450 to 3400 all similar)
# Fewer minutes than this last season and his past numbers are ignored.
PAST_MINUTES_MINIMUM = 270

# Typical per-90 rates by position, used to steady small samples.
POSITION_PRIORS = {
    rules.GOALKEEPER: {"xg": 0.0, "xa": 0.01, "bonus": 0.25, "saves": 2.8},
    rules.DEFENDER: {"xg": 0.04, "xa": 0.05, "bonus": 0.25, "saves": 0.0},
    rules.MIDFIELDER: {"xg": 0.15, "xa": 0.13, "bonus": 0.3, "saves": 0.0},
    # Forwards averaged 0.50-0.72 bonus per start in every season checked,
    # so the old 0.4 guess was too low.
    rules.FORWARD: {"xg": 0.35, "xa": 0.10, "bonus": 0.6, "saves": 0.0},
}

# How the chance of reaching the defensive contribution target is worked
# out: "count" (a Poisson count from his actions per 90) or "hit_rate" (share
# of his last 10 full games that reached it, before December 2026).
DEFCON_MODEL = "count"
# Typical defensive actions per 90 by position, 2026-27 GW1-10 (goalkeepers
# can't earn the points). Each player's own record is pulled towards these.
DEFCON_PRIORS = {rules.GOALKEEPER: 0.0, rules.DEFENDER: 7.9, rules.MIDFIELDER: 8.4, rules.FORWARD: 4.4}
DEFCON_PRIOR_MINUTES = 900  # backtest 2026-27: 180, 450 and 900 tried; 900 ranked best

# When True, how much of his club's attack rating a fixture takes out of a
# player's attacking rates follows how much of those rates are his own
# matches (PlayerRates.own_data_share), like a share-of-team-goals model:
# his own matches already carry his club's strength, the position starting
# point doesn't. When False, every player uses fixtures.OWN_CLUB_WEIGHT.
ATTACK_SHARE_MODEL = False

# How strongly the fixture moves a player's usual bonus (see
# bonus_fixture_factor). 0 ignores the fixture.
BONUS_FIXTURE_POWER = 0.5  # backtest: 0, 0.5 and 1 within noise; 0.5 nudged MAE and the captain pick up on past seasons

# How strongly the opponent moves a keeper's saves (see saves_fixture_factor).
SAVES_FIXTURE_POWER = 1.0  # backtest: 0, 0.5 and 1 close; 1 a little ahead on past seasons
# Count save points as FPL does, 1 per 3 saves rounded down (see save_points_for).
SAVES_ROUNDED_DOWN = True  # backtest: keeper bias on past seasons +0.27 to about 0

# Cards, own goals and penalties per 90 minutes played, by position, from the
# three downloaded seasons (2022-23 to 2024-25). Each player's own record is
# pulled towards these with DISCIPLINE_PRIOR_MINUTES, since a few bookings
# say little on their own.
DISCIPLINE_PRIORS = {
    rules.GOALKEEPER: {"yellow": 0.075, "red": 0.001, "own_goal": 0.006, "penalty_miss": 0.0, "penalty_save": 0.017},
    rules.DEFENDER: {"yellow": 0.185, "red": 0.007, "own_goal": 0.010, "penalty_miss": 0.0, "penalty_save": 0.0},
    rules.MIDFIELDER: {"yellow": 0.205, "red": 0.006, "own_goal": 0.002, "penalty_miss": 0.0025, "penalty_save": 0.0},
    rules.FORWARD: {"yellow": 0.168, "red": 0.005, "own_goal": 0.001, "penalty_miss": 0.009, "penalty_save": 0.0},
}
DISCIPLINE_PRIOR_MINUTES = 2700  # backtest: 900, 2700 and position-only scored the same; MAE fell with each
# The FPL match field behind each discipline stat.
DISCIPLINE_FIELDS = {"yellow": "yellow_cards", "red": "red_cards", "own_goal": "own_goals",
                     "penalty_miss": "penalties_missed", "penalty_save": "penalties_saved"}
# 1 counts cards, own goals and penalties; 0 leaves them out (the model before December 2026).
DISCIPLINE_WEIGHT = 1.0

# FPL awards more assists than xA predicts (deflections, rebounds, penalties
# won). Measured: 1.41 FPL assists per xA in 2023-24, 1.38 in 2024-25 and
# 1.39 in 2026-27 so far. (2022-23 was 2.12, the xA provider's first FPL
# season, so it's left out of the estimate.)
ASSIST_FACTOR = 1.4

# How a fit player's playing chances are guessed: "fitted" (minutes.py,
# December 2026) or "flat" (share of his last five times FIT_PLAY_FACTOR).
MINUTES_MODEL = "fitted"
# A player with no matches yet: assumed a squad player.
NEW_SIGNING_CHANCES = (0.5, 0.2)

# With MINUTES_MODEL "flat": factor on every fit player's playing chances: even a regular starter
# misses games to late knocks, rotation and red cards that his last five
# matches don't show. 1.0 means none (before December 2026).
FIT_PLAY_FACTOR = 0.95  # all-players backtest: 0.85 to 1.0 tried; 0.95 brought the bias to about 0
# Extra factor on the playing chances for any gameweek after the next one:
# injuries and rotation that aren't known yet. 1.0 means none.
LATER_WEEK_PLAY_FACTOR = 0.95  # all-players backtest, 3 weeks ahead: 0.92 to 1.0 tried

MINUTES_WHEN_STARTING = 85
MINUTES_WHEN_SUBBED_ON = 25
# When True, each player's attacking, bonus, save and card numbers use his
# own usual minutes when he starts and when he comes on (recency-weighted,
# pulled towards the two flat figures above), and his defensive contribution
# chance uses his usual minutes when starting. A winger taken off at 68
# minutes then gets 68 minutes of output, not 85. False keeps the flat figures.
MINUTES_SPLIT = False
# How many matches' worth of the flat figure his own average is pulled towards.
USUAL_MINUTES_PRIOR_MATCHES = 3
# When True, FPL's first-choice set-piece takers (bootstrap `penalties_order`,
# `corners_and_indirect_freekicks_order`, `direct_freekicks_order`) start from
# a higher xG or xA. The extra goes into his starting point, so it counts most
# for a new taker with few matches and fades as his own matches pile up (his
# own xG already holds any penalties he took). False ignores the orders.
SET_PIECE_ROLES = False
# Per 90, for the first-choice taker only. Penalties: about one per eight club
# matches at about 0.78 xG each. Corners and direct free kicks are rough guesses.
SET_PIECE_BONUSES = {
    "penalties_order": ("xg", 0.09),
    "corners_and_indirect_freekicks_order": ("xa", 0.03),
    "direct_freekicks_order": ("xg", 0.02),
}

# When True, each club's chances of 60+ minutes are scaled, position by
# position, so they add up to how many players of that position usually
# play 60+ minutes for the club (see club_full_game_counts). The minutes
# predictor guesses each player on his own, so at a club that rotates
# (Arsenal in December 2026) every player looks unlikely to start and the
# club's chances add up to fewer players than it fields.
CLUB_START_TOTALS = False
# How many of a club's latest matches give its usual count per position.
CLUB_TOTAL_MATCHES = 6
# No player's chance of 60+ minutes is scaled above this.
CLUB_TOTAL_CAP = 0.97
# Scaling, then capping, then scaling the rest again gets within a hair of the total in a few rounds.
CLUB_TOTAL_ROUNDS = 4


@dataclass
class PlayerRates:
    """What a player tends to do per 90 minutes, plus how often he plays."""

    xg_per_90: float
    xa_per_90: float
    bonus_per_90: float
    saves_per_90: float
    defensive_contribution_rate: float
    chance_60_minutes: float  # for the next gameweek, after FPL's availability flag
    chance_under_60: float
    recent_points_per_match: float
    # Share of his per-90 rates that came from his own matches rather than
    # the starting point (0 for a new player, near 1 after many matches).
    own_data_share: float = 0.0
    # Expected points per 90 from cards, own goals and penalties (usually a
    # little below zero; above it for a keeper who saves penalties).
    discipline_points_per_90: float = 0.0
    # The same two chances for a fit player, before the flag. Later weeks
    # scale these by availability.match_availability. None means use the above.
    fit_chance_60: float | None = None
    fit_chance_under_60: float | None = None
    # Minutes he usually plays when he starts and when he comes on (see MINUTES_SPLIT).
    minutes_when_starting: float = MINUTES_WHEN_STARTING
    minutes_when_subbed: float = MINUTES_WHEN_SUBBED_ON
    # Multiplier from what other managers do (crowd.py); 1.0 while that's off.
    crowd_factor: float = 1.0


def _as_float(value):
    """FPL sends xG and xA as strings like "0.42"; this turns them into numbers."""
    return float(value) if value not in (None, "") else 0.0


def _recency_weight(matches_ago):
    return 0.5 ** (matches_ago / HALF_LIFE_MATCHES)


def _blend_with_prior(weighted_total, weighted_minutes, prior_per_90):
    """Per-90 rate that leans on the position prior when minutes are low."""
    prior_total = prior_per_90 * PRIOR_MINUTES / 90
    return 90 * (weighted_total + prior_total) / (weighted_minutes + PRIOR_MINUTES)


def past_season_rates(past_seasons):
    """Last season's per-90 xG, xA, bonus and saves, plus the minutes behind them.

    `past_seasons` is element-summary `history_past`, oldest first. Returns
    None when he played too little last season for the numbers to mean much.
    """
    if not past_seasons:
        return None
    last = past_seasons[-1]
    minutes = last.get("minutes", 0)
    if minutes < PAST_MINUTES_MINIMUM:
        return None
    per_90 = {
        "xg": _as_float(last.get("expected_goals")) * 90 / minutes,
        "xa": _as_float(last.get("expected_assists")) * 90 / minutes,
        "bonus": last.get("bonus", 0) * 90 / minutes,
        "saves": last.get("saves", 0) * 90 / minutes,
    }
    return per_90, minutes


def starting_rates(position, past_seasons):
    """The per-90 rates a player starts from before this season's matches count.

    That's the typical rate for his position, moved towards his own rate
    last season. Up to PAST_MINUTES_CAP minutes of last season count, set
    against PRIOR_MINUTES of the position average.
    """
    prior = POSITION_PRIORS[position]
    past = past_season_rates(past_seasons)
    if past is None or PAST_MINUTES_CAP == 0:
        return prior
    per_90, minutes = past
    past_weight = min(minutes, PAST_MINUTES_CAP)
    return {
        stat: (prior[stat] * PRIOR_MINUTES + per_90[stat] * past_weight) / (PRIOR_MINUTES + past_weight)
        for stat in prior
    }


def played_histories(histories, fixtures):
    """Each player's history without matches that haven't finished.

    Once a deadline passes, FPL lists that gameweek's matches in every
    player's history with 0 minutes, even before kick-off. Left in, they
    read as matches he missed: on 6 December 2026 Gabriel's chance of
    starting fell to 51% because of a match due to kick off that evening.
    A match in progress is left out too, since its minutes so far would
    look like a short sub appearance. A finished match counts from full
    time (`finished_provisional`), before FPL's final checks.
    """
    unfinished = {
        fixture["id"] for fixture in fixtures
        if not (fixture.get("finished") or fixture.get("finished_provisional"))
    }
    return {
        player_id: [row for row in rows if row.get("fixture") not in unfinished]
        for player_id, rows in histories.items()
    }


# A club match counts towards its usual totals only if this many of its
# players have a row for it. Every registered player has one, even on 0
# minutes, so this leaves out a new signing's matches for his old club.
CLUB_MATCH_MIN_ROWS = 11


def club_full_game_counts(players, histories):
    """{(club id, position): players of that position with 60+ minutes per match, over the club's latest matches}.

    Uses each club's last CLUB_TOTAL_MATCHES matches, counting the players
    it has now. A row's own `team` wins over the player's club, for past
    seasons where players moved.
    """
    rows_per_match = defaultdict(int)
    full_games = defaultdict(int)
    match_order = {}
    for player in players:
        for row in histories.get(player["id"], []):
            match = (row.get("team", player["team"]), row["fixture"])
            rows_per_match[match] += 1
            match_order[match] = (row["round"], row.get("kickoff_time") or "", row["fixture"])
            if row["minutes"] >= 60:
                full_games[match + (player["element_type"],)] += 1
    latest = defaultdict(list)
    for match in sorted(match_order, key=match_order.get):
        if rows_per_match[match] >= CLUB_MATCH_MIN_ROWS:
            latest[match[0]].append(match)
    return {
        (club, position): sum(full_games[match + (position,)] for match in matches[-CLUB_TOTAL_MATCHES:]) / len(matches[-CLUB_TOTAL_MATCHES:])
        for club, matches in latest.items()
        for position in rules.MIN_STARTERS
    }


def scaled_chances(fit_chances, availability, target):
    """Fit chances of 60+ minutes scaled so that, after each player's availability, they add up to `target`.

    No chance goes above CLUB_TOTAL_CAP (or his own chance, if that was
    already higher). A capped player's share is spread over the rest in
    the next round.
    """
    scaled = dict(fit_chances)
    for _ in range(CLUB_TOTAL_ROUNDS):
        total = sum(availability[player_id] * chance for player_id, chance in scaled.items())
        if total <= 0:
            break
        factor = target / total
        scaled = {
            player_id: min(max(CLUB_TOTAL_CAP, fit_chances[player_id]), chance * factor)
            for player_id, chance in scaled.items()
        }
    return scaled


def with_new_fit_chance(rates, new_fit_60):
    """His rates with a new fit chance of 60+ minutes; FPL's flag and the shorter-appearance chance follow it."""
    availability = rates.chance_60_minutes / rates.fit_chance_60 if rates.fit_chance_60 else 0.0
    new_fit_short = min(rates.fit_chance_under_60, 1 - new_fit_60)
    short_ratio = new_fit_short / rates.fit_chance_under_60 if rates.fit_chance_under_60 else 1.0
    return replace(
        rates, fit_chance_60=new_fit_60, chance_60_minutes=availability * new_fit_60,
        fit_chance_under_60=new_fit_short, chance_under_60=rates.chance_under_60 * short_ratio,
    )


def apply_club_totals(players, histories, rates_by_player):
    """Rates with each club's chances of 60+ minutes scaled to its usual totals, when CLUB_START_TOTALS is on.

    `players` are FPL player records (id, team, element_type) for everyone
    in `rates_by_player`. Off, the rates come back as they were.
    """
    if not CLUB_START_TOTALS:
        return rates_by_player
    targets = club_full_game_counts(players, histories)
    groups = defaultdict(list)
    for player in players:
        if rates_by_player[player["id"]].fit_chance_60 is not None:
            groups[(player["team"], player["element_type"])].append(player["id"])
    adjusted = dict(rates_by_player)
    for group, player_ids in groups.items():
        if not targets.get(group):
            continue
        fit = {player_id: rates_by_player[player_id].fit_chance_60 for player_id in player_ids}
        availability = {
            player_id: rates_by_player[player_id].chance_60_minutes / fit[player_id] if fit[player_id] else 0.0
            for player_id in player_ids
        }
        for player_id, chance in scaled_chances(fit, availability, targets[group]).items():
            adjusted[player_id] = with_new_fit_chance(rates_by_player[player_id], chance)
    return adjusted


def appearance_shares(rows):
    """Share of these club matches where he played 60+ minutes, and share where he played less."""
    full_games = sum(1 for row in rows if row["minutes"] >= 60)
    short_games = sum(1 for row in rows if 0 < row["minutes"] < 60)
    return full_games / len(rows), short_games / len(rows)


def fit_playing_chances(history_rows):
    """Chance of playing 60+ minutes and of a shorter appearance when fit.

    MINUTES_MODEL picks how: "fitted" uses minutes.py, "flat" the old
    share of the last five. No history means a new signing, so either way
    we assume he's a squad player until he proves otherwise.
    """
    if not history_rows:
        return NEW_SIGNING_CHANCES
    if MINUTES_MODEL == "fitted":
        return minutes.fitted_playing_chances(history_rows)
    return flat_playing_chances(history_rows)


def flat_playing_chances(history_rows):
    """His share of the last five matches, scaled by FIT_PLAY_FACTOR so five starts don't make him certain."""
    recent = history_rows[-RECENT_MATCHES:]
    if not recent:
        return NEW_SIGNING_CHANCES
    full, short = appearance_shares(recent)
    return full * FIT_PLAY_FACTOR, short * FIT_PLAY_FACTOR


def playing_chances(player, history_rows):
    """The fit chances scaled by FPL's availability flag for the next gameweek (75%, 50% and so on)."""
    availability = next_week_chance(player)
    full, short = fit_playing_chances(history_rows)
    return availability * full, availability * short


def defensive_contribution_rate(position, history_rows, past_seasons=None, minutes_when_starting=MINUTES_WHEN_STARTING):
    """Chance he reaches the defensive contribution target in a game he starts.

    With DEFCON_MODEL "count", his defensive actions per 90 (recent
    matches weighted more, pulled towards a starting point) are taken as
    the average of a Poisson count, and this is the chance that count
    reaches the target. In this season's data a player's count varies
    from match to match about as much as a Poisson count does. "hit_rate"
    is the share of his last 10 full games that reached it (before
    December 2026). A season without defensive contribution points (no
    row has the field) gives 0.
    """
    threshold = rules.DEFENSIVE_CONTRIBUTION_THRESHOLD[position]
    if threshold is None or not any("defensive_contribution" in row for row in history_rows):
        return 0.0
    if DEFCON_MODEL == "hit_rate":
        full_games = [row for row in history_rows[-10:] if row["minutes"] >= 60]
        if not full_games:
            return 0.0
        return sum(1 for row in full_games if row.get("defensive_contribution", 0) >= threshold) / len(full_games)
    per_90 = defensive_actions_per_90(position, history_rows, past_seasons)
    return poisson_at_least(per_90 * minutes_when_starting / 90, threshold)


def defensive_actions_per_90(position, history_rows, past_seasons=None):
    """His defensive actions per 90: recency-weighted, pulled towards his position's rate moved towards last season's."""
    prior = DEFCON_PRIORS[position]
    last = past_seasons[-1] if past_seasons else {}
    past_minutes = min(last.get("minutes", 0), PAST_MINUTES_CAP)
    if "defensive_contribution" in last and last.get("minutes", 0) >= PAST_MINUTES_MINIMUM:
        past_rate = last["defensive_contribution"] * 90 / last["minutes"]
        prior = (prior * DEFCON_PRIOR_MINUTES + past_rate * past_minutes) / (DEFCON_PRIOR_MINUTES + past_minutes)
    appearances = [row for row in history_rows if row["minutes"] > 0]
    total = minutes = 0.0
    for matches_ago, row in enumerate(reversed(appearances)):
        weight = _recency_weight(matches_ago)
        total += weight * row.get("defensive_contribution", 0)
        minutes += weight * row["minutes"]
    return 90 * (total + prior * DEFCON_PRIOR_MINUTES / 90) / (minutes + DEFCON_PRIOR_MINUTES)


def poisson_at_least(mean, threshold):
    """Chance a Poisson count with this average is `threshold` or more."""
    chance = math.exp(-mean)
    below = 0.0
    for count in range(threshold):
        below += chance
        chance *= mean / (count + 1)
    return max(0.0, 1.0 - below)


def discipline_points_per_90(position, appearances):
    """Expected points per 90 from cards, own goals and penalties.

    Each stat is his own count per 90, pulled towards his position's
    typical rate, then priced with FPL's scoring.
    """
    minutes = sum(row["minutes"] for row in appearances)
    points = {
        "yellow": rules.POINTS_FOR_YELLOW_CARD, "red": rules.POINTS_FOR_RED_CARD, "own_goal": rules.POINTS_FOR_OWN_GOAL,
        "penalty_miss": rules.POINTS_FOR_PENALTY_MISS, "penalty_save": rules.POINTS_FOR_PENALTY_SAVE,
    }
    total = 0.0
    for stat, prior in DISCIPLINE_PRIORS[position].items():
        count = sum(row.get(DISCIPLINE_FIELDS[stat], 0) for row in appearances)
        rate = 90 * (count + prior * DISCIPLINE_PRIOR_MINUTES / 90) / (minutes + DISCIPLINE_PRIOR_MINUTES)
        total += rate * points[stat]
    return total


def with_set_piece_roles(player, prior):
    """His starting rates plus SET_PIECE_BONUSES for each set piece FPL lists him first for (only with SET_PIECE_ROLES)."""
    if not SET_PIECE_ROLES:
        return prior
    raised = dict(prior)
    for order_field, (stat, bonus) in SET_PIECE_BONUSES.items():
        if player.get(order_field) == 1:
            raised[stat] += bonus
    return raised


def set_piece_record(bootstrap):
    """FPL's set-piece orders for every player listed for any: {id: [penalties, corners, direct free kicks]}.

    The sync saves this once per gameweek, so SET_PIECE_ROLES can later be
    scored with the orders each week really had, not today's.
    """
    fields = list(SET_PIECE_BONUSES)
    return {
        str(player["id"]): [player.get(field) for field in fields]
        for player in bootstrap["elements"]
        if any(player.get(field) is not None for field in fields)
    }


def usual_minutes(appearances, counts, flat_minutes):
    """His recency-weighted average minutes in the appearances `counts(minutes)` picks, pulled towards `flat_minutes`.

    USUAL_MINUTES_PRIOR_MATCHES matches of `flat_minutes` are mixed in, so
    one or two odd games don't set the figure on their own.
    """
    total = flat_minutes * USUAL_MINUTES_PRIOR_MATCHES
    weights = float(USUAL_MINUTES_PRIOR_MATCHES)
    for matches_ago, row in enumerate(reversed(appearances)):
        if counts(row["minutes"]):
            weight = _recency_weight(matches_ago)
            total += weight * row["minutes"]
            weights += weight
    return total / weights


def usual_minutes_split(appearances):
    """(minutes when starting, minutes when coming on): his own with MINUTES_SPLIT, the flat figures without."""
    if not MINUTES_SPLIT:
        return MINUTES_WHEN_STARTING, MINUTES_WHEN_SUBBED_ON
    return (
        usual_minutes(appearances, lambda played: played >= 60, MINUTES_WHEN_STARTING),
        usual_minutes(appearances, lambda played: 0 < played < 60, MINUTES_WHEN_SUBBED_ON),
    )


def player_rates(player, history_rows, past_seasons=None):
    """Builds PlayerRates from bootstrap data plus element-summary history.

    `history_rows` must be oldest first, one row per club match, which is
    how FPL returns them. `past_seasons` is his `history_past`; without it
    he starts from his position's typical numbers.
    """
    position = player["element_type"]
    prior = with_set_piece_roles(player, starting_rates(position, past_seasons))
    appearances = [row for row in history_rows if row["minutes"] > 0]

    totals = {"xg": 0.0, "xa": 0.0, "bonus": 0.0, "saves": 0.0}
    weighted_minutes = 0.0
    for matches_ago, row in enumerate(reversed(appearances)):
        weight = _recency_weight(matches_ago)
        weighted_minutes += weight * row["minutes"]
        totals["xg"] += weight * _as_float(row.get("expected_goals"))
        totals["xa"] += weight * _as_float(row.get("expected_assists"))
        totals["bonus"] += weight * row.get("bonus", 0)
        totals["saves"] += weight * row.get("saves", 0)

    recent_appearances = appearances[-RECENT_MATCHES:]
    recent_points = (
        sum(row["total_points"] for row in recent_appearances) / len(recent_appearances)
        if recent_appearances
        else 0.0
    )
    chance_60, chance_short = playing_chances(player, history_rows)
    fit_60, fit_short = fit_playing_chances(history_rows)
    minutes_starting, minutes_subbed = usual_minutes_split(appearances)

    return PlayerRates(
        xg_per_90=_blend_with_prior(totals["xg"], weighted_minutes, prior["xg"]),
        xa_per_90=_blend_with_prior(totals["xa"], weighted_minutes, prior["xa"]),
        bonus_per_90=_blend_with_prior(totals["bonus"], weighted_minutes, prior["bonus"]),
        saves_per_90=_blend_with_prior(totals["saves"], weighted_minutes, prior["saves"]),
        defensive_contribution_rate=defensive_contribution_rate(position, history_rows, past_seasons, minutes_starting),
        chance_60_minutes=chance_60,
        chance_under_60=chance_short,
        recent_points_per_match=recent_points,
        discipline_points_per_90=discipline_points_per_90(position, appearances),
        own_data_share=weighted_minutes / (weighted_minutes + PRIOR_MINUTES),
        fit_chance_60=fit_60,
        fit_chance_under_60=fit_short,
        minutes_when_starting=minutes_starting,
        minutes_when_subbed=minutes_subbed,
    )


def bonus_fixture_factor(position, team_id, match, fixture_model, attack_multiplier, goals_against):
    """How much this fixture should scale his usual bonus.

    Bonus follows goals, assists and clean sheets. For midfielders and
    forwards that's the attack multiplier; for defenders and keepers it's
    this match's clean-sheet chance over his club's usual one (average
    opponent, neutral ground). Raised to BONUS_FIXTURE_POWER: 0 ignores
    the fixture, as before December 2026.
    """
    if position in (rules.MIDFIELDER, rules.FORWARD):
        ratio = attack_multiplier
    else:
        usual_against = LEAGUE_AVERAGE_GOALS * fixture_model.ratings[team_id]["concede"]
        ratio = math.exp(usual_against - goals_against)
    return ratio ** BONUS_FIXTURE_POWER


def saves_fixture_factor(team_id, fixture_model, goals_against):
    """How much busier than usual his keeper should be: this match's expected goals against over his club's usual.

    Raised to SAVES_FIXTURE_POWER; 0 ignores the fixture, as before December 2026.
    """
    usual_against = LEAGUE_AVERAGE_GOALS * fixture_model.ratings[team_id]["concede"]
    return (goals_against / usual_against) ** SAVES_FIXTURE_POWER if usual_against else 1.0


def save_points_for(expected_saves, max_saves=30):
    """Expected save points: 1 for every 3 saves, rounded down, over a Poisson spread of saves.

    expected_saves / 3 overstates it, because 1 or 2 saves earn nothing.
    With SAVES_ROUNDED_DOWN False it is expected_saves / 3, as before December 2026.
    """
    if not SAVES_ROUNDED_DOWN:
        return expected_saves / 3
    chance = math.exp(-expected_saves)
    expected = 0.0
    for saves in range(1, max_saves + 1):
        chance *= expected_saves / saves
        expected += (saves // 3) * chance
    return expected


def own_club_weight(rates):
    """The share of his club's attack rating to take out of his attacking rates, or None for the default."""
    return rates.own_data_share if ATTACK_SHARE_MODEL else None


def expected_goals_conceded_penalty(goals_against, max_goals=12):
    """Expected points lost to goals conceded: 1 for every 2 goals, rounded down.

    Taking goals_against / 2 overstates it, because one goal costs nothing
    and three cost the same as two. This adds up floor(goals / 2) over a
    Poisson spread of scorelines instead.
    """
    chance = math.exp(-goals_against)
    expected = 0.0
    for goals in range(1, max_goals + 1):
        chance *= goals_against / goals
        expected += (goals // 2) * chance
    return expected


def expected_points_for_match(position, team_id, rates, match, fixture_model):
    """xP for one match. Follows the formula in the planning doc, section 3."""
    expected_minutes_share = (
        rates.chance_60_minutes * rates.minutes_when_starting + rates.chance_under_60 * rates.minutes_when_subbed
    ) / 90
    goals_against = fixture_model.expected_goals(match["opponent"], team_id, not match["is_home"])
    attack_multiplier = fixture_model.attack_multiplier(team_id, match["opponent"], match["is_home"], own_club_weight(rates))

    appearance_points = (
        rates.chance_60_minutes * rules.POINTS_FOR_60_MINUTES
        + rates.chance_under_60 * rules.POINTS_FOR_UNDER_60_MINUTES
    )
    attacking_points = expected_minutes_share * attack_multiplier * (
        rates.xg_per_90 * rules.POINTS_FOR_GOAL[position] + rates.xa_per_90 * ASSIST_FACTOR * rules.POINTS_FOR_ASSIST
    )
    # Clean sheets and goals-conceded penalties only count after 60 minutes.
    clean_sheet_points = rates.chance_60_minutes * math.exp(-goals_against) * rules.POINTS_FOR_CLEAN_SHEET[position]
    conceded_penalty = 0.0
    if position in (rules.GOALKEEPER, rules.DEFENDER):
        conceded_penalty = rates.chance_60_minutes * expected_goals_conceded_penalty(goals_against)
    save_points = save_points_for(expected_minutes_share * rates.saves_per_90 * saves_fixture_factor(team_id, fixture_model, goals_against))
    defensive_points = (
        rates.chance_60_minutes * rates.defensive_contribution_rate * rules.POINTS_FOR_DEFENSIVE_CONTRIBUTION[position]
    )
    bonus_points = expected_minutes_share * rates.bonus_per_90 * bonus_fixture_factor(
        position, team_id, match, fixture_model, attack_multiplier, goals_against)
    discipline_points = expected_minutes_share * rates.discipline_points_per_90 * DISCIPLINE_WEIGHT

    return (
        appearance_points
        + attacking_points
        + clean_sheet_points
        - conceded_penalty
        + save_points
        + defensive_points
        + bonus_points
        + discipline_points
    )


def rates_for_match(player, rates, match, later_week):
    """The rates for one match: the next gameweek's as they are, later ones scaled by that match's availability."""
    if not later_week or rates.fit_chance_60 is None:
        return rates
    availability = match_availability(player, match, later_week=True) * LATER_WEEK_PLAY_FACTOR
    return replace(rates, chance_60_minutes=rates.fit_chance_60 * availability,
                   chance_under_60=rates.fit_chance_under_60 * availability)


def expected_points_for_week(player, rates, matches, fixture_model, later_week=False):
    """xP for a whole gameweek: zero for a blank, both games for a double.

    `later_week` is True for any gameweek after the next one, where FPL's
    availability flag no longer applies (see availability.py).
    """
    total = 0.0
    for match in matches:
        match_rates = rates_for_match(player, rates, match, later_week)
        model_points = expected_points_for_match(player["element_type"], player["team"], match_rates, match, fixture_model)
        # Recent real points nudge the estimate to catch role changes the
        # underlying stats miss, such as a new penalty taker.
        recent_points = match_rates.recent_points_per_match * (match_rates.chance_60_minutes + match_rates.chance_under_60)
        total += (1 - RECENT_POINTS_WEIGHT) * model_points + RECENT_POINTS_WEIGHT * recent_points
    return round(total * rates.crowd_factor, 2)


def with_crowd(rates_by_player, signals):
    """The rates with each player's crowd multiplier set (crowd.factor), or as they were while the nudge is off."""
    if not crowd.is_on():
        return rates_by_player
    return {player_id: replace(rates, crowd_factor=crowd.factor(player_id, signals)) for player_id, rates in rates_by_player.items()}
