// Pages that hand the snapshot to a component running in the browser send
// all of it to the phone. forOnePage drops the parts such a page never
// shows (Price Watch rows, the ticker's scores, the top managers), which
// were most of the 600 KB the Planner page sent.

import type { Snapshot } from "./types";

/**
 * The snapshot without the parts that only the Prices, Fixtures, Top managers,
 * Review and Dashboard pages show. The ticker keeps each club's matches
 * (about 10 KB), which the pitch cards name, but not its window scores.
 */
export function forOnePage(snapshot: Snapshot): Snapshot {
  return {
    ...snapshot,
    priceWatch: { ...snapshot.priceWatch, players: [] },
    fixtureTicker: { ...snapshot.fixtureTicker, teams: snapshot.fixtureTicker.teams.map((team) => ({ ...team, scores: { attack: {}, defence: {} } })) },
    topManagers: null,
    review: null,
    changes: [],
  };
}
