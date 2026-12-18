"""Your own team's picks for each gameweek, read from FPL once and cached.

Picks for a passed deadline never change until FPL makes the automatic
subs after the matches, so the deadline copy is saved once, and fetched
again once the week is checked (final_picks). The review and the Live
page read them.
"""

import logging

from .fpl_client import FplApiError

log = logging.getLogger("squadsense.team_picks")


def cached_picks(client, storage, entry_id, gameweek):
    """One team's picks for a past deadline, from the cache when we have them.

    Returns None, with a logged warning, for a team with no picks that
    week (for example one created after it).
    """
    name = f"picks/{entry_id}/{gameweek}"
    picks = storage.load_raw(name)
    if picks is not None:
        return picks
    try:
        picks = client.entry_picks(entry_id, gameweek)
    except FplApiError as error:
        log.warning("No GW%d picks for team %d: %s", gameweek, entry_id, error)
        return None
    storage.save_raw(name, picks)
    return picks


def final_picks(client, storage, entry_id, gameweek):
    """One team's picks for a finished, checked week, with FPL's automatic subs.

    The copy cached at the deadline has no automatic subs yet, since FPL
    makes them after the matches. So the first call after the week is
    checked fetches the picks again and saves them marked "final"; later
    calls read that copy. If FPL fails, the deadline copy is used, with a
    logged warning, and the next sync tries again.
    """
    name = f"picks/{entry_id}/{gameweek}"
    saved = storage.load_raw(name)
    if saved is not None and saved.get("final"):
        return saved
    try:
        picks = client.entry_picks(entry_id, gameweek)
    except FplApiError as error:
        log.warning("Couldn't refetch final GW%d picks for team %d, using the deadline copy: %s", gameweek, entry_id, error)
        return saved
    picks["final"] = True
    storage.save_raw(name, picks)
    return picks
