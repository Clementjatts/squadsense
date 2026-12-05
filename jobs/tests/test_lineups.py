"""Tests for the predicted starting elevens (lineups.py)."""

from squadsense import lineups
from squadsense.model import PlayerRates


def rates(start, sub=0.0):
    """PlayerRates with only the playing chances that matter here."""
    return PlayerRates(0, 0, 0, 0, 0, start, sub, 0, fit_chance_60=start, fit_chance_under_60=sub)


def player(player_id, position, team=1, **fields):
    """A bootstrap element with the fields the lineup reads."""
    return {"id": player_id, "web_name": f"P{player_id}", "element_type": position, "team": team,
            "status": "a", "news": "", "chance_of_playing_next_round": None, **fields}


def club_squad():
    """Two keepers, six defenders, six midfielders and three forwards with falling start chances."""
    players, chances = [], {}
    shape = [(1, 2), (2, 6), (3, 6), (4, 3)]
    player_id = 1
    for position, count in shape:
        for rank in range(count):
            players.append(player(player_id, position))
            chances[player_id] = rates(0.95 - rank * 0.15)
            player_id += 1
    return players, chances


def test_eleven_has_one_keeper_and_ten_outfielders():
    """The predicted eleven is the likelier keeper plus ten outfield players."""
    players, chances = club_squad()
    eleven = lineups.predicted_eleven(players, chances)
    positions = [item["element_type"] for item in eleven]
    assert len(eleven) == 11 and positions.count(1) == 1
    assert eleven[0]["id"] == 1


def test_eleven_keeps_a_legal_shape():
    """Even when the forwards are the least likely, one still starts."""
    players, chances = club_squad()
    for player_id in (15, 16, 17):
        chances[player_id] = rates(0.05)
    eleven = lineups.predicted_eleven(players, chances)
    assert sum(1 for item in eleven if item["element_type"] == 4) == 1


def test_eleven_never_has_more_than_five_defenders():
    """Six likely defenders: only five start."""
    players, chances = club_squad()
    for player_id in range(3, 9):
        chances[player_id] = rates(0.99)
    eleven = lineups.predicted_eleven(players, chances)
    assert sum(1 for item in eleven if item["element_type"] == 2) == 5


def test_players_who_left_the_club_are_left_out():
    """Status "u" (unavailable, usually gone) never makes the eleven or the bench."""
    players, chances = club_squad()
    players[0]["status"] = "u"
    club = lineups.club_lineup(1, players, chances, squad_ids=set())
    ids = [item["id"] for item in club["starters"] + club["bench"]]
    assert 1 not in ids


def test_club_lineup_marks_your_players_and_doubts():
    """Your players are marked mine; a flagged regular is listed as a doubt with FPL's news."""
    players, chances = club_squad()
    players[2].update(status="d", news="Knock - 50% chance of playing", chance_of_playing_next_round=50)
    chances[3] = rates(0.45)
    chances[3].fit_chance_60 = 0.95
    club = lineups.club_lineup(1, players, chances, squad_ids={1})
    assert club["starters"][0]["mine"] is True
    assert club["doubts"] == [{"id": 3, "name": "P3", "position": "DEF", "start": 0.45, "fitStart": 0.95,
                               "news": "Knock - 50% chance of playing", "mine": False}]


def test_club_lineup_names_the_formation():
    """The formation counts defenders, midfielders and forwards in the eleven."""
    players, chances = club_squad()
    club = lineups.club_lineup(1, players, chances, squad_ids=set())
    defenders, midfielders, forwards = (int(part) for part in club["formation"].split("-"))
    assert defenders + midfielders + forwards == 10


def test_settled_lineup_scores_higher_than_a_rotating_one():
    """Settledness is the average start chance of the eleven, so a club of sure starters scores higher."""
    players, chances = club_squad()
    sure = lineups.club_lineup(1, players, {pid: rates(0.95) for pid in chances}, squad_ids=set())
    unsure = lineups.club_lineup(1, players, {pid: rates(0.6) for pid in chances}, squad_ids=set())
    assert sure["settled"] > unsure["settled"]


def test_build_lineups_names_each_club():
    """Each club's lineup carries FPL's club name and three-letter code for the page."""
    players, chances = club_squad()
    bootstrap = {"teams": [{"id": 1, "name": "Arsenal", "short_name": "ARS"}], "elements": players}
    club = lineups.build_lineups(bootstrap, chances, squad_ids=[])[0]
    assert (club["teamId"], club["name"], club["shortName"]) == (1, "Arsenal", "ARS")
