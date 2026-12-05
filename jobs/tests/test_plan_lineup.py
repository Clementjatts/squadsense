"""Every page follows the Planner: the coming week's eleven and captain come from the plan.

The Dashboard once showed your own squad's captain (Silva, 6.27 xP) while
the Planner played a Free Hit squad with Hill as captain, and the review
judged you against the Dashboard's pick. These check that the snapshot,
the saved forecast and the review all use the plan's eleven and captain.
"""

from squadsense import review
from squadsense.planner import best_lineup
from squadsense.snapshot import align_plan_captains, planned_lineup

GK, DEF, MID, FWD = 1, 2, 3, 4
SHAPE = [GK, GK, DEF, DEF, DEF, DEF, DEF, MID, MID, MID, MID, MID, FWD, FWD, FWD]


def make_squad(first_id, xp_by_offset=None):
    """Fifteen made-up players in FPL's squad shape, ids from first_id, with xP for GW15."""
    players, xp = {}, {}
    for offset, position in enumerate(SHAPE):
        player_id = first_id + offset
        players[player_id] = {"id": player_id, "element_type": position}
        xp[player_id] = {15: (xp_by_offset or {}).get(offset, 2.0 + offset / 10)}
    return players, xp


def plan_week(squad, free_hit=None, captain=None):
    return {"gameweek": 15, "squad": squad, "freeHitSquad": free_hit, "captain": captain, "moves": [], "chip": "freehit" if free_hit else None}


def test_a_free_hit_week_plays_the_free_hit_squad():
    own, own_xp = make_squad(1)
    free_hit, free_hit_xp = make_squad(101, {9: 9.0})
    players, xp = {**own, **free_hit}, {**own_xp, **free_hit_xp}
    plan = {"weeks": [plan_week(list(own), free_hit=list(free_hit))]}

    lineup = planned_lineup(plan, list(own), players, xp, 15)

    assert set(lineup["starters"]) <= set(free_hit)
    assert lineup["captain"] == 110  # the Free Hit squad's best player, not one of yours


def test_without_a_plan_the_lineup_is_your_own_squads():
    own, xp = make_squad(1)
    assert planned_lineup(None, list(own), own, xp, 15) == best_lineup(list(own), own, xp, 15)


def test_plan_captains_match_the_planners_rule():
    own, xp = make_squad(1, {8: 7.5})
    plan = {"weeks": [plan_week(list(own), captain=1)]}  # the solver named someone else on a tie

    align_plan_captains(plan, own, xp)

    assert plan["weeks"][0]["captain"] == 9


def test_the_review_judges_against_the_plans_captain():
    forecast = {"captain": 566, "plan": {"captain": 60, "moves": [], "chip": "freehit", "hits": 0}}
    assert review.plan_captain(forecast) == 60
    assert review.plan_captain({"captain": 566, "plan": None}) == 566
    assert review.plan_captain(None) is None
