"""Minutes predictor: how likely a fit player is to start, or to come off the bench.

Before December 2026 the model took a player's share of starts in his
last five matches and multiplied it by a flat 0.95. That treats a player
who was dropped last week the same as one who was rested three weeks
ago, and it can't tell a super-sub from a squad player.

This file replaces that guess with two small logistic regressions fitted
on the three downloaded past seasons by `python -m squadsense.minutes_fit`:
one for the chance of playing 60+ minutes, one for the chance of a
shorter appearance. A logistic regression adds up each feature times its
weight, then squashes the total into a chance between 0 and 1. The
weights are plain numbers below, so the sync needs no extra libraries.

FPL's injury flag is applied on top of these chances in model.py, so
they answer "if he's fit, does he play?". The data can't tell an injured
player from a dropped one, so a player back from injury still looks like
a squad player until he starts again.
"""

import math
import statistics

# How many of his latest club matches the features look at.
LOOKBACK_MATCHES = 10
# Recency weighting: a match this many matches ago counts half as much as the last one.
START_HALF_LIFE_MATCHES = 3.0
# A run of missed matches longer than this reads the same as this many.
MISSED_RUN_CAP = 5
# Minutes in a full appearance, from the model; kept here so this file doesn't import model.py.
USUAL_MINUTES_WHEN_STARTING = 85
FULL_APPEARANCE_MINUTES = 60

# Fitted weights. Regenerate with `python -m squadsense.minutes_fit` after
# changing the features; it prints this block.
START_WEIGHTS = {"minutes_when_starting": 3.239, "missed_run": -1.604, "price": 0.064, "start_share": 2.440, "started_last": 1.340, "sub_share": -0.079, "subbed_last": 0.593}
START_INTERCEPT = -5.286
SUB_WEIGHTS = {"minutes_when_starting": -3.298, "missed_run": -1.087, "price": 0.063, "start_share": -0.945, "started_last": -0.235, "sub_share": 1.744, "subbed_last": 0.047}
SUB_INTERCEPT = 1.496


def recency_weights(count):
    """Weights for `count` matches, oldest first: the last match gets 1, earlier ones less."""
    return [0.5 ** ((count - 1 - index) / START_HALF_LIFE_MATCHES) for index in range(count)]


def weighted_share(rows, weights, counts):
    """Weighted share of these matches where `counts(minutes)` is true."""
    return sum(weight for weight, row in zip(weights, rows) if counts(row["minutes"])) / sum(weights)


def missed_run(rows):
    """How many matches in a row he has just missed (0 minutes), up to MISSED_RUN_CAP."""
    run = 0
    for row in reversed(rows):
        if row["minutes"] > 0:
            break
        run += 1
    return min(run, MISSED_RUN_CAP)


def minutes_features(history_rows):
    """The numbers the predictor reads from his club matches (oldest first, at least one).

    - start_share: recency-weighted share of 60+ minute games
    - sub_share: recency-weighted share of shorter appearances
    - started_last / subbed_last: 1 if his last match was a start / a short appearance
    - missed_run: matches in a row just missed, as a share of MISSED_RUN_CAP
    - minutes_when_starting: his average minutes in his starts, as a share of 90
    - price: his price in millions at his last match (expensive players start more)
    """
    rows = history_rows[-LOOKBACK_MATCHES:]
    weights = recency_weights(len(rows))
    last = rows[-1]["minutes"]
    starts = [row["minutes"] for row in rows if row["minutes"] >= FULL_APPEARANCE_MINUTES]
    return {
        "start_share": weighted_share(rows, weights, lambda played: played >= FULL_APPEARANCE_MINUTES),
        "sub_share": weighted_share(rows, weights, lambda played: 0 < played < FULL_APPEARANCE_MINUTES),
        "started_last": 1.0 if last >= FULL_APPEARANCE_MINUTES else 0.0,
        "subbed_last": 1.0 if 0 < last < FULL_APPEARANCE_MINUTES else 0.0,
        "missed_run": missed_run(rows) / MISSED_RUN_CAP,
        "minutes_when_starting": (statistics.mean(starts) if starts else USUAL_MINUTES_WHEN_STARTING) / 90,
        "price": rows[-1].get("value", 50) / 10,
    }


def logistic_chance(features, weights, intercept):
    """Adds up each feature times its weight and turns the total into a chance between 0 and 1."""
    total = intercept + sum(weights[name] * value for name, value in features.items())
    return 1 / (1 + math.exp(-total))


def fitted_playing_chances(history_rows):
    """Chance of 60+ minutes and of a shorter appearance when fit, from the fitted weights.

    Needs at least one club match; model.py handles players with none.
    The two chances come from separate fits, so on rare inputs they could
    add up to more than 1; the shorter one is trimmed if so.
    """
    features = minutes_features(history_rows)
    full = logistic_chance(features, START_WEIGHTS, START_INTERCEPT)
    short = logistic_chance(features, SUB_WEIGHTS, SUB_INTERCEPT)
    return full, min(short, 1 - full)


def status_record(bootstrap):
    """FPL's flag for every player who isn't simply available: {id: [status, chance, news]}.

    The sync saves this once per gameweek (the last run before the
    deadline wins), so a later version of this predictor can tell a
    player who missed matches injured from one who was dropped.
    """
    return {
        str(player["id"]): [player["status"], player.get("chance_of_playing_next_round"), player.get("news") or ""]
        for player in bootstrap["elements"]
        if player.get("status", "a") != "a"
    }
