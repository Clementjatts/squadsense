// Predicted Lineups page. The sync's minutes predictor guesses every
// club's eleven for the coming gameweek; this page shows them. Filters
// and the cards live in the LineupsView client component.

import { LineupsView } from "@/components/LineupsView";
import { PageHero } from "@/components/PageHero";
import { getSnapshot } from "@/lib/snapshot";

export const dynamic = "force-dynamic";

export default async function LineupsPage() {
  const { snapshot } = await getSnapshot();
  const clubs = snapshot.predictedLineups ?? [];
  const ranked = [...clubs].sort((a, b) => b.settled - a.settled);
  return (
    <div className="bc-page">
      <PageHero
        eyebrow={`GW${snapshot.gameweek} PREDICTED ELEVENS`}
        title="LINEUPS"
        subtitle="Each club's likeliest eleven, from recent starts and FPL's injury news. The percentage is his chance of playing 60+ minutes."
        figures={ranked.length ? [
          { label: "Most settled", value: ranked[0].shortName, accent: true },
          { label: "Least settled", value: ranked[ranked.length - 1].shortName },
        ] : []}
      />
      {clubs.length ? (
        <LineupsView clubs={clubs} ticker={snapshot.fixtureTicker} />
      ) : (
        <section className="bc-card lu-empty">
          <p className="bc-note">Predicted lineups appear after the next sync. They need the minutes predictor, added in December 2026.</p>
        </section>
      )}
    </div>
  );
}
