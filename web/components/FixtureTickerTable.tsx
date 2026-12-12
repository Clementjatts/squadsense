"use client";

// The Fixture Ticker card: every club's next gameweeks as colored cells
// (opponent, home or away, and the number behind the color), ranked by the
// chosen window, with the clubs you own players from pinned at the top.
// Pills switch between attackers and defenders, the window length, and on
// wide screens a 3D view of the same fixtures. All the numbers come from
// the snapshot; this only sorts and colors them.

import { motion } from "motion/react";
import { useState } from "react";
import { ClubKit } from "./ClubKit";
import { TerrainView } from "./three/TerrainView";
import { DIFFICULTY_LABELS, terrainColumns } from "@/lib/terrain";
import { cellNumber, tickerRows, type TickerMode, type TickerRow } from "@/lib/tickerRows";
import type { FixtureTicker, TickerMatch } from "@/lib/types";

type View = "table" | "terrain";

const MODES: { value: TickerMode; label: string }[] = [
  { value: "attack", label: "Attackers" },
  { value: "defence", label: "Defenders" },
];

interface FixtureTickerTableProps {
  ticker: FixtureTicker;
  myTeamIds: number[];
}

export function FixtureTickerTable({ ticker, myTeamIds }: FixtureTickerTableProps) {
  const [mode, setMode] = useState<TickerMode>("attack");
  const [windowLength, setWindowLength] = useState(ticker.windows[ticker.windows.length - 1]);
  const [view, setView] = useState<View>("table");
  const [fadeOthers, setFadeOthers] = useState(false);

  const { pinned, others } = tickerRows(ticker, mode, windowLength, myTeamIds);
  const shownWeeks = ticker.weeks.slice(0, windowLength);
  const scoreLabel = mode === "attack" ? "xG" : "Clean sheets";

  return (
    <section className="ds-card" id="ticker" aria-label="Fixture ticker">
      <div className="ds-card-head">
        <h2 className="ds-title">
          Fixture ticker
          <span className="ds-title-meta">GW{shownWeeks[0]} to GW{shownWeeks[shownWeeks.length - 1]}</span>
        </h2>
        <div className="fx-ticker-pills">
          <PillGroup label="Rank for" options={MODES} value={mode} onChange={setMode} />
          <PillGroup label="Window" value={windowLength} onChange={setWindowLength}
            options={ticker.windows.map((length) => ({ value: length, label: `${length} GW` }))} />
          {/* The 3D view is for wide screens only; phones keep the table. */}
          <div className="ticker-view">
            <PillGroup label="View" value={view} onChange={setView}
              options={[{ value: "table", label: "Table" }, { value: "terrain", label: "3D" }]} />
          </div>
        </div>
      </div>

      {view === "terrain" && (
        <div className="fx-terrain">
          <div className="fx-terrain-bar">
            <span className="ds-head-note">Drag to turn. Taller blocks are harder fixtures.</span>
            <button type="button" className="pw-pill" aria-pressed={fadeOthers} onClick={() => setFadeOthers(!fadeOthers)}>
              Fade clubs I don&apos;t own
            </button>
          </div>
          <TerrainView terrain={terrainColumns(ticker, mode, windowLength, myTeamIds)} highlightMine={fadeOthers} />
        </div>
      )}

      {/* Under the 3D view the table stays on the page for screen readers, hidden from sight. */}
      <div className={view === "terrain" ? "fx-ticker-wrap behind-terrain" : "fx-ticker-wrap"}>
        <table className="fx-ticker">
          <colgroup>
            <col className="fx-col-rank" />
            <col className="fx-col-club" />
            {shownWeeks.map((week) => <col key={week} />)}
            <col className="fx-col-score" />
          </colgroup>
          <thead>
            <tr>
              <th scope="col" className="fx-right">#</th>
              <th scope="col">Club</th>
              {shownWeeks.map((week) => <th scope="col" key={week} className="fx-center">GW{week}</th>)}
              <th scope="col" className="fx-right">{scoreLabel}</th>
            </tr>
          </thead>
          <tbody>
            {pinned.length > 0 && <GroupRow label="Your clubs" span={shownWeeks.length + 3} />}
            {pinned.map((row) => <ClubRow key={row.team.id} row={row} weeks={shownWeeks} mode={mode} mine />)}
            {pinned.length > 0 && <GroupRow label="Every other club" span={shownWeeks.length + 3} />}
            {others.map((row) => <ClubRow key={row.team.id} row={row} weeks={shownWeeks} mode={mode} />)}
          </tbody>
        </table>
      </div>
      <TickerLegend mode={mode} />
    </section>
  );
}

// A row of pills where one is picked, like the Prices page's filters.
function PillGroup<T extends string | number>({ label, options, value, onChange }: {
  label: string; options: { value: T; label: string }[]; value: T; onChange: (value: T) => void;
}) {
  return (
    <div className="fx-pill-group" role="group" aria-label={label}>
      {options.map((option) => (
        <button key={option.value} type="button" className="pw-pill" aria-pressed={value === option.value} onClick={() => onChange(option.value)}>
          {option.label}
        </button>
      ))}
    </div>
  );
}

// A thin label row between your clubs and the rest.
function GroupRow({ label, span }: { label: string; span: number }) {
  return (
    <tr className="fx-group-row">
      <th scope="rowgroup" colSpan={span}><span className="ds-label">{label}</span></th>
    </tr>
  );
}

// One club: rank, shirt and code, a cell per gameweek and the window score.
// Rows glide to their new place when the order changes; "position" moves
// them without stretching the columns.
function ClubRow({ row, weeks, mode, mine = false }: { row: TickerRow; weeks: number[]; mode: TickerMode; mine?: boolean }) {
  return (
    <motion.tr layout="position" transition={{ type: "spring", stiffness: 360, damping: 34 }} className={mine ? "fx-row is-mine" : "fx-row"}>
      <td className="fx-right fx-rank">{row.rank}</td>
      <th scope="row">
        <span className="fx-club"><ClubKit clubCode={row.team.name} width={24} /><b>{row.team.name}</b></span>
      </th>
      {weeks.map((week) => (
        <td key={week}><WeekCell matches={row.team.matches[String(week)] ?? []} mode={mode} /></td>
      ))}
      <td className="fx-right fx-score">{row.score.toFixed(1)}</td>
    </motion.tr>
  );
}

// One gameweek for one club: a dashed "Blank", one cell, or two half-height
// cells for a double gameweek. Every cell keeps the same outer size.
function WeekCell({ matches, mode }: { matches: TickerMatch[]; mode: TickerMode }) {
  if (matches.length === 0) return <div className="fx-cell fx-blank">Blank</div>;
  return (
    <div className={matches.length > 1 ? "fx-cell-stack is-double" : "fx-cell-stack"}>
      {matches.map((match, index) => {
        const level = mode === "attack" ? match.attackDifficulty : match.defenceDifficulty;
        const number = cellNumber(match, mode);
        return (
          <div key={index} className={`fx-cell level-${level}`}
            title={`${match.opponent} ${match.isHome ? "home" : "away"}: ${DIFFICULTY_LABELS[level - 1]}${number ? `, ${number} ${mode === "attack" ? "expected goals" : "clean-sheet chance"}` : ""}`}>
            <b>{match.opponent}</b>
            <span className="fx-cell-venue">{match.isHome ? "H" : "A"}</span>
            {number && <span className="fx-cell-number">{number}</span>}
          </div>
        );
      })}
    </div>
  );
}

// The color key and a plain explanation of what the numbers mean.
function TickerLegend({ mode }: { mode: TickerMode }) {
  return (
    <div className="lv-foot fx-ticker-foot">
      <div className="fx-ticker-key">
        {DIFFICULTY_LABELS.map((label, index) => (
          <span key={label}><i className={`fx-swatch level-${index + 1}`} aria-hidden="true" />{label}</span>
        ))}
        <span>Two cells = double gameweek</span>
      </div>
      <p>
        {mode === "attack"
          ? "Each cell shows the goals the club is expected to score in that match, from this season's xG for and against, adjusted for home and away."
          : "Each cell shows the club's chance of a clean sheet in that match, from this season's xG for and against, adjusted for home and away."}{" "}
        The last column adds up the window, with later weeks counting slightly less. Rank 1 is the easiest run.
      </p>
    </div>
  );
}
