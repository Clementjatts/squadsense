"""A range for the whole eleven's points next week, not just its average.

The Dashboard's projection says "61.2 xP". This module adds how far
either side of that a normal week lands: the 10th and 90th percentiles,
so about one week in ten scores below the low end and one in ten above
the high end.

It plays the week many times with captaincy.py's match simulation: every
starter's goals, assists, clean sheets and saves drawn from the model's
own rates, the captain counted twice (three times with Triple Captain).
Teammates share one scoreline per run, so a clean sheet lands on all of a
club's defenders together, which is where most of a team's swing comes
from.

The simulation's average isn't the model's xP (it guesses bonus roughly
and leaves out cards), so the range is the simulation's spread laid
around the model's own total. That spread is then widened or narrowed by
SPREAD_SCALE, fitted on past seasons by team_range_backtest.py so that
real scores really do fall outside each end about a tenth of the time.
"""

import random
import statistics
from dataclasses import dataclass

from .captaincy import poisson, simulate_match

SIMULATIONS = 2000
LOW_QUANTILE = 0.1
HIGH_QUANTILE = 0.9
# From `python -m squadsense.team_range_backtest`, fitted 11 December 2026 on 104 past weeks.
# 1.0 would use the simulation's spread as it is; it left 30% of weeks outside instead of 20%.
SPREAD_SCALE = 1.12
SCALE_SEARCH_STEPS = 40  # halvings when fitting the scale, far finer than needed


def simulate_team(entries, fixture_model, simulations=SIMULATIONS, seed=0):
    """Total points of the eleven in each simulated week.

    `entries` holds (player, rates, matches, multiplier) for every player
    whose points count: 1 for a starter, 2 for the captain, 3 with Triple
    Captain. A club's goals against are drawn once per match and run, so
    its players keep or lose clean sheets together.
    """
    rng = random.Random(seed)
    totals = []
    for _ in range(simulations):
        conceded = {}
        total = 0
        for player, rates, matches, multiplier in entries:
            for index, match in enumerate(matches):
                key = (player["team"], index)
                if key not in conceded:
                    conceded[key] = poisson(rng, fixture_model.expected_goals(match["opponent"], player["team"], not match["is_home"]))
                points = simulate_match(rng, player["element_type"], player["team"], rates, match, fixture_model, conceded[key])
                total += points * multiplier
        totals.append(total)
    return totals


def quantile(sorted_values, share):
    """The value `share` of the way through a sorted list (nearest rank)."""
    index = min(len(sorted_values) - 1, max(0, round(share * (len(sorted_values) - 1))))
    return sorted_values[index]


def simulated_spread(entries, fixture_model, simulations=SIMULATIONS, seed=0):
    """The simulation's own average and its 10th and 90th percentiles."""
    totals = sorted(simulate_team(entries, fixture_model, simulations, seed))
    return statistics.mean(totals), quantile(totals, LOW_QUANTILE), quantile(totals, HIGH_QUANTILE)


def scaled_range(expected, mean, low, high, scale):
    """The simulation's spread laid around the model's total, widened by `scale`. Never below 0."""
    return max(0.0, expected - scale * (mean - low)), expected + scale * (high - mean)


def points_range(entries, expected_total, fixture_model, simulations=SIMULATIONS, scale=SPREAD_SCALE, seed=0):
    """{"low", "high"}: the eleven's 10th and 90th percentile points for the week, to one decimal."""
    mean, low, high = simulated_spread(entries, fixture_model, simulations, seed)
    bottom, top = scaled_range(expected_total, mean, low, high, scale)
    return {"low": round(bottom, 1), "high": round(top, 1)}


@dataclass
class RangeCall:
    """One past week's eleven: the model's total, the simulation's spread and the real points."""

    season: str
    week: int
    expected: float
    mean: float
    low: float
    high: float
    points: float


def coverage(calls, scale):
    """(share of real scores below the low end, share above the high end) at this scale."""
    below = above = 0
    for call in calls:
        bottom, top = scaled_range(call.expected, call.mean, call.low, call.high, scale)
        below += call.points < bottom
        above += call.points > top
    return below / len(calls), above / len(calls)


def fit_scale(calls):
    """The scale that leaves a fifth of real scores outside the range (a tenth each side, ideally).

    A wider range always leaves fewer outside, so this halves the search
    window until it lands on the scale where the share outside is 20%.
    """
    target = (1 - HIGH_QUANTILE) + LOW_QUANTILE
    smallest, largest = 0.0, 10.0
    for _ in range(SCALE_SEARCH_STEPS):
        middle = (smallest + largest) / 2
        if sum(coverage(calls, middle)) > target:
            smallest = middle
        else:
            largest = middle
    return (smallest + largest) / 2
