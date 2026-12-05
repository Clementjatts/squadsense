// Fixtures page: the coming gameweek's matches with both sides' likely
// elevens, then the Fixture Ticker for the weeks after. The server loads
// the snapshot and pairs the matches; the match cards and the ticker's
// toggles live in client components.

import { MatchCentre } from "@/components/fixtures/MatchCentre";
import { FixtureTickerTable } from "@/components/FixtureTickerTable";
import { PageHero } from "@/components/PageHero";
import { nextMatches } from "@/lib/matchLineups";
import { getSnapshot } from "@/lib/snapshot";

export const dynamic = "force-dynamic";

export default async function FixturesPage() {
  const { snapshot } = await getSnapshot();
  const { weeks } = snapshot.fixtureTicker;
  // Clubs you own players from, for the "Highlight my teams" button.
  const myTeamIds = [...new Set(snapshot.squad.map((id) => snapshot.players[String(id)].teamId))];
  const matches = nextMatches(snapshot.fixtureTicker, snapshot.predictedLineups ?? []);
  return (
    <div className="bc-page">
      <PageHero
        eyebrow={`GW${weeks[0]} TO GW${weeks[weeks.length - 1]}`}
        title="FIXTURES"
        subtitle="This gameweek's likely lineups, then every club's next run of games, easiest first."
      />
      <SectionHead id="lineups" title={`GW${weeks[0]} LIKELY LINEUPS`} />
      {matches.length ? (
        <MatchCentre matches={matches} gameweek={weeks[0]} />
      ) : (
        <p className="bc-note">Likely lineups appear after the next sync.</p>
      )}
      <SectionHead id="ticker" title="FIXTURE TICKER" />
      <FixtureTickerTable ticker={snapshot.fixtureTicker} myTeamIds={myTeamIds} />
    </div>
  );
}

// A section heading in the site's style: lime slash, then a big italic title.
function SectionHead({ id, title }: { id: string; title: string }) {
  return (
    <div className="bc-section-head" id={id}>
      <span className="bc-section-slash" aria-hidden="true" />
      <h2 className="bc-section-title">{title}</h2>
    </div>
  );
}
