"""Scores our price forecast (price_forecast.py) against FPL's own likelihood bands.

For every UK day in the saved price rows, it builds the forecast the way
the last sync before 00:00 would have, then checks each player's price
over the next 1, 2 and 3 nights. Each night is scored with a chance
curve fitted only on nights whose outcomes were already known by then (a
rolling start), so every scored night is one the forecast hasn't seen.

FPL's side of the comparison: each band (-5 to 5, from the first
projection) is turned into a chance from how often that band moved, on
the same earlier nights.

The main number is the Brier score (the average squared gap between the
chance given and what happened, lower is better) for "rises within 2
nights". PRICE_FORECAST_LIVE should only be switched on once ours beats
the band's over at least 21 scored nights. The report also prints the
curve fitted on every night, to type into price_forecast.CURVE.

Run from jobs/:  python -m squadsense.price_backtest
(It reads Supabase when DATABASE_URL is set, otherwise the local .data folder.)
"""

import argparse
import bisect
from datetime import date, datetime, timedelta, timezone

import numpy as np

from .price_forecast import ALERT_CHANCE, CURVE, HISTORY_HOURS_READ, NIGHTS_AHEAD, UK_TIME, chance_within, crossing_nights, rows_by_player

# Scored nights need this many earlier nights to fit on first.
FIRST_SCORED_NIGHT = 7
# Held-out nights needed before the forecast can be switched on (see the design doc).
NIGHTS_TO_SWITCH_ON = 21
# The grid the chance curve is fitted over.
SLOPES = np.arange(0.5, 6.01, 0.25)
BIASES = np.arange(-4.0, 4.01, 0.25)
DIRECTIONS = ("rise", "fall")


def uk_day(moment):
    """The UK date of a run, as text. Prices change at 00:00 UK, so this is the night it predicts."""
    return moment.astimezone(UK_TIME).date().isoformat()


def next_day(day, days=1):
    """The ISO date `days` after `day`."""
    return (date.fromisoformat(day) + timedelta(days=days)).isoformat()


def closing_prices(rows):
    """{day: {player id: price at that day's last run}} and {day: time of that last run}."""
    prices, cutoffs = {}, {}
    for row in sorted(rows, key=lambda row: row["taken_at"]):
        day = uk_day(row["taken_at"])
        prices.setdefault(day, {})[str(row["player_id"])] = row["now_cost"]
        cutoffs[day] = row["taken_at"]
    return prices, cutoffs


def outcomes(rows):
    """{day: {player id: {"rise": [within 1, 2, 3 nights], "fall": [...]}}}.

    Only days followed by three days of rows are included, since the
    later nights couldn't be checked otherwise.
    """
    prices, _ = closing_prices(rows)
    result = {}
    for day, players in prices.items():
        later = [prices.get(next_day(day, nights)) for nights in NIGHTS_AHEAD]
        if any(following is None for following in later):
            continue
        result[day] = {}
        for player_id, price in players.items():
            if all(player_id in following for following in later):
                result[day][player_id] = {
                    "rise": [following[player_id] > price for following in later],
                    "fall": [following[player_id] < price for following in later],
                }
    return result


def first_band(row):
    """FPL's likelihood band for the next change in a price row (0 when it sent none)."""
    projections = row.get("projections") or []
    return projections[0][2] if projections else 0


def night_samples(grouped, day, cutoff, day_outcomes):
    """One sample per player for one night: our crossing estimates, FPL's band and what happened.

    Built from the HISTORY_HOURS_READ hours of rows up to `cutoff`, the
    same rows the live sync reads. Players with no progress figure or a
    locked price at the cutoff are left out; players heading nowhere keep
    None estimates (a chance of 0).
    """
    samples = []
    start = cutoff - timedelta(hours=HISTORY_HOURS_READ)
    for player_id, outcome in day_outcomes.items():
        player_rows, times = grouped.get(player_id, ([], []))
        window = player_rows[bisect.bisect_left(times, start):bisect.bisect_right(times, cutoff)]
        if not window or window[-1].get("progress") is None or window[-1].get("locked"):
            continue
        crossings = crossing_nights(window, cutoff) or (None, None)
        samples.append({
            "day": day, "player": player_id, "band": first_band(window[-1]),
            "nights": {"rise": crossings[0], "fall": crossings[1]}, **outcome,
        })
    return samples


def all_samples(rows):
    """{day: samples} for every day with outcomes, oldest first."""
    grouped = {}
    for player_id, player_rows in rows_by_player(rows).items():
        ordered = sorted(player_rows, key=lambda row: row["taken_at"])
        grouped[player_id] = (ordered, [row["taken_at"] for row in ordered])
    _, cutoffs = closing_prices(rows)
    return {
        day: night_samples(grouped, day, cutoffs[day], day_outcomes)
        for day, day_outcomes in sorted(outcomes(rows).items())
    }


def fit_curve(samples):
    """The slope and bias on the grid with the lowest Brier score over both directions and 1 to 3 nights.

    Samples with no crossing in sight are left out: their chance is 0
    whatever the curve, so they can't change which curve fits best.
    """
    nights, allowed, moved = [], [], []
    for sample in samples:
        for direction in DIRECTIONS:
            if sample["nights"][direction] is None:
                continue
            for index, nights_allowed in enumerate(NIGHTS_AHEAD):
                nights.append(sample["nights"][direction])
                allowed.append(nights_allowed)
                moved.append(float(sample[direction][index]))
    if not nights:
        return dict(CURVE)
    gap = np.array(allowed) + 0.5 - np.array(nights)
    target = np.array(moved)
    best = None
    for slope in SLOPES:
        for bias in BIASES:
            chances = 1 / (1 + np.exp(-(slope * gap + bias)))
            score = float(np.mean((chances - target) ** 2))
            if best is None or score < best[0]:
                best = (score, float(slope), float(bias))
    return {"slope": best[1], "bias": best[2]}


def band_rates(samples):
    """{(band, direction, nights index): chance} from how often each band moved that way.

    Bands seen only a few times are pulled toward that direction's
    overall rate (two made-up samples at the overall rate).
    """
    counts, overall = {}, {}
    for sample in samples:
        for direction in DIRECTIONS:
            for index in range(len(NIGHTS_AHEAD)):
                moved = sample[direction][index]
                key = (sample["band"], direction, index)
                seen, hits = counts.get(key, (0, 0))
                counts[key] = (seen + 1, hits + moved)
                seen, hits = overall.get((direction, index), (0, 0))
                overall[(direction, index)] = (seen + 1, hits + moved)
    rates = {}
    for (band, direction, index), (seen, hits) in counts.items():
        all_seen, all_hits = overall[(direction, index)]
        prior = all_hits / all_seen
        rates[(band, direction, index)] = (hits + 2 * prior) / (seen + 2)
    rates["overall"] = {key: hits / seen for key, (seen, hits) in overall.items()}
    return rates


def band_chance(rates, band, direction, index):
    """FPL's band as a chance, falling back to the overall rate for a band not seen before."""
    return rates.get((band, direction, index), rates["overall"].get((direction, index), 0.0))


def score_night(samples, curve, rates):
    """Brier scores and flag counts for one night, ours against FPL's band.

    Keys: "<direction><nights>" for rise1, rise2 and fall2, each with
    ours, band, n; and flags for rises within 2 nights.
    """
    scores = {}
    for direction, nights_allowed in (("rise", 1), ("rise", 2), ("fall", 2)):
        index = NIGHTS_AHEAD.index(nights_allowed)
        ours = [chance_within(sample["nights"][direction], nights_allowed, curve) for sample in samples]
        band = [band_chance(rates, sample["band"], direction, index) for sample in samples]
        moved = [float(sample[direction][index]) for sample in samples]
        scores[f"{direction}{nights_allowed}"] = {
            "ours": sum((chance - hit) ** 2 for chance, hit in zip(ours, moved)),
            "band": sum((chance - hit) ** 2 for chance, hit in zip(band, moved)),
            "n": len(samples),
        }
        if (direction, nights_allowed) == ("rise", 2):
            scores["flags"] = {
                "moves": int(sum(moved)),
                "oursFlagged": sum(chance >= ALERT_CHANCE for chance in ours),
                "oursRight": sum(chance >= ALERT_CHANCE and hit > 0 for chance, hit in zip(ours, moved)),
                "bandFlagged": sum(chance >= ALERT_CHANCE for chance in band),
                "bandRight": sum(chance >= ALERT_CHANCE and hit > 0 for chance, hit in zip(band, moved)),
            }
    return scores


def rolling_scores(rows, first=FIRST_SCORED_NIGHT):
    """Scores every night from the `first`-th on, each with a curve fitted on earlier, already-settled nights.

    A night's outcomes are settled three days later, so a night only
    trains the curve for nights at least three days after it.
    """
    samples_by_day = all_samples(rows)
    days = list(samples_by_day)
    nights = []
    for day in days[first:]:
        training = [
            sample for earlier in days if next_day(earlier, NIGHTS_AHEAD[-1]) <= day for sample in samples_by_day[earlier]
        ]
        if not training or not samples_by_day[day]:
            continue
        curve = fit_curve(training)
        nights.append({"day": day, "curve": curve, **score_night(samples_by_day[day], curve, band_rates(training))})
    every_sample = [sample for day in days for sample in samples_by_day[day]]
    return {
        "daysWithOutcomes": len(days),
        "first": first,
        "nights": nights,
        "fittedCurve": fit_curve(every_sample) if every_sample else None,
    }


def totals(nights, key):
    """(our Brier, band Brier, player-nights) summed over the scored nights for one score key."""
    n = sum(night[key]["n"] for night in nights)
    if n == 0:
        return None
    return sum(night[key]["ours"] for night in nights) / n, sum(night[key]["band"] for night in nights) / n, n


def report_text(report):
    """The backtest as text: Brier scores, flags, the switch-on verdict and the fitted curve."""
    nights = report["nights"]
    if not nights:
        needed = max(1, report["first"] + 1 - report["daysWithOutcomes"])
        return (
            f"Not enough data yet: {report['daysWithOutcomes']} night(s) with progress history and settled outcomes. "
            f"The backtest needs {needed} more night(s) before it can score one."
        )
    lines = [f"{len(nights)} held-out night(s) scored, {nights[0]['day']} to {nights[-1]['day']}", "Brier score (lower is better):"]
    labels = {"rise1": "rises tonight", "rise2": "rises within 2 nights", "fall2": "falls within 2 nights"}
    for key, label in labels.items():
        summed = totals(nights, key)
        if summed:
            ours, band, n = summed
            lines.append(f"  {label:<22} ours {ours:.4f}   FPL band {band:.4f}   ({n} player-nights)")
    flags = {key: sum(night["flags"][key] for night in nights) for key in nights[0]["flags"]}
    lines.append(f"Rises within 2 nights: {flags['moves']} in all.")
    lines.append(f"  ours flagged {flags['oursFlagged']}, right {flags['oursRight']}; FPL band flagged {flags['bandFlagged']}, right {flags['bandRight']}")
    ours, band, _ = totals(nights, "rise2")
    if len(nights) < NIGHTS_TO_SWITCH_ON:
        verdict = f"Keep PRICE_FORECAST_LIVE off: {NIGHTS_TO_SWITCH_ON - len(nights)} more held-out night(s) needed."
    elif ours < band:
        verdict = "Ours beats FPL's band for rises within 2 nights: PRICE_FORECAST_LIVE can be switched on."
    else:
        verdict = "Ours doesn't beat FPL's band for rises within 2 nights: keep PRICE_FORECAST_LIVE off."
    lines.append(verdict)
    if report["fittedCurve"]:
        lines.append(f"Curve fitted on every night (for price_forecast.CURVE): {report['fittedCurve']}")
    return "\n".join(lines)


def main():
    parser = argparse.ArgumentParser(description="Score our price forecast against FPL's likelihood bands.")
    parser.add_argument("--local-folder", default=".data", help="The sync job's local data folder, used when DATABASE_URL isn't set")
    args = parser.parse_args()
    # Imported here: sync imports most of the package, which this module's tests don't need.
    from .sync import choose_storage

    rows = choose_storage(args.local_folder).load_price_history(datetime(2000, 1, 1, tzinfo=timezone.utc))
    print(report_text(rolling_scores(rows)))


if __name__ == "__main__":
    main()
