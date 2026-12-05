"""Turns each club's attack and defence ratings into expected goals per fixture.

FPL used to publish attack and defence strength ratings, but in 2026/27
they're all zero. The only rating left is an overall 1-5 score. So we
build our own ratings from this season's matches: how much xG each club
creates and allows per game, compared with the league average. Early in
the season that's a small sample, so each club starts from a guess and
moves towards its own numbers as games pile up. The guess comes from Elo
ratings (elo.py) when we have results, and FPL's 1-5 rating otherwise.

When bookmaker odds exist for a match (odds.py), the expected goals are
a blend of ours and the market's.

The expected goals number drives both attacker and defender scores:

- attackers want their team's expected goals to be high
- defenders and keepers want the opponent's expected goals to be low,
  because P(clean sheet) = e^(-goals the opponent is expected to score)
"""

import math
from collections import defaultdict
from dataclasses import dataclass

# Average goals per team per Premier League match, recent seasons.
LEAGUE_AVERAGE_GOALS = 1.4
HOME_BOOST = 1.1
AWAY_PENALTY = 0.9
# Each later week in the planning window counts 10% less than the one before.
WEEKLY_DISCOUNT = 0.9
# How many games' worth of weight the starting guess gets. With 6, a club
# that has played 10 games is 10/16 its own numbers and 6/16 the guess.
PRIOR_GAMES = 6  # starting assumption
# How far one step on FPL's 1-5 overall rating moves the starting guess.
RATING_STEP = 0.12  # starting assumption
# How much 100 Elo points above average raise a club's attack (and lower
# what it concedes), as a power of e: exp(0.15) is about 16% more.
# Elo starting guesses are only used by the backtest (--elo): they didn't
# beat FPL's 1-5 rating there, so the sync doesn't use them.
ELO_SCALE = 0.0015
# Club ratings allow for who each club has played (the strength of its
# opponents) when True. False is the plain average, as before December 2026.
OPPONENT_ADJUSTED = False  # backtest: no gain beyond noise (docs/backtest-results.md), so off
# Rounds of fitting for the opponent-adjusted ratings; 20 is plenty to settle.
FIT_ROUNDS = 20
# A club's match this many matches ago counts half as much as its latest
# in its ratings. None counts every match the same (before December 2026).
RATING_HALF_LIFE_MATCHES = None  # backtest: 5, 10 and 20 made no clear difference
# Share of the bookmakers' expected goals in the blend, for matches with odds.
# Backtest on 2022-23 to 2024-25: captain pick 7.12 to 7.39 real points,
# top20 5.07 to 5.10 (see docs/backtest-results.md).
MARKET_WEIGHT = 0.5
# How much of his own club's attack rating is taken out when a fixture scales
# a player's attacking rates. His rates were earned with his own club, so
# dividing by the league average (0, the model before December 2026) counted
# his club's strength twice. 1 takes it all out. See docs/backtest-results.md.
OWN_CLUB_WEIGHT = 0.5  # backtest: 0 to 1 tried; 0.5 evened out weak and strong clubs (docs/backtest-results.md)


def _average(values):
    values = list(values)
    return sum(values) / len(values)


def starting_ratings(teams, elo=None):
    """A first guess at each club's ratings, from Elo if given, else FPL's 1-5 overall score.

    Ratings are multipliers where 1.0 is league average. "attack" above 1
    means the club scores more than average; "concede" above 1 means it
    lets in more than average. `elo` is {team_id: rating} from elo.py.
    """
    if elo:
        mean_elo = _average(elo.values())
        return {
            team["id"]: {
                "attack": math.exp(ELO_SCALE * (elo[team["id"]] - mean_elo)),
                "concede": math.exp(-ELO_SCALE * (elo[team["id"]] - mean_elo)),
            }
            for team in teams
        }
    overall = {team["id"]: (team["strength_overall_home"] + team["strength_overall_away"]) / 2 for team in teams}
    mean_overall = _average(overall.values())
    return {
        team_id: {"attack": 1 + RATING_STEP * (score - mean_overall), "concede": 1 - RATING_STEP * (score - mean_overall)}
        for team_id, score in overall.items()
    }


@dataclass
class ClubMatch:
    """One finished match from one club's side."""

    xg_for: float
    xg_against: float
    opponent: int
    is_home: bool
    order: str  # kick-off time, or the fixture id as text when there's none; sorts oldest first


def team_match_xg(fixtures, histories):
    """xG for and against in every finished match, as {team_id: [ClubMatch, ...]}, oldest first.

    Adds up each player's xG per match. A history row only says whether
    the player was at home, so the fixture tells us which club that was.
    """
    finished = {fixture["id"]: fixture for fixture in fixtures if fixture.get("finished")}
    xg_by_fixture_and_team = defaultdict(float)
    for rows in histories.values():
        for row in rows:
            fixture = finished.get(row["fixture"])
            if fixture is None:
                continue  # not finished yet
            team_id = fixture["team_h"] if row["was_home"] else fixture["team_a"]
            xg_by_fixture_and_team[(fixture["id"], team_id)] += float(row.get("expected_goals") or 0)

    matches = defaultdict(list)
    for fixture in finished.values():
        home, away = fixture["team_h"], fixture["team_a"]
        home_xg = xg_by_fixture_and_team[(fixture["id"], home)]
        away_xg = xg_by_fixture_and_team[(fixture["id"], away)]
        order = fixture.get("kickoff_time") or f'{fixture["id"]:08d}'
        matches[home].append(ClubMatch(home_xg, away_xg, away, True, order))
        matches[away].append(ClubMatch(away_xg, home_xg, home, False, order))
    for games in matches.values():
        games.sort(key=lambda game: game.order)
    return matches


def match_weights(games):
    """How much each of a club's matches counts, oldest first: halving every RATING_HALF_LIFE_MATCHES."""
    if RATING_HALF_LIFE_MATCHES is None:
        return [1.0] * len(games)
    latest = len(games) - 1
    return [0.5 ** ((latest - index) / RATING_HALF_LIFE_MATCHES) for index in range(len(games))]


def venue_factor(is_home):
    """The home boost or away penalty for the club doing the scoring."""
    return HOME_BOOST if is_home else AWAY_PENALTY


def fitted_ratings(matches, league_xg, guesses):
    """Attack and concede ratings that explain every match's xG, allowing for who each club played.

    A club that made 1.5 xG against strong defences rates higher than one
    that made 1.5 against weak ones. Each round sets every club's attack
    to its weighted xG over what an average attack would have made against
    the same opponents at the same grounds, with the starting guess counted
    as PRIOR_GAMES average matches; then the same for conceding. FIT_ROUNDS
    rounds settle the numbers. Without OPPONENT_ADJUSTED every opponent
    counts as average, which is the plain average blended with the guess,
    as before December 2026.
    """
    weights = {team_id: match_weights(matches.get(team_id, [])) for team_id in guesses}
    attack = {team_id: guess["attack"] for team_id, guess in guesses.items()}
    concede = {team_id: guess["concede"] for team_id, guess in guesses.items()}
    for _ in range(FIT_ROUNDS if OPPONENT_ADJUSTED else 1):
        attack = {
            team_id: fitted_rating(matches.get(team_id, []), weights[team_id], league_xg, guess["attack"],
                                   lambda game: (game.xg_for, expected_share(concede, game.opponent, venue_factor(game.is_home))))
            for team_id, guess in guesses.items()
        }
        concede = {
            team_id: fitted_rating(matches.get(team_id, []), weights[team_id], league_xg, guess["concede"],
                                   lambda game: (game.xg_against, expected_share(attack, game.opponent, venue_factor(not game.is_home))))
            for team_id, guess in guesses.items()
        }
    return {team_id: {"attack": attack[team_id], "concede": concede[team_id]} for team_id in guesses}


def fitted_rating(games, weights, league_xg, guess, observed_and_expected):
    """One club's rating: its weighted xG over what an average club would make, plus PRIOR_GAMES of the guess.

    `observed_and_expected(game)` gives that match's xG and the share of
    the league average an average club would expect there.
    """
    observed = sum(weight * observed_and_expected(game)[0] for weight, game in zip(weights, games))
    expected = sum(weight * league_xg * observed_and_expected(game)[1] for weight, game in zip(weights, games))
    return (observed + PRIOR_GAMES * league_xg * guess) / (expected + PRIOR_GAMES * league_xg)


def expected_share(ratings, opponent, venue):
    """What an average club would expect against `opponent`, relative to the league: its rating times the venue.

    Without OPPONENT_ADJUSTED every opponent counts as average and the
    venue is ignored, which gives the plain average.
    """
    if not OPPONENT_ADJUSTED:
        return 1.0
    return ratings.get(opponent, 1.0) * venue


def team_ratings(teams, fixtures, histories, elo=None):
    """Each club's attack and concede ratings: real xG, allowing for opponents, blended with the starting guess."""
    guesses = starting_ratings(teams, elo)
    matches = team_match_xg(fixtures, histories)
    all_xg = [game.xg_for for games in matches.values() for game in games]
    if not all_xg or sum(all_xg) == 0:
        return guesses  # no finished matches yet, e.g. before GW1
    return fitted_ratings(matches, _average(all_xg), guesses)


class FixtureModel:
    """Expected goals for and against for any fixture, from team ratings and, where available, odds."""

    def __init__(self, ratings, market=None):
        self.ratings = ratings
        # {(team_id, opponent_id, is_home): expected goals from bookmaker odds}
        self.market = market or {}

    def expected_goals(self, team_id, opponent_id, is_home):
        """Goals `team_id` should score against `opponent_id`, blended with the odds if there are any."""
        venue = HOME_BOOST if is_home else AWAY_PENALTY
        ours = (
            LEAGUE_AVERAGE_GOALS
            * self.ratings[team_id]["attack"]
            * self.ratings[opponent_id]["concede"]
            * venue
        )
        market = self.market.get((team_id, opponent_id, is_home))
        return ours if market is None else (1 - MARKET_WEIGHT) * ours + MARKET_WEIGHT * market

    def attack_multiplier(self, team_id, opponent_id, is_home, own_club_weight=None):
        """How much this fixture should scale a `team_id` player's own attacking rates.

        Expected goals over a baseline: the league average times his club's
        attack rating to the power OWN_CLUB_WEIGHT. At 1, a normal game for
        his club (average opponent, neutral ground) gives 1.0.
        `own_club_weight` replaces OWN_CLUB_WEIGHT for one player.
        """
        weight = OWN_CLUB_WEIGHT if own_club_weight is None else own_club_weight
        goals = self.expected_goals(team_id, opponent_id, is_home)
        return goals / (LEAGUE_AVERAGE_GOALS * self.ratings[team_id]["attack"] ** weight)

    def clean_sheet_chance(self, team_id, opponent_id, is_home):
        """Chance `team_id` keeps a clean sheet, using a Poisson model."""
        goals_against = self.expected_goals(opponent_id, team_id, not is_home)
        return math.exp(-goals_against)


def fixtures_by_team_and_week(fixtures, first_week, last_week):
    """Groups fixtures into {team_id: {gameweek: [match, ...]}}.

    A gameweek with two matches is a double; one with none is a blank.
    Each match is a dict with the opponent, home or away, and FPL's own
    1-5 difficulty rating for reference.
    """
    schedule = defaultdict(lambda: defaultdict(list))
    for fixture in fixtures:
        week = fixture.get("event")
        if week is None or not first_week <= week <= last_week:
            continue  # unscheduled or outside the window
        kickoff = fixture.get("kickoff_time")  # compared with return dates in availability.py
        schedule[fixture["team_h"]][week].append(
            {"opponent": fixture["team_a"], "is_home": True, "fpl_difficulty": fixture["team_h_difficulty"], "kickoff": kickoff}
        )
        schedule[fixture["team_a"]][week].append(
            {"opponent": fixture["team_h"], "is_home": False, "fpl_difficulty": fixture["team_a_difficulty"], "kickoff": kickoff}
        )
    return schedule


def window_scores(fixture_model, schedule, team_ids, first_week, last_week):
    """Scores each team's run of fixtures for attackers and for defenders.

    Attack score adds up expected goals; defence score adds up clean-sheet
    chances. Later weeks are discounted, blanks add nothing and doubles
    add both matches. Higher is better for both.
    """
    scores = {}
    for team_id in team_ids:
        attack_total = 0.0
        defence_total = 0.0
        for offset, week in enumerate(range(first_week, last_week + 1)):
            weight = WEEKLY_DISCOUNT ** offset
            for match in schedule[team_id].get(week, []):
                attack_total += weight * fixture_model.expected_goals(team_id, match["opponent"], match["is_home"])
                defence_total += weight * fixture_model.clean_sheet_chance(team_id, match["opponent"], match["is_home"])
        scores[team_id] = {"attack": round(attack_total, 2), "defence": round(defence_total, 2)}
    return scores
