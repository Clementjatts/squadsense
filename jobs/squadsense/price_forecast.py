"""Our own price change forecast, built from FPL's progress figures over time.

FPL publishes each player's progress towards his next price change
(`price_change_percent`: past +100 he rises, past -100 he falls, at the
next 00:00 UK). Its own likelihood bands only say much about tonight:
the price audit found band 4 never moved the same night but mostly did
within two or three. This file looks at how fast each player's progress
has moved over the last day, works out how many nights until he crosses
100, and turns that into a chance of a rise or fall within 1, 2 and 3
nights.

The chance comes from a logistic curve with two numbers (CURVE). They
are fitted offline by `python -m squadsense.price_backtest` and typed in
here, so the sync needs no extra libraries.

Nothing here sends an alert or changes the plan unless PRICE_FORECAST_LIVE
is True, which it should only be once the backtest shows the forecast
beats FPL's bands on nights it hasn't seen.
"""

import math
from datetime import datetime, timedelta
from zoneinfo import ZoneInfo

# FPL changes prices at 00:00 UK time.
UK_TIME = ZoneInfo("Europe/London")

# Off until the backtest shows the forecast beats FPL's bands for rises
# within 2 nights on at least 21 held-out nights (see the design doc).
PRICE_FORECAST_LIVE = False
# How far back progress rows count when measuring speed, and the fewest rows needed.
SPEED_WINDOW_HOURS = 24
MIN_ROWS = 3
# Progress at which FPL changes a price.
CHANGE_AT = 100
# The chance curve: chance within k nights = 1 / (1 + exp(-(slope * (k + 0.5 - nights) + bias))).
# A starting guess until the backtest has enough nights to fit one.
CURVE = {"slope": 2.5, "bias": 0.0}
NIGHTS_AHEAD = (1, 2, 3)
# A rise chance within 2 nights at or above this sends a watchlist alert and
# a plan note (only while PRICE_FORECAST_LIVE is on). The backtest counts
# its flags at the same line.
ALERT_CHANCE = 0.7
# Days of progress history needed before the website shows the forecast.
DAYS_BEFORE_SHOWN = 7
# How far back the sync reads price rows to build tonight's forecast.
HISTORY_HOURS_READ = 48


def series_since_last_change(rows):
    """The rows (oldest first) since the player's price last changed.

    Progress starts again after a change, so older rows would make the
    speed look wrong.
    """
    ordered = sorted(rows, key=lambda row: row["taken_at"])
    start = 0
    for index in range(1, len(ordered)):
        if ordered[index]["now_cost"] != ordered[index - 1]["now_cost"]:
            start = index
    return ordered[start:]


def progress_speed(rows, now):
    """Progress per hour over the last SPEED_WINDOW_HOURS, by a straight-line fit, or None.

    `rows` should already be cut to the time since the last change. None
    when fewer than MIN_ROWS rows with a progress figure fall in the window.
    """
    window_start = now - timedelta(hours=SPEED_WINDOW_HOURS)
    points = [
        ((row["taken_at"] - window_start).total_seconds() / 3600, float(row["progress"]))
        for row in rows
        if row.get("progress") is not None and window_start <= row["taken_at"] <= now
    ]
    if len(points) < MIN_ROWS:
        return None
    mean_hour = sum(hour for hour, _ in points) / len(points)
    mean_progress = sum(progress for _, progress in points) / len(points)
    spread = sum((hour - mean_hour) ** 2 for hour, _ in points)
    if spread == 0:
        return None
    return sum((hour - mean_hour) * (progress - mean_progress) for hour, progress in points) / spread


def hours_to_next_change(now):
    """Hours from `now` until the next 00:00 UK time, when FPL changes prices."""
    local = now.astimezone(UK_TIME)
    midnight = datetime.combine(local.date() + timedelta(days=1), datetime.min.time(), tzinfo=UK_TIME)
    return (midnight - local).total_seconds() / 3600


def nights_to_cross(progress, speed, now, target):
    """How many nights until progress reaches `target` (+100 or -100), or None if it's heading away.

    1.0 means exactly at tonight's change; 0.5 means half-way to it in
    time (comfortably tonight); 2.0 means at tomorrow night's change.
    Already past the target gives 0.0.
    """
    gap = target - progress
    if gap * target <= 0:  # already at or past the target
        return 0.0
    if speed * target <= 0:  # standing still or moving the other way
        return None
    hours = gap / speed
    tonight = hours_to_next_change(now)
    if hours <= tonight:
        return hours / tonight
    return 1 + (hours - tonight) / 24


def chance_within(nights, nights_allowed, curve):
    """Chance the change happens within `nights_allowed` nights, from the estimated nights."""
    if nights is None:
        return 0.0
    score = curve["slope"] * (nights_allowed + 0.5 - nights) + curve["bias"]
    # A very slow mover can be thousands of nights away; exp() of that overflows, and the chance is 0 anyway.
    if score < -50:
        return 0.0
    return 1 / (1 + math.exp(-score))


def crossing_nights(rows, now):
    """(nights to a rise, nights to a fall) for one player, or None without enough history.

    Either can be None when progress is heading the other way. None for
    the whole result when his price is locked, his latest row has no
    progress figure or there are too few rows to measure speed.
    """
    recent = series_since_last_change(rows)
    if not recent or recent[-1].get("locked") or recent[-1].get("progress") is None:
        return None
    speed = progress_speed(recent, now)
    if speed is None:
        return None
    progress = float(recent[-1]["progress"])
    return nights_to_cross(progress, speed, now, CHANGE_AT), nights_to_cross(progress, speed, now, -CHANGE_AT)


def forecast_from_nights(rise_nights, fall_nights, curve):
    """{"nights", "direction", "rise": [1, 2, 3 nights], "fall": [...]} from the two crossing estimates.

    `direction` is 1 for heading up, -1 for heading down; `nights` is for
    that direction (None when neither is in sight).
    """
    heading_up = rise_nights is not None and (fall_nights is None or rise_nights <= fall_nights)
    nights = rise_nights if heading_up else fall_nights
    return {
        "nights": round(nights, 2) if nights is not None else None,
        "direction": 1 if heading_up else -1,
        "rise": [round(chance_within(rise_nights, k, curve), 3) for k in NIGHTS_AHEAD],
        "fall": [round(chance_within(fall_nights, k, curve), 3) for k in NIGHTS_AHEAD],
    }


def player_forecast(rows, now, curve):
    """One player's forecast (see forecast_from_nights), or None when locked or short of history."""
    crossings = crossing_nights(rows, now)
    return forecast_from_nights(*crossings, curve) if crossings is not None else None


def rows_by_player(rows):
    """{player id as text: that player's rows}."""
    grouped = {}
    for row in rows:
        grouped.setdefault(str(row["player_id"]), []).append(row)
    return grouped


def build_forecasts(rows, now, curve=None):
    """{player id as text: forecast} for every player with enough history."""
    curve = curve or CURVE
    forecasts = {}
    for player_id, player_rows in rows_by_player(rows).items():
        forecast = player_forecast(player_rows, now, curve)
        if forecast is not None:
            forecasts[player_id] = forecast
    return forecasts


def history_days(rows):
    """How many UK days the rows cover that have a progress figure (0 before the new columns existed)."""
    return len({row["taken_at"].astimezone(UK_TIME).date() for row in rows if row.get("progress") is not None})


def forecast_record(storage, now):
    """Tonight's forecasts plus how much history they stand on, for the sync to save as raw `price_forecast`.

    Reads HISTORY_HOURS_READ hours of rows for the forecast and counts
    the days of progress history kept, so the website knows when to show it.
    """
    recent = storage.load_price_history(now - timedelta(hours=HISTORY_HOURS_READ))
    return {
        "madeAt": now.isoformat(),
        "historyDays": storage.price_history_days(),
        "live": PRICE_FORECAST_LIVE,
        "players": build_forecasts(recent, now),
    }
