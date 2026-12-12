"use client";

// The Fixture Ticker card: every club's next gameweeks as colored cells
// (the opponent's shirt and code, home or away, and the difficulty from 1
// to 5), then each club's average difficulty, expected goals and
// clean-sheet chance over the chosen window. Clubs are ranked by the
// sync's window score, with the clubs you own players from pinned at the
// top. Pills switch between attackers and defenders and the window length.
// All the numbers come from the snapshot; this only sorts, sums and colors them.

import { motion } from "motion/react";
import { useState } from "react";
import { ClubKit } from "./ClubKit";
import {
  averageLevel, cellNumber, DIFFICULTY_LABELS, opponentLabel, tickerRows, windowStats,
  type TickerMode, type TickerRow, type WindowStats,
} from "@/lib/tickerRows";
import type { FixtureTicker, TickerMatch } from "@/lib/types";

const MODES: { value: TickerMode; label: string }[] = [
  { value: "attack", label: "Attackers" },
  { value: "defence", label: "Defenders" },
];

interface FixtureTickerTableProps {
  ticker: FixtureTicker;
  myTeamIds: number[];
}

// A row with its window numbers, ready to draw.
type StatRow = TickerRow & { stats: WindowStats };

export function FixtureTickerTable({ ticker, myTeamIds }: FixtureTickerTableProps) {
  const [mode, setMode] = useState<TickerMode>("attack");
  const [windowLength, setWindowLength] = useState(ticker.windows[ticker.windows.length - 1]);

  const shownWeeks = ticker.weeks.slice(0, windowLength);
  const { pinned, others } = tickerRows(ticker, mode, windowLength, myTeamIds);
  const withStats = (row: TickerRow): StatRow => ({ ...row, stats: windowStats(row.team, shownWeeks, mode) });
  const pinnedRows = pinned.map(withStats);
  const otherRows = others.map(withStats);
  // The longest xG bar is the club with the most expected goals in the window.
  const mostXg = Math.max(0.01, ...[...pinnedRows, ...otherRows].map((row) => row.stats.xg));
  const span = shownWeeks.length + 5;

  return (
    <section className="ds-card" id="ticker" aria-label="Fixture ticker">
      <div className="ds-card-head">
        <h2 className="ds-title">
          Fixture ticker
          <span className="ds-title-meta">GW{shownWeeks[0]} to GW{shownWeeks[shownWeeks.length - 1]}</span>
        </h2>
        <DifficultyKey />
      </div>

      <div className="tk-bar">
        <PillGroup label="Rank for" options={MODES} value={mode} onChange={setMode} />
        <PillGroup label="Window" value={windowLength} onChange={setWindowLength}
          options={ticker.windows.map((length) => ({ value: length, label: `${length} weeks` }))} />
      </div>

      <div className="fx-ticker-wrap">
        <table className={`tk-table is-${mode}`}>
          <colgroup>
            <col className="tk-col-rank" />
            <col className="tk-col-club" />
            {shownWeeks.map((week) => <col key={week} className="tk-col-week" />)}
            <col className="tk-col-avg" />
            <col className="tk-col-xg" />
            <col className="tk-col-cs" />
          </colgroup>
          <thead>
            <tr>
              <th scope="col" className="fx-right">#</th>
              <th scope="col">Club</th>
              {shownWeeks.map((week) => <th scope="col" key={week} className="fx-center">GW{week}</th>)}
              <th scope="col" className="fx-center">Avg</th>
              <th scope="col" className="tk-head-xg">xG over window</th>
              <th scope="col" className="fx-center tk-head-cs">CS %</th>
            </tr>
          </thead>
          <tbody>
            {pinnedRows.length > 0 && <GroupRow label="Your clubs" span={span} />}
            {pinnedRows.map((row) => <ClubRow key={row.team.id} row={row} weeks={shownWeeks} mode={mode} mostXg={mostXg} mine />)}
            {pinnedRows.length > 0 && <GroupRow label="Every other club" span={span} />}
            {otherRows.map((row) => <ClubRow key={row.team.id} row={row} weeks={shownWeeks} mode={mode} mostXg={mostXg} />)}
          </tbody>
        </table>
      </div>
      <TickerFoot mode={mode} />
    </section>
  );
}

// The 1-to-5 color key in the card's header.
function DifficultyKey() {
  return (
    <ol className="tk-key" aria-label="Difficulty, 1 easiest to 5 hardest">
      {DIFFICULTY_LABELS.map((label, index) => (
        <li key={label}>
          <span className={`tk-level tk-${index + 1}`}>{index + 1}</span>
          {label}
        </li>
      ))}
    </ol>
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

// One club: rank, shirt and code, a cell per gameweek, then the window's
// average difficulty, expected goals (with a bar) and clean-sheet chance.
// Rows glide to their new place when the order changes; "position" moves
// them without stretching the columns.
function ClubRow({ row, weeks, mode, mostXg, mine = false }: {
  row: StatRow; weeks: number[]; mode: TickerMode; mostXg: number; mine?: boolean;
}) {
  const { averageDifficulty, xg, cleanSheet } = row.stats;
  return (
    <motion.tr layout="position" transition={{ type: "spring", stiffness: 360, damping: 34 }} className={mine ? "tk-row is-mine" : "tk-row"}>
      <td className="fx-right fx-rank">{row.rank}</td>
      <th scope="row">
        <span className="fx-club"><ClubKit clubCode={row.team.name} width={22} /><b>{row.team.name}</b></span>
      </th>
      {weeks.map((week) => (
        <td key={week}><WeekCell matches={row.team.matches[String(week)] ?? []} mode={mode} /></td>
      ))}
      <td className="fx-center">
        {averageDifficulty === null
          ? <span className="tk-avg is-empty">-</span>
          : <span className={`tk-avg tk-${averageLevel(averageDifficulty)}`}>{averageDifficulty.toFixed(1)}</span>}
      </td>
      <td>
        <span className="tk-xg">
          <b>{xg.toFixed(1)}</b>
          <span className="tk-bar-track" aria-hidden="true"><span className="tk-bar-fill" style={{ width: `${(xg / mostXg) * 100}%` }} /></span>
        </span>
      </td>
      <td className="fx-center tk-cs">{cleanSheet === null ? "-" : `${Math.round(cleanSheet * 100)}%`}</td>
    </motion.tr>
  );
}

// One gameweek for one club: a dashed "Blank", one cell, or two half-height
// cells for a double gameweek. Every cell keeps the same outer size.
function WeekCell({ matches, mode }: { matches: TickerMatch[]; mode: TickerMode }) {
  if (matches.length === 0) return <div className="tk-cell tk-blank">Blank</div>;
  const double = matches.length > 1;
  return (
    <div className={double ? "tk-stack is-double" : "tk-stack"}>
      {matches.map((match, index) => {
        const level = mode === "attack" ? match.attackDifficulty : match.defenceDifficulty;
        const number = cellNumber(match, mode);
        return (
          <div key={index} className={`tk-cell tk-${level}`}
            title={`${match.opponent} ${match.isHome ? "home" : "away"}: ${DIFFICULTY_LABELS[level - 1]}${number ? `, ${number} ${mode === "attack" ? "expected goals" : "clean-sheet chance"}` : ""}`}>
            {!double && <ClubKit clubCode={match.opponent} width={14} />}
            <span className="tk-opp">{opponentLabel(match)}</span>
            <span className={`tk-level tk-${level}`}>{level}</span>
          </div>
        );
      })}
    </div>
  );
}

// A plain explanation of what the colors and columns mean.
function TickerFoot({ mode }: { mode: TickerMode }) {
  return (
    <div className="lv-foot fx-ticker-foot">
      <p>
        {mode === "attack"
          ? "Each number rates how many goals the club is expected to score in that match, from this season's xG for and against, adjusted for home and away."
          : "Each number rates the club's chance of a clean sheet in that match, from this season's xG for and against, adjusted for home and away."}{" "}
        1 is the easiest fifth of all matches shown and 5 the hardest. Two cells mean a double gameweek. Avg, xG and CS % count every
        match in the window. Rank 1 is the easiest run, with later weeks counting slightly less.
      </p>
    </div>
  );
}
