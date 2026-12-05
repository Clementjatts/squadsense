"use client";

// The Lineups page's cards: one per club, its predicted eleven drawn as a
// small team sheet (forwards at the top, keeper at the bottom). Each
// player's chip fills by his chance of starting, so a settled side looks
// solid and a rotating one looks patchy. Your players glow lime.

import { useState } from "react";
import { ClubKit } from "./ClubKit";
import { PlayerLink } from "./PlayerPanel";
import { SegmentedControl } from "./SegmentedControl";
import { certainty, clubsToShow, nextMatchLabel, positionRows, type ClubFilter, type ClubSort } from "@/lib/predictedLineups";
import type { ClubLineup, FixtureTicker, LineupDoubt, LineupPlayer } from "@/lib/types";

interface LineupsViewProps {
  clubs: ClubLineup[];
  ticker: FixtureTicker;
}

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
      {club.bench.length > 0 && (
        <p className="lu-list">
          <span className="lu-list-label">Closest to starting</span>
          {club.bench.slice(0, 3).map((player) => (
            <span key={player.id} className={player.mine ? "lu-inline lu-mine-text" : "lu-inline"}>
              <PlayerLink id={player.id} name={player.name} /> {percent(player.start)}
            </span>
          ))}
        </p>
      )}
      {club.doubts.length > 0 && (
        <ul className="lu-doubts">
          {club.doubts.map((doubt) => <DoubtLine key={doubt.id} doubt={doubt} />)}
        </ul>
      )}
    </section>
  );
}

// One starter: name and start chance, filled from the left by that chance.
function PlayerChip({ player }: { player: LineupPlayer }) {
  const classes = ["lu-chip", `lu-${certainty(player.start)}`, player.mine ? "lu-mine" : ""].join(" ").trim();
  return (
    <span className={classes} style={{ "--fill": percent(player.start) } as React.CSSProperties}
      title={player.news || `${percent(player.start)} to play 60+ minutes`}>
      <PlayerLink id={player.id} name={player.name} />
      <span className="lu-chance">{percent(player.start)}</span>
    </span>
  );
}

// A flagged regular: his chance now against his chance when fit, and FPL's news.
function DoubtLine({ doubt }: { doubt: LineupDoubt }) {
  return (
    <li className={doubt.mine ? "lu-mine-text" : undefined}>
      <PlayerLink id={doubt.id} name={doubt.name} /> {percent(doubt.start)} now, {percent(doubt.fitStart)} if fit.
      {doubt.news && <span className="bc-note"> {doubt.news}</span>}
    </li>
  );
}
