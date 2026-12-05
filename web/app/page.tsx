// Dashboard: this week's projection and squad, the pitch, the
// decisions for the deadline, then a squad analysis section with what to
// keep an eye on and what changed since earlier syncs. Each fact appears
// in one place only. The projection, pitch and decisions follow the plan
// as the Transfer Planner shows it (lib/plannedWeek.ts).

import { KeepAnEye } from "@/components/dashboard/KeepAnEye";
import { LineupBoard } from "@/components/dashboard/LineupBoard";
import { ProjectionCard } from "@/components/dashboard/ProjectionCard";
import { SquadCard } from "@/components/dashboard/SquadCard";
import { SquadTable } from "@/components/dashboard/SquadTable";
import { ThisWeekCard } from "@/components/dashboard/ThisWeekCard";
import { WhatChanged } from "@/components/dashboard/WhatChanged";
import { madeMovesForPage } from "@/lib/madeMoves";
import { plannedWeeks } from "@/lib/plannedWeek";
import { loadSavedDraft } from "@/lib/savedDraft";
import { getSnapshot } from "@/lib/snapshot";

export const dynamic = "force-dynamic"; // always read the latest snapshot

export default async function DashboardPage() {
  const { snapshot, isDemo } = await getSnapshot();
  const saved = await loadSavedDraft();
  const planned = plannedWeeks(snapshot, saved.draft);

  return (
    <div className="bc-page">
      {isDemo && <div className="demo-banner">Demo mode. These are made-up numbers. Run the sync job to see real FPL data.</div>}
      {saved.error && <div className="demo-banner">{saved.error}</div>}

      <div className="bc-grid-hero">
        <ProjectionCard snapshot={snapshot} plan={planned.weeks} />
        <SquadCard snapshot={snapshot} />
      </div>

      <div className="bc-grid-main">
        <LineupBoard lineup={planned.weeks[0]} players={snapshot.players} week={snapshot.gameweek} />
        <ThisWeekCard snapshot={snapshot} planned={planned} marks={await madeMovesForPage(snapshot.gameweek)} />
      </div>

      <div className="bc-section-head">
        <span className="bc-section-slash" aria-hidden="true" />
        <div>
          <h2 className="bc-section-title">SQUAD ANALYSIS</h2>
          <p className="bc-note">The detail behind the pitch: value, form, fixtures and what to keep an eye on</p>
        </div>
      </div>

      {/* The squad table is long, so it gets its own row; the two lists below share a height. */}
      <SquadTable snapshot={snapshot} />
      <div className="bc-row bc-row-2">
        <KeepAnEye snapshot={snapshot} />
        <WhatChanged snapshot={snapshot} />
      </div>
    </div>
  );
}
