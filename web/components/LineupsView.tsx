"use client";

// The Lineups page's cards: one per club, its predicted eleven drawn as a
// small team sheet (forwards at the top, keeper at the bottom). Each
// player's chip fills by his chance of starting, so a settled side looks
// solid and a rotating one looks patchy. Your players glow lime.

import { useState } from "react";
import { ClubKit } from "./ClubKit";
import { PlayerLink } from "./PlayerPanel";
import { SegmentedControl } from "./SegmentedControl";
import { certainty, clubsToShow, DOUBT_LINES, doubtSlots, nextMatchLabel, positionRows, type ClubFilter, type ClubSort } from "@/lib/predictedLineups";
import type { ClubLineup, FixtureTicker, LineupDoubt, LineupPlayer } from "@/lib/types";

interface LineupsViewProps {
  clubs: ClubLineup[];
  ticker: FixtureTicker;
}

// Players named under the eleven as closest to starting; empty slots keep the line's shape.
const BENCH_SLOTS = 3;

// A chance as a whole percentage, like "86%".
const percent = (chance: number) => `${Math.round(chance * 100)}%`;

export function LineupsView({ clubs, ticker }: LineupsViewProps) {
  const [filter, setFilter] = useState<ClubFilter>("all");
  const [sort, setSort] = useState<ClubSort>("name");
  const shown = clubsToShow(clubs, filter, sort);
  return (
    <>
      <div className="ticker-toolbar">
        <SegmentedControl label="Which clubs" layoutGroup="lineups-filter" value={filter} onChange={setFilter}
          options={[{ value: "all", label: "All clubs" }, { value: "mine", label: "My clubs" }]} />
        <SegmentedControl label="Order" layoutGroup="lineups-sort" value={sort} onChange={setSort}
          options={[{ value: "name", label: "A to Z" }, { value: "settled", label: "Most settled" }]} />
      </div>
      {shown.length === 0 ? (
        <p className="bc-note">None of your players' clubs are in the predictions yet. Switch to All clubs.</p>
      ) : (
        <div className="lu-grid">
          {shown.map((club) => <ClubCard key={club.teamId} club={club} match={nextMatchLabel(ticker, club.teamId)} />)}
        </div>
      )}
    </>
  );
}

// One club: header with shirt, match and formation, the eleven, then who comes in and who's doubtful.
function ClubCard({ club, match }: { club: ClubLineup; match: string }) {
  return (
    <section className="bc-card lu-card" aria-label={`${club.name} predicted lineup`}>
      <header className="lu-head">
        <ClubKit clubCode={club.shortName} width={34} />
        <div className="lu-title">
          <h2>{club.name}</h2>
          <span className="bc-note">{match}</span>
        </div>
        <div className="lu-shape">
          <b>{club.formation}</b>
          <span className="bc-note" title="Average start chance of the eleven">{percent(club.settled)} settled</span>
        </div>
      </header>
      <div className="lu-sheet">
        {positionRows(club).map((row) => (
          <div key={row.position} className="lu-row" aria-label={row.position}>
            {row.players.map((player) => <PlayerChip key={player.id} player={player} />)}
          </div>
        ))}
      </div>
      <p className="lu-list">
        <span className="lu-list-label">Closest to starting</span>
        {Array.from({ length: BENCH_SLOTS }, (_, index) => club.bench[index]).map((player, index) =>
          player ? (
            <span key={player.id} className={player.mine ? "lu-slot lu-mine-text" : "lu-slot"} title={`${player.name} ${percent(player.start)}`}>
              <PlayerLink id={player.id} name={player.name} />
              <span className="lu-slot-chance">{percent(player.start)}</span>
            </span>
          ) : <span key={`empty-${index}`} className="lu-slot" aria-hidden="true" />)}
      </p>
      <DoubtList doubts={club.doubts} />
    </section>
  );
}

// One starter in a fixed-size slot: name on top (cut short if long), start chance under it, filled from the left by that chance.
function PlayerChip({ player }: { player: LineupPlayer }) {
  const classes = ["lu-chip", `lu-${certainty(player.start)}`, player.mine ? "lu-mine" : ""].join(" ").trim();
  return (
    <span className={classes} style={{ "--fill": percent(player.start) } as React.CSSProperties}
      title={`${player.name}: ${percent(player.start)} to play 60+ minutes${player.news ? `. ${player.news}` : ""}`}>
      <PlayerLink id={player.id} name={player.name} />
      <span className="lu-chance">{percent(player.start)}</span>
    </span>
  );
}

// The doubts area: always DOUBT_LINES lines tall, so cards with and without doubts line up.
function DoubtList({ doubts }: { doubts: LineupDoubt[] }) {
  const { shown, more } = doubtSlots(doubts);
  const lines = [
    ...shown.map((doubt) => <DoubtLine key={doubt.id} doubt={doubt} />),
    ...(more ? [<li key="more" className="lu-doubt-more">and {more} more doubts</li>] : []),
  ];
  if (doubts.length === 0) lines.push(<li key="none" className="lu-doubt-none">No flagged regulars</li>);
  while (lines.length < DOUBT_LINES) lines.push(<li key={`empty-${lines.length}`} className="lu-doubt-empty" aria-hidden="true" />);
  return <ul className="lu-doubts">{lines}</ul>;
}

// A flagged regular on one line: his chance now against his chance when fit, then FPL's news, cut short if long.
function DoubtLine({ doubt }: { doubt: LineupDoubt }) {
  const summary = `${percent(doubt.start)} now, ${percent(doubt.fitStart)} if fit.`;
  return (
    <li className={doubt.mine ? "lu-doubt lu-mine-text" : "lu-doubt"} title={`${doubt.name} ${summary} ${doubt.news}`.trim()}>
      <PlayerLink id={doubt.id} name={doubt.name} /> {summary}
      {doubt.news && <span className="bc-note"> {doubt.news}</span>}
    </li>
  );
}
