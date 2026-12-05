"""Data for the Price Watch page, taken from FPL's own price change predictor.

In 2026/27 every player in bootstrap-static carries FPL's official numbers:

- `price_change_percent`: progress towards the next change right now.
  Past +100 or -100 means he should rise or fall at the next change,
  which happens at 00:00 UK time.
- `price_change_projections`: where that progress is expected to be at
  the next few changes. Each has a `likelihood` from -5 to 5. Looking at
  live data, it's a banding of the projected percentage: 5 means past
  100%, 4 means 95-100%, 3 means 40-95%, and so on, negative for falls.
  The price audit (22 November to 4 December 2026, 12 nights) found that
  only 5 means tonight: 97% of band 5 moved that night, band 4 none that
  night but most within two or three, band 3 under a fifth within three.
- `price_change_locked_until`: set when FPL has frozen his price for now.

We only read the first projection (the next change). How far ahead the
later ones look isn't documented anywhere we've found.
"""

from .price_forecast import ALERT_CHANCE, DAYS_BEFORE_SHOWN, UK_TIME

# Our wording for each likelihood band. The sign gives the direction.
LIKELIHOOD_LABELS = {5: "Changes tonight", 4: "Next 2 or 3 nights", 3: "Building", 2: "Possible", 1: "Unlikely", 0: "No change"}
# Only the end band means the change is expected at the next 00:00. Price
# notes, the plan's price maths, the squad's at-risk and rising lists and
# the website's TONIGHT tag (changesTonight in web/lib/prices.ts) all use it.
TONIGHT_LIKELIHOOD = 5


def prediction_label(likelihood, locked_until):
    """Short text for the Prediction column, e.g. "Changes tonight" or "Price locked"."""
    if locked_until:
        return "Price locked"
    return LIKELIHOOD_LABELS[abs(likelihood)]


def rises_tonight(row):
    """True when a Price Watch row is expected to rise at the next 00:00 UK (and his price isn't locked)."""
    return not row["lockedUntil"] and row["likelihood"] >= TONIGHT_LIKELIHOOD


def next_change(player):
    """The first projection (next price change), or None if FPL sent none."""
    projections = player.get("price_change_projections") or []
    return min(projections, key=lambda projection: projection["offset"]) if projections else None


def likely_price_moves(bootstrap):
    """{player_id: +1 or -1} for players FPL expects to rise or fall at the next change (00:00 UK).

    Only TONIGHT_LIKELIHOOD counts, and locked prices are left out. Prices are in tenths of a million, so +1 is £0.1m.
    """
    moves = {}
    for player in bootstrap["elements"]:
        projection = next_change(player)
        if projection is None or player.get("price_change_locked_until"):
            continue
        if abs(projection["likelihood"]) >= TONIGHT_LIKELIHOOD:
            moves[player["id"]] = 1 if projection["likelihood"] > 0 else -1
    return moves


def price_day(now):
    """The UK date of the next price change for a sync run at `now` (a timezone-aware datetime).

    Prices change at 00:00 UK, so every run during one UK day predicts the
    same change. This is 23:00 UTC in summer, which is why UK time is used.
    """
    return now.astimezone(UK_TIME).date().isoformat()


def predictions_record(bootstrap, now):
    """Tonight's predictions for every player: {"day", "players": {id: [price, likelihood]}}.

    The sync saves this under one name per UK day, so the last run before
    00:00 is the one kept. A locked price is saved with likelihood 0.
    price_audit.py later checks these against the next day's prices.
    """
    players = {}
    for player in bootstrap["elements"]:
        projection = next_change(player)
        likelihood = 0 if player.get("price_change_locked_until") or projection is None else projection["likelihood"]
        players[str(player["id"])] = [player["now_cost"], likelihood]
    return {"day": price_day(now), "takenAt": now.isoformat(), "players": players}


def watch_row(player, teams_by_id, position_names, squad_ids, forecasts):
    """One player's row for the Price Watch table.

    `forecasts` is our own forecast by player id as text (price_forecast.py);
    a player without one gets None.
    """
    projection = next_change(player)
    likelihood = projection["likelihood"] if projection else 0
    return {
        "id": player["id"],
        "name": player["web_name"],
        "team": teams_by_id[player["team"]]["short_name"],
        "position": position_names[player["element_type"]],
        "price": player["now_cost"],
        "ownership": float(player["selected_by_percent"]),
        "netTransfers": player["transfers_in_event"] - player["transfers_out_event"],
        "progress": float(player["price_change_percent"]),
        "projected": float(projection["projected_percent"]) if projection else None,
        "likelihood": likelihood,
        "prediction": prediction_label(likelihood, player.get("price_change_locked_until")),
        "lockedUntil": player.get("price_change_locked_until"),
        "changedThisWeek": player["cost_change_event"],
        "inSquad": player["id"] in squad_ids,
        "forecast": forecasts.get(str(player["id"])),
    }


def price_timing_note(move, rows_by_id):
    """A line about tonight's price change for one transfer, or None.

    Buying a player before he rises saves £0.1m; selling one before he
    falls keeps £0.1m. Both only matter if the move happens before the
    next change at 00:00 UK time.
    """
    incoming = rows_by_id.get(move["in"])
    outgoing = rows_by_id.get(move["out"])
    buy_rises = incoming is not None and not incoming["lockedUntil"] and incoming["likelihood"] >= TONIGHT_LIKELIHOOD
    sell_falls = outgoing is not None and not outgoing["lockedUntil"] and outgoing["likelihood"] <= -TONIGHT_LIKELIHOOD
    if buy_rises and sell_falls:
        return f'Before 00:00: {incoming["name"]} may rise and {outgoing["name"]} may fall'
    if buy_rises:
        return f'Before 00:00: {incoming["name"]} may rise £0.1m'
    if sell_falls:
        return f'Before 00:00: {outgoing["name"]} may fall £0.1m'
    return None


def add_price_timing(suggestions, price_watch):
    """Adds `priceNote` to each transfer suggestion (None when prices are steady)."""
    rows_by_id = {row["id"]: row for row in price_watch["players"]}
    for move in suggestions:
        move["priceNote"] = price_timing_note(move, rows_by_id)
    return suggestions


def forecast_summary(record):
    """What the website needs to know about our forecast as a whole, or None when there isn't one.

    `ready` turns the Price Watch column on once DAYS_BEFORE_SHOWN days of
    progress history exist; `live` says the backtest has passed and the
    alerts use it (price_forecast.PRICE_FORECAST_LIVE).
    """
    if not record:
        return None
    return {
        "ready": record["historyDays"] >= DAYS_BEFORE_SHOWN,
        "live": record["live"],
        "historyDays": record["historyDays"],
        "madeAt": record["madeAt"],
    }


def build_price_watch(bootstrap, squad_ids, position_names, forecast_record=None):
    """Every player FPL is tracking, closest to a change first, plus the summary cards.

    Players with no movement at all are left out unless they're in the
    squad, to keep the snapshot small. `forecast_record` is the saved
    raw `price_forecast` (price_forecast.forecast_record), if any.
    """
    teams_by_id = {team["id"]: team for team in bootstrap["teams"]}
    forecasts = forecast_record["players"] if forecast_record else {}
    rows = [
        watch_row(player, teams_by_id, position_names, squad_ids, forecasts)
        for player in bootstrap["elements"]
        if float(player["price_change_percent"]) != 0 or player["id"] in squad_ids
    ]
    rows.sort(key=lambda row: abs(row["progress"]), reverse=True)

    mine = [row for row in rows if row["inSquad"] and not row["lockedUntil"]]
    return {
        "calibrating": any(player.get("price_change_calibrating") for player in bootstrap["elements"]),
        "forecast": forecast_summary(forecast_record),
        "atRisk": [row["id"] for row in mine if row["likelihood"] <= -TONIGHT_LIKELIHOOD],
        "rising": [row["id"] for row in mine if row["likelihood"] >= TONIGHT_LIKELIHOOD],
        "players": rows,
    }


def forecast_is_live(price_watch):
    """True when our own forecast has passed its backtest and may drive alerts and plan notes."""
    summary = price_watch.get("forecast")
    return bool(summary and summary["live"])


def rises_soon(row):
    """True when our forecast gives a rise within 2 nights at least ALERT_CHANCE (and FPL doesn't already say tonight)."""
    forecast = row.get("forecast")
    return bool(forecast) and forecast["rise"][1] >= ALERT_CHANCE and not rises_tonight(row)


def add_forecast_notes(plan, price_watch):
    """Adds "buy early" to the plan's first-week buys our forecast expects to rise within 2 nights.

    Only while the forecast is live, and only on moves with no price note
    yet (tonight's notes from FPL's band come first).
    """
    if not plan or not plan.get("weeks") or not forecast_is_live(price_watch):
        return
    rows_by_id = {row["id"]: row for row in price_watch["players"]}
    for move in plan["weeks"][0]["moves"]:
        row = rows_by_id.get(move["in"])
        if not move.get("priceNote") and row and rises_soon(row):
            move["priceNote"] = "buy early: likely to rise £0.1m within 2 nights"
