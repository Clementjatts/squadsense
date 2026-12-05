"""Every player's final stats for a finished gameweek, saved once.

FPL's event/{gw}/live/ answer has each player's points, minutes, goals,
assists, clean sheets, bonus and expected goals and assists for the week,
doubles added together. The review needs more than points: minutes say
whether a starter missed his xP because he didn't play, and the bench
check needs to know who played. A finished week never changes, so each
one is fetched once and saved as week_stats/{gw}.
"""

import logging

from .fpl_client import FplApiError

log = logging.getLogger(__name__)


def week_stats_name(gameweek):
    return f"week_stats/{gameweek}"


def stats_from_live(live):
    """{player_id: stats} from FPL's event/{gw}/live/ answer, in the names the review uses."""
    return {element["id"]: player_stats(element["stats"]) for element in live["elements"]}


def player_stats(stats):
    """One player's week. FPL sends expected goals and assists as text, so they're turned into numbers."""
    return {
        "points": stats["total_points"],
        "minutes": stats["minutes"],
        "goals": stats["goals_scored"],
        "assists": stats["assists"],
        "cleanSheets": stats["clean_sheets"],
        "bonus": stats["bonus"],
        "xg": float(stats["expected_goals"]),
        "xa": float(stats["expected_assists"]),
    }


def load_week_stats(client, storage, gameweek):
    """{player_id: stats} for one finished week, fetched from FPL the first time and read back after that.

    None (with a warning) if the week isn't saved and FPL can't be reached.
    """
    name = week_stats_name(gameweek)
    saved = storage.load_raw(name)
    if saved is None:
        try:
            stats = stats_from_live(client.event_live(gameweek))
        except FplApiError as error:
            log.warning("Couldn't read FPL's final stats for GW%d: %s", gameweek, error)
            return None
        storage.save_raw(name, stats)
        return stats
    # Saved as JSON, so the player ids come back as text.
    return {int(player_id): stats for player_id, stats in saved.items()}


def points_from_stats(stats):
    """{player_id: points} from one week's stats."""
    return {player_id: row["points"] for player_id, row in stats.items()}
