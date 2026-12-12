"use client";

// Price Watch: the countdown and summary cards, filters, and the list of
// players closest to a price change. Most numbers are FPL's own predictor;
// "Our forecast" is the sync's own estimate (price_forecast.py), shown once
// a week of history exists. This file holds the filter and watchlist
// state; the cards and rows are drawn in components/prices/.

import { useState } from "react";
import { matchesFilter, tonightCounts, watchSplit, type PriceFilter } from "@/lib/prices";
import type { PriceWatch, PriceWatchRow } from "@/lib/types";
import { useWatchlist } from "@/lib/watchlist";
import { PriceClockCard } from "./prices/PriceClockCard";
import { PriceList } from "./prices/PriceList";
import { PriceSummaryCard } from "./prices/PriceSummaryCard";

const FILTERS: { key: PriceFilter; label: string }[] = [
  { key: "all", label: "All" },
  { key: "rising", label: "Rising" },
  { key: "soon", label: "Rising soon" },
  { key: "falling", label: "Falling" },
  { key: "mine", label: "My squad" },
  { key: "watchlist", label: "Watchlist" },
];

interface PriceWatchViewProps {
  watch: PriceWatch;
  captainId: number | null; // the plan's captain for the coming week, marked with a C
  syncedAt: string;
}

export function PriceWatchView({ watch, captainId, syncedAt }: PriceWatchViewProps) {
  const [filter, setFilter] = useState<PriceFilter>("all");
  const [watchlist, setWatchlist] = useWatchlist();
  const showForecast = !!watch.forecast?.ready;
  // "Rising soon" needs our forecast, so it only appears once the forecast does.
  const filters = FILTERS.filter(({ key }) => key !== "soon" || showForecast);

  const rowsById = new Map(watch.players.map((row) => [row.id, row]));
  const squadRows = (ids: number[]) => ids.map((id) => rowsById.get(id)).filter((row): row is PriceWatchRow => !!row);
  const filtered = watch.players.filter((row) => matchesFilter(row, filter, watchlist));

  function toggleWatch(id: number) {
    setWatchlist(watchlist.includes(id) ? watchlist.filter((watched) => watched !== id) : [...watchlist, id]);
  }

  return (
    <>
      <div className="ds-grid">
        <PriceClockCard
          listed={watch.players.length}
          locked={watch.players.filter((row) => row.lockedUntil).length}
          historyDays={showForecast ? watch.forecast?.historyDays ?? null : null}
        />
        <PriceSummaryCard
          atRisk={squadRows(watch.atRisk)}
          rising={squadRows(watch.rising)}
          tonight={tonightCounts(watch.players)}
          watched={watchlist.length}
          watchedSplit={watchSplit(watch.players, watchlist)}
          syncedAt={syncedAt}
        />
      </div>

      <div className="pw-filter-bar">
        <div className="pw-pills" role="group" aria-label="Show">
          {filters.map(({ key, label }) => (
            <button key={key} type="button" className="pw-pill" aria-pressed={filter === key} onClick={() => setFilter(key)}>
              {label}
            </button>
          ))}
        </div>
        <span className="pw-filter-note">
          {watch.calibrating ? <span className="ds-warn">FPL is calibrating its predictor, so numbers may jump</span> : "Sorted by progress to a change"}
        </span>
      </div>

      <PriceList
        key={filter}
        rows={filtered}
        filter={filter}
        title={FILTERS.find(({ key }) => key === filter)?.label ?? "All"}
        watchlist={watchlist}
        onToggleWatch={toggleWatch}
        captainId={captainId}
        forecast={watch.forecast ?? null}
      />
    </>
  );
}
