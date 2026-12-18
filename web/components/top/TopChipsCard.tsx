// The Chip Planner's view of the top managers: the share of the overall
// top 1k and top 5k that played each chip at the last deadline, both tiers
// side by side, every chip in a fixed row. Links to the Top managers page.

import { chipRows, percentText } from "@/lib/topManagers";
import type { TopManagers } from "@/lib/types";

export function TopChipsCard({ top }: { top: TopManagers }) {
  return (
    <section className="ds-card">
      <div className="ds-card-head">
        <h2 className="ds-title">Top managers&apos; chips<span className="ds-title-meta">GW{top.gameweek}</span></h2>
        <a className="ds-head-link" href="/top">Top managers</a>
      </div>
      <div className="tm-chip-tiers">
        {top.tiers.map((tier) => (
          <div key={tier.key} className="tm-list">
            <div className="tm-list-head">
              <h3 className="ds-label">{tier.label}</h3>
              <span className="tm-list-note">{tier.teams.toLocaleString("en-GB")} teams</span>
            </div>
            <ul className="tm-lines">
              {chipRows(tier).map((row) => (
                <li key={row.chip} className="tm-line tm-line-chip">
                  <span className="tm-name">{row.name}</span>
                  <span className="tm-bar-track" aria-hidden="true"><span className="tm-bar-fill" style={{ width: `${Math.min(100, row.share * 100)}%` }} /></span>
                  <b className="tm-num">{percentText(row.share)}</b>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
      <p className="tm-foot">Share of each tier that played the chip at the GW{top.gameweek} deadline.</p>
    </section>
  );
}
