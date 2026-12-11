// Projection card: this gameweek's projected points, big, with a line of
// the next five gameweeks on the plan the Planner shows (moves and chips
// included), so the numbers match the Planner's week cards.

import { formatXp } from "@/lib/format";
import { formation } from "@/lib/dashboard";
import type { WeekPlan } from "@/lib/planning";
import type { Snapshot } from "@/lib/types";
import { ProjectionChart } from "./ProjectionChart";

export function ProjectionCard({ snapshot, plan }: { snapshot: Snapshot; plan: WeekPlan[] }) {
  const lineup = plan[0];
  const weeks = plan.map((week) => ({ week: week.week, xp: week.expectedPoints }));
  const total = weeks.reduce((sum, item) => sum + item.xp, 0);
  const best = weeks.reduce((top, item) => (item.xp > top.xp ? item : top), weeks[0]);
  const hits = plan.reduce((sum, week) => sum + week.hitPoints, 0);

  return (
    <section className="ds-card ds-projection">
      <div className="ds-card-head">
        <h2 className="ds-title">
          GW{snapshot.gameweek} projection
          <span className="ds-title-meta">Your plan, {formation(lineup.starters, snapshot.players)}</span>
        </h2>
        <span className="ds-head-note">Next {weeks.length} gameweeks</span>
      </div>
      <div className="ds-projection-body">
        <div className="ds-projection-figure">
          <span className="ds-giant">
            {formatXp(lineup.expectedPoints)}
            <small>xP</small>
          </span>
          <span className="ds-label">Projected points</span>
          <dl className="ds-facts">
            <div>
              <dt>{weeks.length}-week total</dt>
              <dd>{formatXp(total)}</dd>
            </div>
            <div>
              <dt>Best week</dt>
              <dd>GW{best.week}</dd>
            </div>
            <div>
              <dt>Hits planned</dt>
              <dd className={hits > 0 ? "ds-warn" : undefined}>{hits > 0 ? `-${hits}` : "None"}</dd>
            </div>
          </dl>
        </div>
        <ProjectionChart weeks={weeks} />
      </div>
    </section>
  );
}
