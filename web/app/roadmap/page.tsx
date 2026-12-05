// Season roadmap: chip weeks and squad targets from the coming gameweek to
// GW38 (jobs/squadsense/roadmap.py). Inside the five-week plan the chips
// are the plan's own, so this page never disagrees with the Chips page or
// the Planner; after it, the roadmap pencils them in. Nothing here is
// interactive, so it renders on the server.

import { PageHero } from "@/components/PageHero";
import { HalfCard, WindowCard } from "@/components/roadmap/RoadmapCards";
import { RoadmapStrip } from "@/components/roadmap/RoadmapStrip";
import { getSnapshot } from "@/lib/snapshot";

export const dynamic = "force-dynamic";

export default async function RoadmapPage() {
  const { snapshot } = await getSnapshot();
  const roadmap = snapshot.roadmap;
  if (!roadmap) {
    return (
      <div className="bc-page">
        <PageHero eyebrow="TO GW38" title="SEASON ROADMAP" subtitle="The roadmap appears after the next sync." figures={[]} />
      </div>
    );
  }
  const nextPick = roadmap.halves.flatMap((half) => half.picks).sort((a, b) => a.week - b.week)[0];
  return (
    <div className="bc-page">
      <PageHero
        eyebrow={`GW${roadmap.weeks[0]?.gameweek ?? ""} TO GW38`}
        title="SEASON ROADMAP"
        subtitle="Chip weeks and squad targets to GW38. Later weeks are valued on the squad you're likely to have by then, one transfer a week toward each target."
        figures={[
          ...roadmap.halves.map((half) => ({ label: `Chips left GW${half.start}-${half.stop}`, value: half.chipsLeft })),
          { label: nextPick ? `Next chip: ${nextPick.label}` : "Next chip", value: nextPick ? `GW${nextPick.week}` : "None", accent: true },
        ]}
      />
      <RoadmapStrip weeks={roadmap.weeks} />
      <div className="bc-row bc-row-2">
        {roadmap.halves.map((half) => (
          <HalfCard key={half.stop} half={half} />
        ))}
      </div>
      <section className="roadmap-windows" aria-label="Squad targets by window">
        {roadmap.windows.map((window) => (
          <WindowCard key={window.weeks[0]} window={window} />
        ))}
      </section>
      <p className="bc-note">
        How the roadmap works: the weeks left are split into blocks of five that stop at the end of each chip half. Each block gets the best
        squad within your budget, and your squad is assumed to move toward it with one transfer a week. Chips after the five-week plan are
        valued on that squad, and a Bench Boost right after a Wildcard is valued on the Wildcard&apos;s squad. Weeks more than five ahead
        lean on fixtures, and doubles only show once FPL schedules them. <a href="/chips">Chip Planner</a>
      </p>
    </div>
  );
}
