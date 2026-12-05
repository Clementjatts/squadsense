"""The season roadmap (roadmap.py): windows, target squads, the projected squad and chip weeks per half."""

from types import SimpleNamespace

import pytest

from squadsense import roadmap, strategy
from squadsense.chips import ChipValue

GK, DEF = 1, 2
HORIZON = list(range(15, 21))


def player(player_id, position, club, price=50):
    return {"id": player_id, "element_type": position, "team": club, "now_cost": price}


def tiny_context(players, squad_ids, xp_by_player, budget):
    """A made-up context: each player scores the same xP in every week of HORIZON."""
    return SimpleNamespace(
        squad_ids=squad_ids,
        players_by_id={p["id"]: p for p in players},
        expected_points={p["id"]: {week: xp_by_player.get(p["id"], 0.0) for week in HORIZON} for p in players},
        budget=budget,
        horizon=HORIZON,
    )


def test_windows_are_five_weeks_and_never_cross_the_half():
    assert roadmap.windows(15, 38, [19, 38]) == [
        list(range(15, 20)), list(range(20, 25)), list(range(25, 30)), list(range(30, 35)), list(range(35, 39)),
    ]


def test_windows_in_the_second_half_start_from_the_coming_week():
    assert roadmap.windows(22, 38, [19, 38]) == [list(range(22, 27)), list(range(27, 32)), list(range(32, 37)), [37, 38]]


def test_projection_makes_one_change_a_week_biggest_gain_first():
    players = [player(1, GK, 1), player(2, DEF, 1), player(3, DEF, 2), player(4, DEF, 3), player(5, DEF, 3)]
    context = tiny_context(players, [1, 2, 3], {2: 2.0, 3: 1.0, 4: 6.0, 5: 5.0}, budget=150)
    prices = {p["id"]: p["now_cost"] for p in players}
    targets = {week: [1, 4, 5] for week in (16, 17, 18)}
    projected = roadmap.project_squads(context, prices, 15, targets)
    assert sorted(projected[15]) == [1, 2, 3]
    assert sorted(projected[16]) == [1, 2, 4]  # 3 out for 4 gains the most
    assert sorted(projected[17]) == [1, 4, 5]
    assert sorted(projected[18]) == [1, 4, 5]  # already at the target


def test_projection_stops_when_the_only_swap_breaks_the_club_limit():
    players = [player(1, GK, 1), player(2, DEF, 1), player(3, DEF, 1), player(6, DEF, 2), player(7, DEF, 1)]
    context = tiny_context(players, [1, 2, 3, 6], {6: 1.0, 7: 9.0}, budget=200)
    prices = {p["id"]: p["now_cost"] for p in players}
    projected = roadmap.project_squads(context, prices, 15, {16: [1, 2, 3, 7]})
    assert sorted(projected[16]) == [1, 2, 3, 6]


def test_projection_skips_a_swap_you_cannot_afford():
    players = [player(1, GK, 1), player(2, DEF, 1), player(8, DEF, 2, price=90), player(9, DEF, 3, price=55)]
    context = tiny_context(players, [1, 2], {2: 1.0, 8: 9.0, 9: 4.0}, budget=105)
    prices = {p["id"]: p["now_cost"] for p in players}
    projected = roadmap.project_squads(context, prices, 15, {16: [1, 8, 9]})
    assert sorted(projected[16]) == [1, 9]  # 8 costs 9.0 against 5.5 to spend; 9 fits


def gains(by_week):
    """{week: ChipValue} from {week: gain}."""
    return {week: ChipValue(gain, "test") for week, gain in by_week.items()}


def test_half_weeks_without_pairing_take_each_chips_best_week():
    values = {"bboost": gains({20: 8.0, 25: 6.0}), "wildcard": gains({22: 10.0, 30: 10.5})}
    picks = roadmap.pick_half_weeks(values, paired_bboost={})
    assert {chip: pick["week"] for chip, pick in picks.items()} == {"bboost": 20, "wildcard": 30}


def test_wildcard_then_bench_boost_wins_when_the_wildcard_bench_is_stronger():
    values = {"bboost": gains({20: 8.0, 25: 6.0}), "wildcard": gains({22: 10.0, 30: 10.5})}
    picks = roadmap.pick_half_weeks(values, paired_bboost={22: {25: 15.0}})
    assert {chip: pick["week"] for chip, pick in picks.items()} == {"bboost": 25, "wildcard": 22}
    assert picks["bboost"]["gain"] == 15.0
    assert picks["bboost"]["pairedWith"] == 22


def test_two_chips_never_share_a_week():
    values = {"bboost": gains({20: 8.0, 21: 1.0}), "3xc": gains({20: 9.0, 21: 5.0})}
    picks = roadmap.pick_half_weeks(values, paired_bboost={})
    assert picks["bboost"]["week"] == 20 and picks["3xc"]["week"] == 21  # 8 + 5 beats 9 + 1


def test_chips_used_in_the_first_half_are_open_again_from_gw20():
    used = [{"name": "bboost", "event": 8}, {"name": "3xc", "event": 21}]
    assert roadmap.open_chips(used, 1, 19) == ["3xc", "freehit", "wildcard"]
    assert roadmap.open_chips(used, 20, 38) == ["bboost", "freehit", "wildcard"]


def test_roadmap_keep_values_are_play_share_of_the_roadmap_pick_plus_the_margin():
    picks = {19: {"bboost": {"week": 18, "gain": 20.0, "reason": "test", "pairedWith": None}}}
    season = roadmap.Roadmap(windows=[], targets={}, projected={}, values={}, picks=picks, paired={})
    keep = strategy.roadmap_keep_values(season, 19, ["bboost", "wildcard"])
    assert keep["bboost"] == pytest.approx(18.0)  # 0.9 of 20
    assert keep["wildcard"] == strategy.CHIP_MARGINS["wildcard"]  # no later week, so only its margin


def saved_decision(week, gain):
    """A strategy "save" decision for today's squad, as strategy.decide() makes it."""
    return {"action": "save", "week": week, "gain": gain, "closeCall": False, "playNow": False,
            "keepValue": 4.0, "laterWeek": week, "laterGain": gain}


def two_week_roadmap(bboost_gains):
    """A roadmap for the half ending GW19 with Bench Boost valued in GW18 and GW19 on the projected squad."""
    values = {19: {"bboost": {week: ChipValue(gain, f"Bench Boost in GW{week}") for week, gain in bboost_gains.items()}}}
    return roadmap.Roadmap(windows=[], targets={}, projected={}, values=values, picks={}, paired={19: {}})


def test_a_saved_chip_takes_the_roadmaps_week_so_the_pages_agree():
    values = {"bboost": {week: ChipValue(gain, "today's squad") for week, gain in {13: 2.0, 18: 6.0, 19: 3.0}.items()}}
    decisions = {"bboost": saved_decision(18, 6.0)}
    page_values, aligned = strategy.align_saves_with_roadmap(values, decisions, two_week_roadmap({18: 4.0, 19: 7.0}), 19, 17)
    assert aligned["bboost"]["week"] == 19
    assert aligned["bboost"]["gain"] == 7.0
    assert aligned["bboost"]["laterWeek"] == 19
    assert page_values["bboost"][13].gain == 2.0  # inside the plan: today's squad
    assert page_values["bboost"][19].reason == "Bench Boost in GW19"  # after it: the roadmap's


def test_a_save_within_two_points_of_a_week_in_the_plan_is_a_close_call():
    values = {"bboost": {week: ChipValue(gain, "today's squad") for week, gain in {13: 6.0, 18: 6.0}.items()}}
    decisions = {"bboost": saved_decision(18, 6.0)}
    _, aligned = strategy.align_saves_with_roadmap(values, decisions, two_week_roadmap({18: 4.0, 19: 7.0}), 19, 17)
    assert aligned["bboost"]["closeCall"] is True


def test_a_played_chip_keeps_the_plans_week():
    values = {"bboost": {13: ChipValue(5.0, "today's squad")}}
    decisions = {"bboost": {**saved_decision(13, 5.0), "action": "play"}}
    _, aligned = strategy.align_saves_with_roadmap(values, decisions, two_week_roadmap({19: 9.0}), 19, 17)
    assert aligned["bboost"]["week"] == 13
