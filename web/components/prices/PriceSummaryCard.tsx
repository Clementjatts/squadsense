"use client";

// The top-right card of Price Watch: four tiles for your squad's risers
// and fallers, your watchlist and the last sync, each with one line of
// context, plus the way into the Planner.

import Link from "next/link";
import { nextSyncAfter, ukTime } from "@/lib/priceClock";
import { progressText } from "@/lib/prices";
import type { PriceWatchRow } from "@/lib/types";
import { useNow } from "./useNow";

interface PriceSummaryCardProps {
  atRisk: PriceWatchRow[]; // your players FPL expects to fall tonight, most urgent first
  rising: PriceWatchRow[]; // your players FPL expects to rise tonight
  tonight: { rising: number; falling: number }; // across every listed player
  watched: number;
  watchedSplit: { rising: number; falling: number };
  syncedAt: string; // ISO time of the snapshot
}

export function PriceSummaryCard({ atRisk, rising, tonight, watched, watchedSplit, syncedAt }: PriceSummaryCardProps) {
  const now = useNow(30_000);
  const synced = new Date(syncedAt);
  // The next run after now, or after the snapshot if the clock hasn't started yet.
  const nextSync = nextSyncAfter(now && now > synced ? now : synced);
  return (
    <section className="ds-card ds-finances">
      <div className="ds-card-head">
        <h2 className="ds-title">Your prices</h2>
        <span className="ds-head-note">FPL&apos;s predictor, tonight</span>
      </div>
      <div className="ds-tiles pw-tiles">
        <Tile label="Your players at risk" value={atRisk.length} tone={atRisk.length > 0 ? "warn" : undefined}
          first={leader(atRisk)} rest={`Falling tonight in all: ${tonight.falling}`} />
        <Tile label="Your players rising" value={rising.length} tone={rising.length > 0 ? "accent" : undefined}
          first={leader(rising)} rest={`Rising tonight in all: ${tonight.rising}`} />
        <Tile label="Watchlist" value={watched} first={`${watchedSplit.rising} rising, ${watchedSplit.falling} falling`} />
        <Tile label="Last sync" value={ukTime(synced)} first={`Next sync ${ukTime(nextSync)}`} />
      </div>
      <div className="ds-finances-foot">
        <span className="ds-head-note">Plan a sale before a fall, or a buy before a rise</span>
        <Link href="/planner" className="ds-button">Open Planner</Link>
      </div>
    </section>
  );
}

// "Raya first, -104", or "None tonight".
function leader(rows: PriceWatchRow[]): string {
  return rows.length > 0 ? `${rows[0].name} first, ${progressText(rows[0].progress)}` : "None tonight";
}

interface TileProps {
  label: string;
  value: number | string;
  tone?: "warn" | "accent";
  first: string;
  rest?: string;
}

// One fixed-size tile: label, big figure, then up to two short lines.
function Tile({ label, value, tone, first, rest }: TileProps) {
  return (
    <div className="ds-tile">
      <span className="ds-label pw-tile-label">{label}</span>
      <span className={`ds-tile-value${tone === "warn" ? " ds-warn" : tone === "accent" ? " pw-accent" : ""}`}>{value}</span>
      <span className="pw-tile-note">
        <span>{first}</span>
        {rest && <span>{rest}</span>}
      </span>
    </div>
  );
}
