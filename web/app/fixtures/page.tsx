// Fixtures page: the coming gameweek's matches with both sides' likely
// elevens, then the Fixture Ticker for the weeks after. The server loads
// the snapshot and pairs the matches; the match grid, the pitch and the
// ticker's pills live in client components.

import { MatchCentre } from "@/components/fixtures/MatchCentre";
import { FixtureTickerTable } from "@/components/FixtureTickerTable";
import { nextMatches } from "@/lib/matchLineups";
import { getSnapshot } from "@/lib/snapshot";

export const dynamic = "force-dynamic";

export default async function FixturesPage() {
  const { snapshot } = await getSnapshot();
  const { weeks } = snapshot.fixtureTicker;
  // Clubs you own players from, pinned at the top of the ticker.
  const myTeamIds = [...new Set(snapshot.squad.map((id) => snapshot.players[String(id)].teamId))];
  const matches = nextMatches(snapshot.fixtureTicker, snapshot.predictedLineups ?? []);
  return (
    <div className="ds-page">
      {matches.length ? (
        <MatchCentre matches={matches} gameweek={weeks[0]} />
      ) : (
        <section className="ds-card" id="lineups">
          <div className="ds-card-head"><h2 className="ds-title">Likely lineups · GW{weeks[0]}</h2></div>
          <p className="lv-message">Likely lineups appear after the next sync.</p>
        </section>
      )}
      <FixtureTickerTable ticker={snapshot.fixtureTicker} myTeamIds={myTeamIds} />
    </div>
  );
}
