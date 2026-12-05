"use client";

// Likely lineups on the Fixtures page. Every match of the coming gameweek
// is a small tile; picking one opens its match card: both predicted
// elevens facing each other on one pitch, each side's closest to starting
// and doubts beside it. Each player's chance of 60+ minutes comes from the
// minutes predictor. Your players glow lime. Every slot has a fixed size,
// so long names are cut short instead of moving anything.

import { useEffect, useRef, useState } from "react";
import { ClubKit } from "../ClubKit";
import { PlayerLink } from "../PlayerPanel";
import { SegmentedControl } from "../SegmentedControl";
import { PitchMarkings } from "./PitchMarkings";
import { certainty, DOUBT_LINES, doubtSlots, matchLines, matchesToShow, type MatchFilter, type MatchLineup } from "@/lib/matchLineups";
import type { ClubLineup, LineupDoubt, LineupPlayer } from "@/lib/types";

interface MatchCentreProps {
  matches: MatchLineup[];
  gameweek: number;
}

// Players named as closest to starting; empty slots keep the column's shape.
const BENCH_SLOTS = 3;

// A chance as a whole percentage, like "86%".
const percent = (chance: number) => `${Math.round(chance * 100)}%`;

// Whether one of your players is in a club's eleven, bench or doubts.
const clubHasMine = (club: ClubLineup) => [...club.starters, ...club.bench, ...club.doubts].some((player) => player.mine);

export function MatchCentre({ matches, gameweek }: MatchCentreProps) {
  const [filter, setFilter] = useState<MatchFilter>("all");
  const [openKey, setOpenKey] = useState<string | null>(null);
  const cardRef = useRef<HTMLElement>(null);
  const shown = matchesToShow(matches, filter);
  const open = shown.find((match) => match.key === openKey) ?? null;

  // Bring the match card into view when a match is picked, so a tap always shows something.
  useEffect(() => {
    if (openKey) cardRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }, [openKey]);

  return (
    <section className="mc" aria-label={`GW${gameweek} likely lineups`}>
      <div className="ticker-toolbar">
        <p className="bc-note">Pick a match to see both likely elevens. The percentage is each player&apos;s chance of 60+ minutes.</p>
        <SegmentedControl label="Which matches" layoutGroup="match-filter" value={filter} onChange={setFilter}
          options={[{ value: "all", label: "All matches" }, { value: "mine", label: "My players" }]} />
      </div>
      {shown.length === 0 ? (
        <p className="bc-note">None of your players&apos; clubs play this gameweek. Switch to All matches.</p>
      ) : (
        <div className="mc-tiles">
          {shown.map((match) => (
            <MatchTile key={match.key} match={match} isOpen={match.key === openKey}
              onToggle={() => setOpenKey(match.key === openKey ? null : match.key)} />
          ))}
        </div>
      )}
      {open && <MatchCard ref={cardRef} match={open} gameweek={gameweek} />}
    </section>
  );
}

// One match as a fixed-height tile: home shirt and name, "v", away name and shirt.
function MatchTile({ match, isOpen, onToggle }: { match: MatchLineup; isOpen: boolean; onToggle: () => void }) {
  const mine = clubHasMine(match.home) || clubHasMine(match.away);
  return (
    <button type="button" className={isOpen ? "mc-tile is-open" : "mc-tile"} aria-expanded={isOpen} onClick={onToggle}>
      <ClubKit clubCode={match.home.shortName} width={26} />
      <span className="mc-tile-name">{match.home.name}</span>
      <span className="mc-tile-v">v</span>
      <span className="mc-tile-name mc-tile-away">{match.away.name}</span>
      <ClubKit clubCode={match.away.shortName} width={26} />
      <i className={mine ? "mc-tile-mine" : "mc-tile-mine is-empty"} title={mine ? "One of your players is in this match" : undefined} />
    </button>
  );
}

// The open match: a scoreboard strip, the pitch with both elevens, and each side's notes beside it.
function MatchCard({ match, gameweek, ref }: { match: MatchLineup; gameweek: number; ref: React.Ref<HTMLElement> }) {
  return (
    <article ref={ref} className="bc-card mc-card" aria-label={`${match.home.name} v ${match.away.name} likely lineups`}>
      <header className="mc-board">
        <BoardSide club={match.home} />
        <div className="mc-board-mid">
          <span className="mc-board-gw">GW{gameweek}</span>
          <span className="mc-board-v">v</span>
        </div>
        <BoardSide club={match.away} isAway />
      </header>
      <div className="mc-body">
        <SideNotes club={match.home} />
        <div className="mc-pitch">
          <PitchMarkings />
          <Half club={match.home} side="home" />
          <Half club={match.away} side="away" />
        </div>
        <SideNotes club={match.away} />
      </div>
      <Legend />
    </article>
  );
}

// One side of the scoreboard: shirt, club name, formation and how settled the eleven is.
function BoardSide({ club, isAway = false }: { club: ClubLineup; isAway?: boolean }) {
  return (
    <div className={isAway ? "mc-board-side is-away" : "mc-board-side"}>
      <ClubKit clubCode={club.shortName} width={40} />
      <div className="mc-board-text">
        <h3>{club.name}</h3>
        <span className="bc-note" title="Average start chance of the eleven">{club.formation}<span className="mc-settled">, {percent(club.settled)} settled</span></span>
      </div>
    </div>
  );
}

// One club's half of the pitch: four lines from its own goal to the halfway line.
function Half({ club, side }: { club: ClubLineup; side: "home" | "away" }) {
  return (
    <div className={`mc-half mc-${side}`}>
      {matchLines(club).map((line) => (
        <div key={line.position} className="mc-line" aria-label={`${club.name} ${line.position}`}>
          {line.players.map((player) => <Token key={player.id} player={player} clubCode={club.shortName} />)}
        </div>
      ))}
    </div>
  );
}

// One starter in a fixed slot: shirt, name plate (cut short if long) and his chance of 60+ minutes.
function Token({ player, clubCode }: { player: LineupPlayer; clubCode: string }) {
  const classes = ["mc-token", `mc-${certainty(player.start)}`, player.mine ? "is-mine" : ""].join(" ").trim();
  return (
    <span className={classes} title={`${player.name}: ${percent(player.start)} to play 60+ minutes${player.news ? `. ${player.news}` : ""}`}>
      <ClubKit clubCode={clubCode} isGoalkeeper={player.position === "GK"} width={30} />
      <span className="mc-plate"><PlayerLink id={player.id} name={player.name} /></span>
      <span className="mc-chance">{percent(player.start)}</span>
    </span>
  );
}

// What the chance tags mean, in one fixed line under the pitch.
function Legend() {
  return (
    <footer className="mc-legend">
      <span><i className="mc-key mc-key-sure" aria-hidden="true" />80%+ to play 60 minutes</span>
      <span><i className="mc-key mc-key-likely" aria-hidden="true" />60 to 80%</span>
      <span><i className="mc-key mc-key-guess" aria-hidden="true" />Under 60%</span>
      <span><i className="mc-key mc-key-mine" aria-hidden="true" />Your player</span>
    </footer>
  );
}

// Beside the pitch: the three closest to starting, then the doubts, each in fixed lines.
function SideNotes({ club }: { club: ClubLineup }) {
  const bench = Array.from({ length: BENCH_SLOTS }, (_, index) => club.bench[index]);
  return (
    <aside className="mc-notes" aria-label={`${club.name} bench and doubts`}>
      <h4>Closest to starting</h4>
      <ul className="mc-note-list">
        {bench.map((player, index) => player ? (
          <li key={player.id} className={player.mine ? "is-mine" : undefined} title={`${player.name} ${percent(player.start)}`}>
            <PlayerLink id={player.id} name={player.name} />
            <span className="mc-note-chance">{percent(player.start)}</span>
          </li>
        ) : <li key={`empty-${index}`} aria-hidden="true" />)}
      </ul>
      <h4>Doubts</h4>
      <DoubtList doubts={club.doubts} />
    </aside>
  );
}

// Always DOUBT_LINES lines, so sides with and without doubts line up.
function DoubtList({ doubts }: { doubts: LineupDoubt[] }) {
  const { shown, more } = doubtSlots(doubts);
  const lines = shown.map((doubt) => (
    <li key={doubt.id} className={doubt.mine ? "is-mine" : undefined}
      title={`${doubt.name}: ${percent(doubt.start)} now, ${percent(doubt.fitStart)} if fit. ${doubt.news}`.trim()}>
      <PlayerLink id={doubt.id} name={doubt.name} />
      <span className="mc-note-chance mc-doubt-chance">{percent(doubt.start)}</span>
    </li>
  ));
  if (more) lines.push(<li key="more" className="mc-note-muted">and {more} more</li>);
  if (doubts.length === 0) lines.push(<li key="none" className="mc-note-muted">No flagged regulars</li>);
  while (lines.length < DOUBT_LINES) lines.push(<li key={`empty-${lines.length}`} aria-hidden="true" />);
  return <ul className="mc-note-list">{lines}</ul>;
}
