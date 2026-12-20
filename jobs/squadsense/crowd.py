"""What other managers do, as a small nudge on every player's xP.

Clement wants the Planner to be followable without his own judgment, so
the top managers' choices go into the numbers instead of into a warning
note. Two signals, each from -1 to +1:

- ownership: how many of the top 1,000 owned the player at the last
  deadline (their new picks stay hidden until the next deadline passes),
  against the most-owned player. 2 x owned / most owned - 1, so the
  most-owned player is +1 and an unowned one -1.
- transfers: this week's net transfers across all of FPL against the
  biggest mover's, so the most-bought player is +1 and the most-sold -1.
  It's the only fresh crowd signal before a deadline, and it reacts to
  injury and team news the model can't read.

Each player's xP is multiplied by 1 + OWNERSHIP_WEIGHT x ownership +
TRANSFER_WEIGHT x transfers, for every week the model forecasts, so the
plan, captain, chips and every page follow it.

Both weights stay 0 (off) unless a backtest shows the nudge earns points;
see docs/backtest-results.md. Past seasons have no top-1,000 picks, so
the backtests use overall ownership (`OWNERSHIP_SOURCE` "overall") as a
stand-in, and the top-1,000 version is scored week by week from the saved
forecasts with `python -m squadsense.crowd_check`.
"""

OWNERSHIP_WEIGHT = 0.0
TRANSFER_WEIGHT = 0.0
# "top1k": share of the top 1,000 teams (top_managers.py), "overall": FPL's own selected_by_percent.
OWNERSHIP_SOURCE = "top1k"
TOP_TIER = "1000"  # the tier key in top_managers' saved totals


def relative_ownership(owned):
    """{player_id: 2 x owned / most owned - 1} from {player_id: owners (a count or a share)}. Empty without owners."""
    most = max(owned.values(), default=0)
    if most <= 0:
        return {}
    return {player_id: 2 * count / most - 1 for player_id, count in owned.items()}


def relative_transfers(net):
    """{player_id: net transfers / biggest absolute net}, from -1 to +1. Empty when nobody moved."""
    biggest = max((abs(value) for value in net.values()), default=0)
    if biggest <= 0:
        return {}
    return {player_id: value / biggest for player_id, value in net.items()}


def top_ownership(saved_top):
    """{player_id: share of top-1,000 teams owning him} from top_managers' saved totals, or {} without them."""
    tier = (saved_top or {}).get("tiers", {}).get(TOP_TIER)
    if not tier or not tier.get("teams"):
        return {}
    return {int(player_id): line[0] / tier["teams"] for player_id, line in tier["players"].items()}


def live_signals(bootstrap, saved_top):
    """(ownership, transfers) signals for the coming week from FPL's live data and the saved top managers.

    With the top-1,000 source, a player missing from their picks is
    unowned, so he gets -1. Transfers come from bootstrap's counts since
    the last deadline.
    """
    players = bootstrap["elements"]
    if OWNERSHIP_SOURCE == "top1k":
        shares = top_ownership(saved_top)
        ownership = relative_ownership({player["id"]: shares.get(player["id"], 0.0) for player in players}) if shares else {}
    else:
        ownership = relative_ownership({player["id"]: float(player.get("selected_by_percent") or 0) for player in players})
    transfers = relative_transfers({
        player["id"]: (player.get("transfers_in_event") or 0) - (player.get("transfers_out_event") or 0) for player in players
    })
    return ownership, transfers


def history_signals(histories, week):
    """(ownership, transfers) signals for `week` from history rows, for the backtests.

    A history row's `selected` and `transfers_balance` are set at that
    week's deadline, before any of its matches, so the backtest can use
    them without seeing the result. This is overall ownership, not the
    top 1,000's. Players without a match that week are left out.
    """
    owned, net = {}, {}
    for player_id, rows in histories.items():
        row = next((row for row in rows if row["round"] == week and "selected" in row), None)
        if row:
            owned[player_id] = row["selected"]
            net[player_id] = row.get("transfers_balance", 0)
    return relative_ownership(owned), relative_transfers(net)


def is_on():
    """True when either weight is set, so the nudge changes anything."""
    return bool(OWNERSHIP_WEIGHT or TRANSFER_WEIGHT)


def factor(player_id, signals):
    """The xP multiplier for one player: 1 + each weight x his signal (0 when he has none)."""
    ownership, transfers = signals
    return 1 + OWNERSHIP_WEIGHT * ownership.get(player_id, 0.0) + TRANSFER_WEIGHT * transfers.get(player_id, 0.0)
