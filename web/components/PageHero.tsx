// The card at the top of each page, in the Dashboard's style. Its header
// strip names the page with a short line beside it, the body explains the
// page in a sentence or two, and the right side holds only figures that
// belong to this page, each in a fixed tile. The deadline is already in
// the site header and the squad's money is on the Dashboard, so neither
// repeats here.

import type { ReactNode } from "react";

export interface HeroFigure {
  label: string;
  value: ReactNode;
  accent?: boolean;
  note?: string; // one short line under the value
}

interface PageHeroProps {
  eyebrow: string; // the short line beside the title, such as "GW13 to GW17"
  title: string;
  subtitle: string;
  figures?: HeroFigure[];
}

export function PageHero({ eyebrow, title, subtitle, figures = [] }: PageHeroProps) {
  return (
    <section className="ds-card page-top">
      <div className="ds-card-head">
        <h1 className="ds-title">
          {title} <span className="ds-title-meta">{eyebrow}</span>
        </h1>
      </div>
      <div className={figures.length > 0 ? "page-top-body" : "page-top-body page-top-text-only"}>
        <p className="page-top-text">{subtitle}</p>
        {figures.length > 0 && (
          <div className="page-top-tiles" style={{ gridTemplateColumns: `repeat(${figures.length}, minmax(0, 1fr))` }}>
            {figures.map((figure) => (
              <div key={figure.label} className="ds-tile">
                <span className="ds-label">{figure.label}</span>
                <span className={figure.accent ? "ds-tile-value bc-accent" : "ds-tile-value"}>{figure.value}</span>
                <span className="ds-tile-note">{figure.note ?? ""}</span>
              </div>
            ))}
          </div>
        )}
      </div>
    </section>
  );
}
