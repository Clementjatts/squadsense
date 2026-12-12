"use client";

// Likely lineups on the Fixtures page. Every match of the coming gameweek
// is a fixed-size tile with both shirts, the kick-off and how many of your
// players are in it. The picked match opens below: both predicted elevens
// facing each other on one dark pitch, each player a small card with his
// chance of 60+ minutes, then each side's closest to starting and doubts.
// The chances come from the minutes predictor. Your players are lit mint.
// Every slot has a fixed size, so long names are cut short instead of
// moving anything.

import { useState } from "react";
import { ClubKit } from "../ClubKit";
import { PlayerLink, useOpenPlayer } from "../PlayerPanel";
import { PitchMarkings } from "./PitchMarkings";
import {
  certainty, DOUBT_LINES, doubtSlots, formatKickoff, matchLines, matchesToShow, myPlayerCount, myPlayersIn, openingMatchKey,
  type MatchFilter, type MatchLineup,
} from "@/lib/matchLineups";
import type { ClubLineup, LineupDoubt, LineupPlayer } from "@/lib/types";

interface MatchCentreProps {
  matches: MatchLineup[];
  gameweek: number;
}

// Players named as closest to starting per side; empty slots keep the shape.
const BENCH_SLOTS = 3;
// Rows for your players in the match; more than this end in "and N more".
const MY_PLAYER_SLOTS = 4;

const FILTERS: { value: MatchFilter; label: string }[] = [
  { value: "all", label: "All matches" },
  { value: "mine", label: "My players" },
];

// A chance as a whole percentage, like "86%".
const percent = (chance: number) => `${Math.round(chance * 100)}%`;

// "1 my player" or "3 my players".
const myPlayersLabel = (count: number) => `${count} my ${count === 1 ? "player" : "players"}`;

export function MatchCentre({ matches, gameweek }: MatchCentreProps) {
  const [filter, setFilter] = useState<MatchFilter>("all");
  const [openKey, setOpenKey] = useState<string | null>(() => openingMatchKey(matches));
  const shown = matchesToShow(matches, filter);
  // A match hidden by the filter can't stay open; fall back to the first one shown.
  const open = shown.find((match) => match.key === openKey) ?? shown[0] ?? null;

  return (
    <>
      <section className="ds-card" id="lineups" aria-label={`GW${gameweek} likely lineups`}>
        <div className="ds-card-head">
          <h2 className="ds-title">
            Likely lineups · GW{gameweek}
            <span className="ds-title-meta">{matches.length} {matches.length === 1 ? "match" : "matches"}</span>
          </h2>
          <div className="pw-pills" role="group" aria-label="Which matches">
            {FILTERS.map((option) => (
              <button key={option.value} type="button" className="pw-pill" aria-pressed={filter === option.value}
                onClick={() => setFilter(option.value)}>
                {option.label}
              </button>
            ))}
          </div>
        </div>
        {shown.length === 0 ? (
          <p className="lv-message">None of your players&apos; clubs play this gameweek. Switch to All matches.</p>
        ) : (
          <div className="fx-tiles">
            {shown.map((match) => (
              <MatchTile key={match.key} match={match} isOpen={match.key === open?.key} onPick={() => setOpenKey(match.key)} />
            ))}
          </div>
        )}
      </section>
      {open && <MatchCard match={open} />}
    </>
  );
}

// One match as a fixed-size tile: both shirts and codes, the kick-off, and a
// count of your players (an empty slot when there are none).
function MatchTile({ match, isOpen, onPick }: { match: MatchLineup; isOpen: boolean; onPick: () => void }) {
  const mine = myPlayerCount(match);
  return (
    <button type="button" className={isOpen ? "fx-tile is-open" : "fx-tile"} aria-pressed={isOpen} onClick={onPick}
      aria-label={`${match.home.name} v ${match.away.name}, ${formatKickoff(match.kickoff, "long")}${mine ? `, ${myPlayersLabel(mine)}` : ""}`}>
      <span className="fx-tile-status">{isOpen ? "Showing" : ""}</span>
      <span className="fx-tile-club">
        <ClubKit clubCode={match.home.shortName} width={40} />
        <b>{match.home.shortName}</b>
      </span>
      <span className="fx-tile-mid">
        <span className="fx-tile-v">v</span>
        <span className="fx-tile-time">{formatKickoff(match.kickoff)}</span>
      </span>
      <span className="fx-tile-club">
        <ClubKit clubCode={match.away.shortName} width={40} />
        <b>{match.away.shortName}</b>
      </span>
      <span className="fx-tile-foot">{mine > 0 && <span className="fx-mine-badge">{myPlayersLabel(mine)}</span>}</span>
    </button>
  );
}

// The open match: a header with both clubs, the kick-off, formations and how
// settled each eleven is; the pitch; and each side's notes beside it.
function MatchCard({ match }: { match: MatchLineup }) {
  const { home, away } = match;
  return (
    <section className="ds-card fx-match" aria-label={`${home.name} v ${away.name} likely lineups`}>
      <div className="ds-card-head fx-match-head">
        <div className="fx-match-title">
          <span className="fx-match-kits" aria-hidden="true">
            <ClubKit clubCode={home.shortName} width={30} />
            <ClubKit clubCode={away.shortName} width={30} />
          </span>
          <div className="fx-match-names">
            <h2 className="ds-title">{home.name} <span className="fx-vs">v</span> {away.name}</h2>
            <span className="ds-head-note">{formatKickoff(match.kickoff, "long")}, UK time</span>
          </div>
        </div>
        <div className="fx-match-tags">
          <span className="ds-status">{home.formation} v {away.formation}</span>
          <span className="ds-status ds-status-accent" title="Each eleven's average chance of 60+ minutes">
            Settled {home.shortName} {percent(home.settled)} · {away.shortName} {percent(away.settled)}
          </span>
        </div>
      </div>
      <div className="fx-match-body">
        <div className="fx-pitch-wrap">
          <div className="fx-pitch">
            <PitchMarkings />
            <Half club={home} side="home" />
            <Half club={away} side="away" />
          </div>
          <Legend />
        </div>
        <div className="fx-notes">
          <section className="fx-panel" aria-label="Your players in this match">
            <h3 className="fx-panel-title">Your players</h3>
            <MyPlayersList match={match} />
          </section>
          <NotesPanel title="Closest to starting" home={home} away={away} render={(club) => <BenchList club={club} />} />
          <NotesPanel title="Doubts" home={home} away={away} render={(club) => <DoubtList doubts={club.doubts} />} />
        </div>
      </div>
    </section>
  );
}

// One club's half of the pitch: four lines from its own goal to the halfway line.
function Half({ club, side }: { club: ClubLineup; side: "home" | "away" }) {
  return (
    <div className={`fx-half fx-${side}`}>
      {matchLines(club).map((line) => (
        <div key={line.position} className="fx-line" aria-label={`${club.name} ${line.position}`}>
          {line.players.map((player) => <PitchCard key={player.id} player={player} clubCode={club.shortName} />)}
        </div>
      ))}
    </div>
  );
}

// One starter as a fixed-size card: shirt, name, position and his chance of
// 60+ minutes, colored by how firm it is. Opens his player panel.
function PitchCard({ player, clubCode }: { player: LineupPlayer; clubCode: string }) {
  const openPlayer = useOpenPlayer();
  const classes = ["fx-player", `fx-${certainty(player.start)}`, player.mine ? "is-mine" : ""].join(" ").trim();
  return (
    <button type="button" className={classes} onClick={() => openPlayer(player.id)}
      title={`${player.name}: ${percent(player.start)} to play 60+ minutes${player.news ? `. ${player.news}` : ""}`}>
      <span className="fx-player-shirt"><ClubKit clubCode={clubCode} isGoalkeeper={player.position === "GK"} width={26} /></span>
      <span className="fx-player-name">{player.name}</span>
      <span className="fx-player-meta">
        <span className="pt-pos">{player.position}</span>
        <span className="fx-chance">{percent(player.start)}</span>
      </span>
      {player.mine && <span className="fx-player-mine" aria-label="Your player" />}
    </button>
  );
}

// What the chance colors mean, in one fixed line under the pitch.
function Legend() {
  return (
    <div className="fx-legend">
      <span><i className="fx-key fx-key-sure" aria-hidden="true" />80%+ to play 60 minutes</span>
      <span><i className="fx-key fx-key-likely" aria-hidden="true" />60 to 80%</span>
      <span><i className="fx-key fx-key-guess" aria-hidden="true" />Under 60%</span>
      <span><i className="fx-key fx-key-mine" aria-hidden="true" />Your player</span>
    </div>
  );
}

// A side panel with one column per club under a shared title.
function NotesPanel({ title, home, away, render }: { title: string; home: ClubLineup; away: ClubLineup; render: (club: ClubLineup) => React.ReactNode }) {
  return (
    <section className="fx-panel" aria-label={title}>
      <h3 className="fx-panel-title">{title}</h3>
      <div className="fx-panel-cols">
        {[home, away].map((club) => (
          <div key={club.teamId} className="fx-panel-col">
            <span className="ds-label">{club.shortName}</span>
            {render(club)}
          </div>
        ))}
      </div>
    </section>
  );
}

// The three likeliest outfield replacements, each one fixed line.
function BenchList({ club }: { club: ClubLineup }) {
  const slots = Array.from({ length: BENCH_SLOTS }, (_, index) => club.bench[index]);
  return (
    <ul className="fx-note-list">
      {slots.map((player, index) => player ? (
        <li key={player.id} className={player.mine ? "is-mine" : undefined} title={`${player.name}: ${percent(player.start)} to play 60+ minutes`}>
          <span className="fx-note-name"><PlayerLink id={player.id} name={player.name} /></span>
          <span className="fx-note-detail">{player.position} · {percent(player.start)}</span>
        </li>
      ) : <li key={`empty-${index}`} aria-hidden="true" />)}
    </ul>
  );
}

// Always DOUBT_LINES two-line slots, so sides with and without doubts line up.
function DoubtList({ doubts }: { doubts: LineupDoubt[] }) {
  const { shown, more } = doubtSlots(doubts);
  const lines = shown.map((doubt) => (
    <li key={doubt.id} className={doubt.mine ? "fx-doubt is-mine" : "fx-doubt"}
      title={`${doubt.name}: ${percent(doubt.start)} now, ${percent(doubt.fitStart)} if fit. ${doubt.news}`.trim()}>
      <span className="fx-note-name"><PlayerLink id={doubt.id} name={doubt.name} /></span>
      <span className="fx-doubt-line">
        {doubt.position} · <span className="ds-warn">{percent(doubt.start)}</span> now, {percent(doubt.fitStart)} if fit{doubt.news ? ` · ${doubt.news}` : ""}
      </span>
    </li>
  ));
  if (more) lines.push(<li key="more" className="fx-doubt fx-note-muted">and {more} more</li>);
  if (doubts.length === 0) lines.push(<li key="none" className="fx-doubt fx-note-muted">No flagged regulars</li>);
  while (lines.length < DOUBT_LINES) lines.push(<li key={`empty-${lines.length}`} className="fx-doubt" aria-hidden="true" />);
  return <ul className="fx-note-list">{lines}</ul>;
}

// Your players in the match, always MY_PLAYER_SLOTS rows: shirt, name, role
// and position, then his chance of 60+ minutes.
function MyPlayersList({ match }: { match: MatchLineup }) {
  const players = myPlayersIn(match);
  const fits = players.length <= MY_PLAYER_SLOTS;
  const shown = fits ? players : players.slice(0, MY_PLAYER_SLOTS - 1);
  const lines = shown.map((player) => (
    <li key={player.id} className={`fx-${certainty(player.start)}`}>
      <ClubKit clubCode={player.clubCode} isGoalkeeper={player.position === "GK"} width={20} />
      <PlayerLink id={player.id} name={player.name} />
      <span className="fx-mine-role">{player.role} · {player.clubCode} {player.position}</span>
      <span className="fx-chance">{percent(player.start)}</span>
    </li>
  ));
  if (!fits) lines.push(<li key="more" className="fx-note-muted">and {players.length - shown.length} more</li>);
  if (players.length === 0) lines.push(<li key="none" className="fx-note-muted">None of your players are in this match</li>);
  while (lines.length < MY_PLAYER_SLOTS) lines.push(<li key={`empty-${lines.length}`} aria-hidden="true" />);
  return <ul className="fx-mine-list">{lines}</ul>;
}
