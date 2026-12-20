"""Backtest: would following the five-week plan and chip strategy have scored more?

Each half of each downloaded past season is replayed week by week. Every
week, a manager decides using only matches played before that week, makes
that week's moves (and plays a chip if the decision says so), and scores
the real points his lineup got. The managers (MANAGERS) are:

- strategy: the app's full strategy (strategy.plan_and_chips), transfers
  and chips planned together, exactly the code the website uses
- margins: the same, but every chip must beat saving it by TIGHTER_MARGINS
- margins+hits: margins, and each hit costs EXTRA_HIT_PENALTY more when planning
- plan: the five-week transfer plan with no chips
- plan+hits: the plan with the extra hit cost
- single: the best single transfer each week, if it beats rolling
  (planner.suggest_transfers, the older advice)
- hold: never transfers, never plays a chip
- strategy+roadmap: the strategy with keep values from the season
  roadmap (roadmap.py) instead of today's squad
- strategy+own0.02, strategy+tr0.02, strategy+crowd0.02: the strategy
  with crowd.py's ownership, transfer or both weights at the number given

By default the first five run; --managers picks others. --double-weight
sets strategy.DOUBLE_WEIGHT for the run, and doubles only count as known
DOUBLE_NOTICE_WEEKS ahead (see chip_backtest.py).

All four start each half from the same model-picked squad (nobody's real
past squads are available) with one free transfer. Real points use the
lineup and captain the model would have picked, with automatic subs and
the vice-captain stepping in, as FPL does.

Run from jobs/ (it takes a while; about an hour per season). Seasons can
run side by side in separate terminals with --season:

    python -m squadsense.plan_backtest --season 2023-24
"""

import argparse
import statistics
from contextlib import contextmanager
from dataclasses import dataclass, field
from pathlib import Path

from . import crowd, rules, strategy, transfer_solver
from .chip_backtest import DOUBLE_NOTICE_WEEKS, HALVES, SeasonForecaster, starting_squad
from .fixtures import fixtures_by_team_and_week
from .model import player_rates, with_crowd
from .past_seasons import load_season
from .planner import best_lineup, suggest_transfers
from .snapshot import ModelResults
from .squad_state import SquadState

WINDOW = 5
POOL_PER_POSITION = 50  # players per position the strategy may consider; keeps the backtest's squad searches quick
# Settings the variants try. The live app's own values are in strategy.CHIP_MARGINS and transfer_solver.HIT_PENALTY.
TIGHTER_MARGINS = {"wildcard": 5.0, "freehit": 3.0, "bboost": 3.0, "3xc": 3.0}
EXTRA_HIT_PENALTY = 2.0
# FPL Review's solver defaults: later weeks count 0.85 as much each week, and a
# banked free transfer is worth 1.75 points. Its bench weights (0.30, 0.10 and
# 0.03 by bench order, 0.03 for the keeper) add up to about 0.12 per bench player.
FPL_REVIEW_DISCOUNT = 0.85
FPL_REVIEW_FREE_TRANSFER_VALUE = 1.75
FPL_REVIEW_BENCH_WEIGHT = 0.12
# Weeks over which a chip's margin falls to 0 before it expires, for strategy+decay.
MARGIN_DECAY_WEEKS = 4
CHIP_WINDOWS = [{"start_event": 1, "stop_event": 19}, {"start_event": 20, "stop_event": 38}]


@dataclass
class Settings:
    """A variant's settings. None keeps the live app's value.

    `discount`, `end_free_transfer_value` and `bench_weight` replace the
    transfer solver's WEEKLY_DISCOUNT, END_FREE_TRANSFER_VALUE and
    BENCH_WEIGHT (FPL Review's defaults are tried as FPL_REVIEW_*).
    `roadmap` turns on strategy.ROADMAP_KEEP_VALUES, `margin_decay_weeks`
    sets strategy.CHIP_MARGIN_DECAY_WEEKS and `autosub_cover` turns on
    strategy.AUTOSUB_COVER. `ownership_weight` and `transfer_weight` set
    crowd.py's weights (overall ownership, since past seasons have no
    top-1,000 picks).
    """

    margins: dict | None = None
    hit_penalty: float | None = None
    discount: float | None = None
    end_free_transfer_value: float | None = None
    bench_weight: float | None = None
    roadmap: bool | None = None
    margin_decay_weeks: int | None = None
    autosub_cover: bool | None = None
    ownership_weight: float | None = None
    transfer_weight: float | None = None


# Settings names in strategy.py and transfer_solver.py, by Settings field.
SETTING_TARGETS = {
    "margins": (strategy, "CHIP_MARGINS"),
    "hit_penalty": (transfer_solver, "HIT_PENALTY"),
    "discount": (transfer_solver, "WEEKLY_DISCOUNT"),
    "end_free_transfer_value": (transfer_solver, "END_FREE_TRANSFER_VALUE"),
    "bench_weight": (transfer_solver, "BENCH_WEIGHT"),
    "roadmap": (strategy, "ROADMAP_KEEP_VALUES"),
    "margin_decay_weeks": (strategy, "CHIP_MARGIN_DECAY_WEEKS"),
    "autosub_cover": (strategy, "AUTOSUB_COVER"),
    "ownership_weight": (crowd, "OWNERSHIP_WEIGHT"),
    "transfer_weight": (crowd, "TRANSFER_WEIGHT"),
}


@contextmanager
def using(settings):
    """Swaps in a variant's settings for one decision, then puts the live values back."""
    saved = {name: getattr(module, attribute) for name, (module, attribute) in SETTING_TARGETS.items()}
    for name, (module, attribute) in SETTING_TARGETS.items():
        value = getattr(settings, name)
        if value is not None:
            setattr(module, attribute, value)
    try:
        yield
    finally:
        for name, (module, attribute) in SETTING_TARGETS.items():
            setattr(module, attribute, saved[name])


@dataclass
class Manager:
    """One manager's squad, money and chips as the half goes on."""

    squad: list
    bank: int
    purchase_prices: dict
    free_transfers: int = 1
    chips_used: list = field(default_factory=list)
    points: int = 0
    chip_weeks: dict = field(default_factory=dict)
    hits: int = 0


def players_at(forecaster, week, pool_ids):
    """Player records as they stood before `week`, for everyone in the pool."""
    return {player_id: {**forecaster.player_at(player_id, week), "chance_of_playing_next_round": None} for player_id in pool_ids}


def decision_inputs(forecaster, week, last_week, manager):
    """Everything a manager needs to decide in `week`: players, xP for the window and the squad state."""
    context = forecaster.contexts[week]
    known = [player_id for player_id, rows in context.past_histories.items() if rows]
    window = [later for later in range(week, min(week + WINDOW, last_week + 1)) if later in forecaster.contexts]
    forecast = forecaster.forecast(known, week, window)
    pool = set(manager.squad)
    for position in rules.SQUAD_SHAPE:
        in_position = [p for p in known if forecaster.season.players[p]["element_type"] == position]
        in_position.sort(key=lambda p: sum(forecast[p].values()), reverse=True)
        pool.update(in_position[:POOL_PER_POSITION])
    players = players_at(forecaster, week, pool)
    selling = {p: rules.selling_price(manager.purchase_prices[p], players[p]["now_cost"]) for p in manager.squad}
    state = SquadState(
        team_id=0, gameweek=week, bank=manager.bank, free_transfers=manager.free_transfers, player_ids=list(manager.squad),
        captain_id=manager.squad[0], vice_captain_id=manager.squad[1], selling_prices=selling,
        purchase_prices=dict(manager.purchase_prices), chips_used=list(manager.chips_used), squad_source="fpl",
    )
    return players, {p: forecast[p] for p in pool}, window, state, context


def strategy_decision(forecaster, week, last_week, manager):
    """The app's strategy: this week's moves and chip from strategy.plan_and_chips()."""
    players, forecast, window, state, context = decision_inputs(forecaster, week, last_week, manager)
    bootstrap = {
        "elements": [{**player, "web_name": player.get("web_name", str(player_id)), "selected_by_percent": "0"} for player_id, player in players.items()],
        "teams": forecaster.season.teams,
        "events": [{"id": event} for event in range(1, 39)],
        "chips": CHIP_WINDOWS,
    }
    league_rates = forecaster.rates(week)
    rates = with_crowd({p: league_rates.get(p) or player_rates(players[p], context.past_histories.get(p, [])) for p in players},
                       context.crowd_signals)
    schedule = fixtures_by_team_and_week(forecaster.season.fixtures, window[0], window[-1])
    results = ModelResults(forecast, schedule, rates, context.fixture_model, {})
    plan, _, _, _, _ = strategy.plan_and_chips(bootstrap, forecaster.season.fixtures, results, state, window)
    first = plan["weeks"][0] if plan else {"moves": [], "chip": None, "freeHitSquad": None}
    return first["moves"], first["chip"], first["freeHitSquad"], players, forecast


def plan_decision(forecaster, week, last_week, manager):
    """The five-week plan with no chips: this week's moves."""
    players, forecast, window, state, _ = decision_inputs(forecaster, week, last_week, manager)
    plan = transfer_solver.solve_transfer_plan(state, players, forecast, window)
    return plan["weeks"][0]["moves"], None, None, players, forecast


def single_decision(forecaster, week, last_week, manager):
    """The best single transfer, if its advice is to make it rather than roll."""
    players, forecast, window, state, _ = decision_inputs(forecaster, week, last_week, manager)
    moves = suggest_transfers(state, players, forecast, window, limit=1)
    chosen = [{"out": move["out"], "in": move["in"]} for move in moves if move["advice"] == "make"]
    return chosen, None, None, players, forecast


def hold_decision(forecaster, week, last_week, manager):
    """Never transfer."""
    players, forecast, _, _, _ = decision_inputs(forecaster, week, last_week, manager)
    return [], None, None, players, forecast


MANAGERS = {
    "strategy": (strategy_decision, Settings()),
    "margins": (strategy_decision, Settings(margins=TIGHTER_MARGINS)),
    "margins+hits": (strategy_decision, Settings(margins=TIGHTER_MARGINS, hit_penalty=EXTRA_HIT_PENALTY)),
    "plan": (plan_decision, Settings()),
    "plan+hits": (plan_decision, Settings(hit_penalty=EXTRA_HIT_PENALTY)),
    "plan+decay": (plan_decision, Settings(discount=FPL_REVIEW_DISCOUNT)),
    "plan+ftvalue": (plan_decision, Settings(end_free_transfer_value=FPL_REVIEW_FREE_TRANSFER_VALUE)),
    "plan+bench": (plan_decision, Settings(bench_weight=FPL_REVIEW_BENCH_WEIGHT)),
    "plan+fplreview": (plan_decision, Settings(discount=FPL_REVIEW_DISCOUNT, end_free_transfer_value=FPL_REVIEW_FREE_TRANSFER_VALUE)),
    "strategy+fplreview": (strategy_decision, Settings(discount=FPL_REVIEW_DISCOUNT, end_free_transfer_value=FPL_REVIEW_FREE_TRANSFER_VALUE)),
    "strategy+roadmap": (strategy_decision, Settings(roadmap=True)),
    "strategy+decay": (strategy_decision, Settings(margin_decay_weeks=MARGIN_DECAY_WEEKS)),
    "strategy+cover": (strategy_decision, Settings(autosub_cover=True)),
    "strategy+ftvalue": (strategy_decision, Settings(end_free_transfer_value=FPL_REVIEW_FREE_TRANSFER_VALUE)),
    "strategy+cover+ftvalue": (strategy_decision, Settings(autosub_cover=True, end_free_transfer_value=FPL_REVIEW_FREE_TRANSFER_VALUE)),
    "single": (single_decision, Settings()),
    "hold": (hold_decision, Settings()),
}
DEFAULT_MANAGERS = ("strategy", "margins", "margins+hits", "plan", "plan+hits")
# Crowd managers are named by signal and weight, e.g. strategy+own0.02, strategy+tr0.05 or strategy+crowd0.1 (both).
CROWD_PREFIXES = {"strategy+own": ("ownership_weight",), "strategy+tr": ("transfer_weight",),
                  "strategy+crowd": ("ownership_weight", "transfer_weight")}


def manager_spec(name):
    """(decision function, settings) for a manager name, or None if the name is unknown."""
    if name in MANAGERS:
        return MANAGERS[name]
    for prefix, fields in CROWD_PREFIXES.items():
        weight = name[len(prefix):]
        if name.startswith(prefix) and weight.replace(".", "", 1).isdigit():
            return strategy_decision, Settings(**{field: float(weight) for field in fields})
    return None


def real_points(squad, chip, players, forecast, forecaster, week):
    """Real points for the lineup the model would pick, with automatic subs, vice-captain and the chip."""
    lineup = best_lineup(squad, players, forecast, week)
    points = {p: forecaster.real_points(p, week) for p in squad}
    played = {p: any(row["round"] == week and row["minutes"] > 0 for row in forecaster.season.histories.get(p, [])) for p in squad}
    if chip == "bboost":
        counted = list(squad)
    else:
        counted = list(lineup["starters"])
        bench = list(lineup["bench"])
        for starter in [p for p in counted if not played[p]]:
            is_keeper = players[starter]["element_type"] == 1
            sub = next((p for p in bench if played[p] and (players[p]["element_type"] == 1) == is_keeper), None)
            if sub is not None:
                bench.remove(sub)
                counted[counted.index(starter)] = sub
    captain = lineup["captain"] if played[lineup["captain"]] else lineup["vice_captain"]
    extra = 2 if chip == "3xc" else 1
    return sum(points[p] for p in counted) + (extra * points[captain] if captain in counted else 0)


def apply_week(manager, moves, chip, free_hit_squad, players, forecast, forecaster, week):
    """Makes the week's moves, pays any hits, plays the chip and adds the real points."""
    if chip:
        manager.chips_used.append({"name": chip, "event": week})
        manager.chip_weeks[chip] = week
    unlimited = chip in ("wildcard", "freehit")
    for move in moves:
        sell = rules.selling_price(manager.purchase_prices.pop(move["out"]), players[move["out"]]["now_cost"])
        buy = players[move["in"]]["now_cost"]
        manager.bank += sell - buy
        manager.squad[manager.squad.index(move["out"])] = move["in"]
        manager.purchase_prices[move["in"]] = buy
    hits = 0 if unlimited else max(0, len(moves) - manager.free_transfers) * rules.POINTS_PER_EXTRA_TRANSFER
    manager.hits += hits
    # The Free Hit squad comes from the same pool, so `players` already has everyone in it.
    playing_squad = free_hit_squad if chip == "freehit" and free_hit_squad else manager.squad
    manager.points += real_points(playing_squad, chip, players, forecast, forecaster, week) - hits
    used = 0 if unlimited else len(moves)
    manager.free_transfers = min(rules.MAX_BANKED_FREE_TRANSFERS, max(0, manager.free_transfers - used) + 1)


def replay_half(forecaster, start, stop, names=DEFAULT_MANAGERS):
    """Every manager's real points for one half of a season."""
    weeks = [week for week in range(start, stop + 1) if week in forecaster.contexts]
    squad = starting_squad(forecaster, weeks[0])
    prices = {p: forecaster.player_at(p, weeks[0])["now_cost"] for p in squad}
    managers = {name: Manager(squad=list(squad), bank=rules.STARTING_BUDGET - sum(prices.values()), purchase_prices=dict(prices)) for name in names}
    for week in weeks:
        for name, manager in managers.items():
            decider, settings = manager_spec(name)
            with using(settings):
                moves, chip, free_hit_squad, players, forecast = decider(forecaster, week, weeks[-1], manager)
            apply_week(manager, moves, chip, free_hit_squad, players, forecast, forecaster, week)
    return managers


def main():
    parser = argparse.ArgumentParser(description="Backtest the five-week plan and chip strategy on past seasons.")
    parser.add_argument("--past-folder", default=".data/past")
    parser.add_argument("--season", help="Only this season's folder, e.g. 2023-24")
    parser.add_argument("--managers", default=",".join(DEFAULT_MANAGERS), help=f"Comma-separated, from: {', '.join(MANAGERS)}, or strategy+own/tr/crowd plus a weight")
    parser.add_argument("--double-weight", type=float, default=strategy.DOUBLE_WEIGHT, help="strategy.DOUBLE_WEIGHT for this run")
    args = parser.parse_args()
    names = args.managers.split(",")
    unknown = [name for name in names if manager_spec(name) is None]
    if unknown:
        parser.error(f"Unknown managers: {', '.join(unknown)}")
    # Faster settings than the live app: the backtest solves hundreds of plans.
    transfer_solver.SOLVER_SECONDS, transfer_solver.SOLVER_GAP = 60, 0.005
    strategy.SENSITIVITY_RUNS = 0  # the noisy re-solves only explain moves on the website
    strategy.DOUBLE_WEIGHT = args.double_weight
    strategy.DOUBLE_NOTICE_WEEKS = DOUBLE_NOTICE_WEEKS  # past fixture files show every double from the start

    results = {}
    for folder in sorted(Path(args.past_folder).iterdir()):
        if not folder.is_dir() or (args.season and folder.name != args.season):
            continue
        forecaster = SeasonForecaster(load_season(folder))
        for start, stop in HALVES:
            managers = replay_half(forecaster, start, stop, names)
            results[f"{folder.name} {start}-{stop}"] = managers
            line = "  ".join(f"{name} {m.points} (hits {m.hits}, chips {m.chip_weeks})" for name, m in managers.items())
            print(f"{folder.name} GW{start}-{stop}: {line}", flush=True)

    print("\nReal points per half, after hits")
    print(f'{"half":14}' + "".join(f"{name:>14}" for name in names))
    for half, managers in results.items():
        print(f"{half:14}" + "".join(f"{managers[name].points:14d}" for name in names))
    averages = [statistics.mean(managers[name].points for managers in results.values()) for name in names]
    print(f'{"average":14}' + "".join(f"{value:14.1f}" for value in averages))


if __name__ == "__main__":
    main()
