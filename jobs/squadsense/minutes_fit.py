"""Fits the minutes predictor's weights on the downloaded past seasons (dev only).

Run from jobs/ with the dev requirements installed (scikit-learn):

    python -m squadsense.minutes_fit

For each past season it fits on the other two and scores the left-out
one, so the scores show how the weights do on a season they never saw.
Then it fits on all three and prints the weight block to paste into
minutes.py. This season is scored too, with the all-seasons weights.

The training rows match the backtest's all-players pool: every club
match from FIRST_TEST_WEEK on for a player who played in one of his last
POOL_MATCHES matches. The question each row answers is "given his
earlier matches, did he play 60+ minutes, less, or not at all?".
Old injury news isn't in the data, so injured players count as fit.
"""

import argparse
import statistics

from sklearn.linear_model import LogisticRegression

from . import minutes, model
from .backtest import FIRST_TEST_WEEK, POOL_MATCHES, load_seasons


def training_rows(season):
    """(features, minutes played, the old flat guess) for every pool player's match in one season."""
    rows = []
    for history in season.histories.values():
        for index, row in enumerate(history):
            earlier = history[:index]
            if row["round"] < FIRST_TEST_WEEK or not any(match["minutes"] > 0 for match in earlier[-POOL_MATCHES:]):
                continue
            rows.append((minutes.minutes_features(earlier), row["minutes"], model.flat_playing_chances(earlier)))
    return rows


def as_matrix(rows):
    """The features as a list of lists, in a fixed column order, plus the column names."""
    names = sorted(rows[0][0])
    return [[features[name] for name in names] for features, _, _ in rows], names


def fit(rows):
    """Fits both regressions: 60+ minutes, and a shorter appearance."""
    matrix, names = as_matrix(rows)
    start = LogisticRegression(max_iter=5000).fit(matrix, [played >= 60 for _, played, _ in rows])
    sub = LogisticRegression(max_iter=5000).fit(matrix, [0 < played < 60 for _, played, _ in rows])
    return names, start, sub


def chances(fitted, rows):
    """Each row's (60+ chance, shorter-appearance chance) from a fit."""
    _, start, sub = fitted
    matrix, _ = as_matrix(rows)
    return list(zip(start.predict_proba(matrix)[:, 1], sub.predict_proba(matrix)[:, 1]))


def score(predicted, rows):
    """Brier score for 60+ minutes (lower is better) and the average miss in minutes."""
    brier = statistics.mean((full - (played >= 60)) ** 2 for (full, _), (_, played, _) in zip(predicted, rows))
    miss = statistics.mean(
        abs(full * model.MINUTES_WHEN_STARTING + short * model.MINUTES_WHEN_SUBBED_ON - played)
        for (full, short), (_, played, _) in zip(predicted, rows)
    )
    return round(brier, 4), round(miss, 1)


def print_scores(label, predicted, rows):
    """One line: the flat guess's scores and the fitted one's, for the same matches."""
    flat = score([flat for _, _, flat in rows], rows)
    print(f"{label}: Brier {flat[0]} flat, {score(predicted, rows)[0]} fitted; "
          f"minutes miss {flat[1]} flat, {score(predicted, rows)[1]} fitted")


def weight_block(fitted):
    """The fitted weights as Python source for minutes.py."""
    names, start, sub = fitted
    lines = []
    for label, regression in (("START", start), ("SUB", sub)):
        weights = ", ".join(f'"{name}": {weight:.3f}' for name, weight in zip(names, regression.coef_[0]))
        lines.append(f"{label}_WEIGHTS = {{{weights}}}")
        lines.append(f"{label}_INTERCEPT = {regression.intercept_[0]:.3f}")
    return "\n".join(lines)


def main():
    parser = argparse.ArgumentParser(description="Fit the minutes predictor on past seasons.")
    parser.add_argument("--past-folder", default=".data/past")
    parser.add_argument("--live-folder", default=".data")
    args = parser.parse_args()
    seasons = load_seasons(args.past_folder, args.live_folder, True)
    rows = {season.name: training_rows(season) for season in seasons}
    past_names = [season.name for season in seasons[:-1]]
    for left_out in past_names:
        fitted = fit([row for name in past_names if name != left_out for row in rows[name]])
        print_scores(f"{left_out} (fitted on the others)", chances(fitted, rows[left_out]), rows[left_out])
    fitted = fit([row for name in past_names for row in rows[name]])
    current = seasons[-1].name
    print_scores(f"{current} (fitted on all past seasons)", chances(fitted, rows[current]), rows[current])
    print("\nPaste into minutes.py:\n" + weight_block(fitted))


if __name__ == "__main__":
    main()
