// Squad finances: bank, squad value and free transfers, each with what the
// plan does to it this week, plus the way into the Planner.

import Link from "next/link";
import { formatFreeTransfers, formatPrice } from "@/lib/format";
import type { WeekPlan } from "@/lib/planning";
import type { Snapshot } from "@/lib/types";

const MOST_FREE_TRANSFERS = 5; // FPL banks free transfers up to five

// "Plan uses 2" or "Plan uses 3, -4 hit" for the coming week.
function transfersNote(week: WeekPlan): string {
  if (week.chip === "wildcard" || week.chip === "freehit") return "Unlimited with the chip";
  if (week.transfersMade === 0) return "Plan rolls them";
  return `Plan uses ${week.transfersMade}${week.hitPoints > 0 ? `, -${week.hitPoints} hit` : ""}`;
}

export function SquadCard({ snapshot, week }: { snapshot: Snapshot; week: WeekPlan }) {
  const free = snapshot.freeTransfers;
  return (
    <section className="ds-card ds-finances">
      <div className="ds-card-head">
        <h2 className="ds-title">Squad finances</h2>
      </div>
      <div className="ds-tiles">
        <div className="ds-tile">
          <span className="ds-label">Bank</span>
          <span className="ds-tile-value">{formatPrice(snapshot.bank)}</span>
          <span className="ds-tile-note">{formatPrice(week.bankAfter)} after moves</span>
        </div>
        <div className="ds-tile">
          <span className="ds-label">Squad value</span>
          <span className="ds-tile-value">{formatPrice(snapshot.squadValue)}</span>
          <span className="ds-tile-note">Bank included</span>
        </div>
        <div className="ds-tile">
          <span className="ds-label">Free transfers</span>
          <span className="ds-tile-value">
            {formatFreeTransfers(free)}
            {free !== null && (
              <span className="ds-pips" aria-hidden="true">
                {Array.from({ length: MOST_FREE_TRANSFERS }, (_, index) => <span key={index} className={index < free ? "ds-pip ds-pip-on" : "ds-pip"} />)}
              </span>
            )}
          </span>
          <span className="ds-tile-note">{transfersNote(week)}</span>
        </div>
      </div>
      <div className="ds-finances-foot">
        <span className="ds-head-note">
          {snapshot.squadSource === "model" ? "Model-picked squad until your picks go public" : "Bank and selling prices are estimated from public data"}
        </span>
        <Link href="/planner" className="ds-button">Open Planner</Link>
      </div>
    </section>
  );
}
