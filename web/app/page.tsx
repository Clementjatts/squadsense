// Dashboard: this week's projection and money, the pitch beside the three
// decisions for the deadline, then the squad table with what to keep an
// eye on and what changed since earlier syncs. Each fact appears in one
// place only. The projection, pitch and decisions follow the plan as the
// Transfer Planner shows it (lib/plannedWeek.ts).

import { KeepAnEye } from "@/components/dashboard/KeepAnEye";
import { LineupBoard } from "@/components/dashboard/LineupBoard";
import { ProjectionCard } from "@/components/dashboard/ProjectionCard";
import { SquadCard } from "@/components/dashboard/SquadCard";
import { SquadTable } from "@/components/dashboard/SquadTable";
import { ThisWeekCard } from "@/components/dashboard/ThisWeekCard";
import { WhatChanged } from "@/components/dashboard/WhatChanged";
import { pitchNote, type CardNote } from "@/lib/dashboard";
import { madeMovesForPage } from "@/lib/madeMoves";
import { plannedWeeks } from "@/lib/plannedWeek";
import { loadSavedDraft } from "@/lib/savedDraft";
import { getSnapshot } from "@/lib/snapshot";

export const dynamic = "force-dynamic"; // always read the latest snapshot

export default async function DashboardPage() {
  const { snapshot, isDemo } = await getSnapshot();
  const saved = await loadSavedDraft();
  const planned = plannedWeeks(snapshot, saved.draft);
  const week = planned.weeks[0];
  // Each pitch card's last line, worked out here so the browser only gets the text.
  const notes: Record<string, CardNote> = Object.fromEntries(
    [...week.starters, ...week.bench].map((id) => [String(id), pitchNote(snapshot, id, week.week, week.captain)]),
  );

  return (
    <div className="ds-page">
      {isDemo && <div className="demo-banner">Demo mode. These are made-up numbers. Run the sync job to see real FPL data.</div>}
      {saved.error && <div className="demo-banner">{saved.error}</div>}

      <div className="ds-grid">
        <ProjectionCard snapshot={snapshot} plan={planned.weeks} />
        <SquadCard snapshot={snapshot} week={week} />
      </div>

      <div className="ds-grid">
        <LineupBoard lineup={week} players={snapshot.players} week={snapshot.gameweek} notes={notes} />
        <ThisWeekCard snapshot={snapshot} planned={planned} marks={await madeMovesForPage(snapshot.gameweek)} />
      </div>

      {/* The squad table sets the row's height; the two lists beside it share that height and scroll inside. */}
      <div className="ds-grid ds-grid-analysis">
        <SquadTable snapshot={snapshot} />
        <div className="ds-side-stack">
          <KeepAnEye snapshot={snapshot} />
          <WhatChanged snapshot={snapshot} />
        </div>
      </div>
    </div>
  );
}
