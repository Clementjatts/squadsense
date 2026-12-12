"use client";

// The Price Watch list: one fixed-height row per player with his price,
// ownership, net transfers, progress toward FPL's threshold on a bar
// centered on zero, FPL's projection and, once it has a week of history,
// our own forecast. Phones get the same facts as stacked cards. Your own
// players are lit and the plan's captain wears a C.

import { useState } from "react";
import { ClubKit } from "@/components/ClubKit";
import { PlayerLink } from "@/components/PlayerPanel";
import { formatCount, formatPrice } from "@/lib/format";
import { forecastText, progressFill, progressText, projectionTone, type PriceFilter } from "@/lib/prices";
import type { PriceForecastSummary, PriceWatchRow } from "@/lib/types";

const ROWS_PER_PAGE = 25;
// Players this far (or further) towards a change glow, to catch the eye before 00:00.
const IMMINENT_PROGRESS = 95;

interface PriceListProps {
  rows: PriceWatchRow[]; // already filtered
  filter: PriceFilter;
  title: string;
  watchlist: number[];
  onToggleWatch: (id: number) => void;
  captainId: number | null;
  forecast: PriceForecastSummary | null;
}

export function PriceList({ rows, filter, title, watchlist, onToggleWatch, captainId, forecast }: PriceListProps) {
  const [page, setPage] = useState(0); // 0 is the first page; the parent remounts this list when the filter changes
  const showForecast = !!forecast?.ready;
  const pageCount = Math.max(1, Math.ceil(rows.length / ROWS_PER_PAGE));
  const currentPage = Math.min(page, pageCount - 1);
  const first = currentPage * ROWS_PER_PAGE;
  const shown = rows.slice(first, first + ROWS_PER_PAGE);
  const rowProps = (row: PriceWatchRow): PriceRowProps => ({
    row,
    watched: watchlist.includes(row.id),
    onToggleWatch,
    isCaptain: row.id === captainId,
    showForecast,
  });

  return (
    <section className="ds-card">
      <div className="ds-card-head">
        <h2 className="ds-title">
          {title}
          <span className="ds-title-meta">{rows.length} {rows.length === 1 ? "player" : "players"}</span>
        </h2>
        <span className="ds-head-note">FPL refreshes its predictor every 15 minutes</span>
      </div>

      {rows.length === 0 ? (
        <p className="lv-message">{emptyMessage(filter)}</p>
      ) : (
        <>
          <div className="pw-table-wrap desktop-only">
            <table className="pw-table">
              <colgroup>
                <col className="pw-col-star" />
                <col />
                <col className="pw-col-price" />
                <col className="pw-col-owned" />
                <col className="pw-col-net" />
                <col className="pw-col-progress" />
                <col className="pw-col-projection" />
                {showForecast && <col className="pw-col-forecast" />}
              </colgroup>
              <thead>
                <tr>
                  <th scope="col"><span className="visually-hidden">Watchlist</span></th>
                  <th scope="col">Player</th>
                  <th scope="col" className="pw-right">Price</th>
                  <th scope="col" className="pw-right">Owned</th>
                  <th scope="col" className="pw-right">Net transfers</th>
                  <th scope="col">Progress to a change</th>
                  <th scope="col">FPL&apos;s projection</th>
                  {showForecast && (
                    <th scope="col">
                      Our forecast{!forecast?.live && <span className="pw-trial">Trial</span>}
                    </th>
                  )}
                </tr>
              </thead>
              <tbody>
                {shown.map((row) => <PriceRow key={row.id} {...rowProps(row)} />)}
              </tbody>
            </table>
          </div>
          <ul className="pw-cards phone-only">
            {shown.map((row) => <PriceCard key={row.id} {...rowProps(row)} />)}
          </ul>
        </>
      )}

      {pageCount > 1 && (
        <nav className="pw-pager" aria-label="List pages">
          <button type="button" className="pw-pill" disabled={currentPage === 0} onClick={() => setPage(currentPage - 1)}>Previous</button>
          <span className="pw-pager-text">
            {first + 1}-{first + shown.length} of {rows.length}, page {currentPage + 1} of {pageCount}
          </span>
          <button type="button" className="pw-pill" disabled={currentPage === pageCount - 1} onClick={() => setPage(currentPage + 1)}>Next</button>
        </nav>
      )}

      <div className="lv-foot pw-foot">
        <p>
          Progress is FPL&apos;s own score toward a price change: at +100 or -100 FPL expects the change at the next 00:00.
          FPL says these figures are a guide, not a guarantee.
        </p>
        {showForecast && !forecast?.live && (
          <p>
            Our forecast is on trial: it measures how fast each player&apos;s progress is moving and is being tested against
            FPL&apos;s bands on nights it hasn&apos;t seen. Alerts don&apos;t use it until it wins.
          </p>
        )}
      </div>
    </section>
  );
}

function emptyMessage(filter: PriceFilter): string {
  if (filter === "watchlist") return "Your watchlist is empty. Click the star next to a player to add him.";
  return "No players to show here right now.";
}

interface PriceRowProps {
  row: PriceWatchRow;
  watched: boolean;
  onToggleWatch: (id: number) => void;
  isCaptain: boolean;
  showForecast: boolean;
}

// One table row on wider screens.
function PriceRow({ row, watched, onToggleWatch, isCaptain, showForecast }: PriceRowProps) {
  return (
    <tr className={row.inSquad ? "pw-mine" : undefined}>
      <td><WatchStar row={row} watched={watched} onToggleWatch={onToggleWatch} /></td>
      <td><PlayerId row={row} isCaptain={isCaptain} /></td>
      <td className="pw-right pw-num">{formatPrice(row.price)}</td>
      <td className="pw-right pw-num pw-muted">{row.ownership.toFixed(1)}%</td>
      <td className="pw-right pw-num">{formatCount(row.netTransfers)}</td>
      <td><ProgressBar progress={row.progress} /></td>
      <td><Projection row={row} /></td>
      {showForecast && <td><Forecast row={row} /></td>}
    </tr>
  );
}

// The same facts stacked for a phone: who he is and his progress, the bar,
// then FPL's projection beside net transfers, then our forecast when shown.
function PriceCard({ row, watched, onToggleWatch, isCaptain, showForecast }: PriceRowProps) {
  return (
    <li className={`pw-card${row.inSquad ? " pw-mine" : ""}${showForecast ? " pw-card-forecast" : ""}`}>
      <div className="pw-card-top">
        <WatchStar row={row} watched={watched} onToggleWatch={onToggleWatch} />
        <PlayerId row={row} isCaptain={isCaptain} withPrice />
        <span className="pw-card-own pw-num pw-muted">{row.ownership.toFixed(1)}% owned</span>
      </div>
      <ProgressBar progress={row.progress} />
      <div className="pw-card-foot">
        <Projection row={row} />
        <span className="pw-num pw-muted">{formatCount(row.netTransfers)} this GW</span>
      </div>
      {showForecast && (
        <div className="pw-card-forecast-line">
          <span className="pw-muted">Our forecast</span>
          <Forecast row={row} />
        </div>
      )}
    </li>
  );
}

// Shirt (with a C for the plan's captain), name, then club and position.
function PlayerId({ row, isCaptain, withPrice }: { row: PriceWatchRow; isCaptain: boolean; withPrice?: boolean }) {
  return (
    <span className="pw-player">
      <span className="lv-player-shirt">
        <ClubKit clubCode={row.team} isGoalkeeper={row.position === "GK"} width={28} />
        {isCaptain && <span className="lv-armband" aria-label="Captain">C</span>}
      </span>
      <span className="pw-player-id">
        <span className="pw-player-name">
          <PlayerLink id={row.id} name={row.name} />
          {row.inSquad && <span className="visually-hidden"> (your player)</span>}
        </span>
        <span className="pw-player-meta">
          {row.team} · {row.position}
          {withPrice && <> · {formatPrice(row.price)}</>}
        </span>
      </span>
    </span>
  );
}

// The star that adds a player to (or removes him from) the watchlist.
function WatchStar({ row, watched, onToggleWatch }: { row: PriceWatchRow; watched: boolean; onToggleWatch: (id: number) => void }) {
  return (
    <button
      type="button"
      className="pw-star"
      aria-pressed={watched}
      aria-label={watched ? `Remove ${row.name} from watchlist` : `Add ${row.name} to watchlist`}
      onClick={() => onToggleWatch(row.id)}
    >
      <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
        <path d="M12 2.8l2.8 5.8 6.3.9-4.6 4.4 1.1 6.3L12 17.2l-5.6 3 1.1-6.3L2.9 9.5l6.3-.9z" />
      </svg>
    </button>
  );
}

// A bar centered on zero: rises fill the right half in mint, falls the left
// half in red, and the signed score sits beside it. Close to a change, the
// fill glows.
function ProgressBar({ progress }: { progress: number }) {
  const { side, share } = progressFill(progress);
  const imminent = Math.abs(progress) >= IMMINENT_PROGRESS;
  return (
    <span className={`pw-bar pw-bar-${side}${imminent ? " pw-bar-imminent" : ""}`}>
      <span className="pw-bar-track" aria-hidden="true">
        <span className="pw-bar-half pw-bar-half-fall">{side === "fall" && <span className="pw-bar-fill" style={{ width: `${share}%` }} />}</span>
        <span className="pw-bar-half pw-bar-half-rise">{side === "rise" && <span className="pw-bar-fill" style={{ width: `${share}%` }} />}</span>
      </span>
      <b className="pw-bar-value">{progressText(progress)}</b>
    </span>
  );
}

// FPL's projection as a tag, plus where progress should be by 00:00 when
// FPL gives a projection and the price isn't locked.
function Projection({ row }: { row: PriceWatchRow }) {
  const showProjected = row.projected !== null && !row.lockedUntil;
  return (
    <span className="pw-projection">
      <span className={`pw-tag pw-tag-${projectionTone(row.likelihood, row.lockedUntil)}`}>{row.prediction}</span>
      <span className="pw-projected">{showProjected && row.projected !== null ? `${progressText(row.projected)} by 00:00` : ""}</span>
    </span>
  );
}

// Our forecast in words, lit when it expects a change tonight.
function Forecast({ row }: { row: PriceWatchRow }) {
  const forecast = row.forecast;
  const tonight = !!forecast && forecast.nights !== null && Math.ceil(forecast.nights) <= 1;
  const tone = tonight ? (forecast.direction === 1 ? " pw-rise" : " pw-fall") : "";
  return <span className={`pw-forecast${tone}`}>{forecastText(forecast)}</span>;
}
