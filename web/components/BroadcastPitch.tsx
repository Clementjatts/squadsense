"use client";

// The shared pitch, used by the Dashboard, the Planner, Live, the Review and
// a rival's team panel. The turf tilts back like a TV camera behind your
// goal, and each player stands on it as a fixed-size card: shirt, name,
// position, a value tag and a one-line note. Long names are cut short, so a
// card never changes size. The tag shows this week's xP unless the page
// gives another (the Review shows real points, Live shows points so far),
// and the captain's xP tag counts the armband, so the tags add up to the
// week's total. What a click does is up to the page.

import { armbandXp, formatXp } from "@/lib/format";
import { formation, pitchRows } from "@/lib/dashboard";
import { rowDepthScale } from "@/lib/pitchDepth";
import type { PitchPlayer } from "@/lib/types";
import { ClubKit } from "./ClubKit";

const SUB_LABELS = ["GK", "1st", "2nd", "3rd"];

interface BroadcastPitchProps {
  title: string;
  starters: number[];
  bench: number[];
  captain: number;
  viceCaptain: number; // takes the captain's double points if the captain doesn't play
  players: Record<string, PitchPlayer>; // your own players, or a rival's (TeamPanel)
  week: number;
  onPlayerClick: (playerId: number) => void;
  selectedId?: number | null; // Planner: the player being replaced
  incomingIds?: number[]; // Planner: players bought this week
  hint?: string; // a short line beside the title, e.g. "Click a player to replace him"
  headAction?: React.ReactNode; // a control in the header in place of the hint (Live: the Pitch / List switch)
  tagFor?: (playerId: number) => PlayerTag; // replaces the xP tag (Review: points scored)
  noteFor?: (playerId: number) => PitchNote | undefined; // the card's last line; his club when not given
  benchNote?: string; // replaces the note beside "Bench"
  captainMultiplier?: number; // 2 normally, 3 in a Triple Captain week
}

/**
 * What a player's tag says, and its color: green when he beat his forecast,
 * orange when he fell short. The Live page uses "live" for a match being
 * played and "waiting" for one not started yet.
 */
export interface PlayerTag {
  text: string;
  label: string; // the same for screen readers, e.g. "10 points"
  tone: "good" | "short" | "plain" | "live" | "waiting"; // plain: no forecast to compare with
}

/** The short line at the bottom of a player's card, e.g. "v BRE (A)" or "75% to play". */
export interface PitchNote {
  text: string;
  tone: "plain" | "good" | "warn";
}

export function BroadcastPitch(props: BroadcastPitchProps) {
  const { title, starters, bench, captain, viceCaptain, players, week, onPlayerClick, selectedId = null, incomingIds = [], hint, headAction, tagFor, noteFor, benchNote, captainMultiplier = 2 } = props;
  const stateOf = (id: number) => (id === selectedId ? "selected" : incomingIds.includes(id) ? "incoming" : undefined);
  const rows = pitchRows(starters, players);
  // Everything a card needs that doesn't change from player to player.
  const shared = { week, captainMultiplier, tagFor, noteFor, onClick: onPlayerClick };
  return (
    <section className="ds-card pt-card">
      <div className="ds-card-head">
        <h2 className="ds-title">
          {title}
          <span className="ds-title-meta">{formation(starters, players)}</span>
        </h2>
        {headAction ?? (hint && <span className="ds-head-note">{hint}</span>)}
      </div>
      <div className="pt-field">
        {/* Only the turf tilts back; the cards stand upright on top of it, so they stay easy to read and click. */}
        <div className="pt-turf" aria-hidden="true">
          <span className="pt-line pt-outline" />
          <span className="pt-line pt-halfway" />
          <span className="pt-line pt-circle" />
          <span className="pt-line pt-box pt-box-far" />
          <span className="pt-line pt-box pt-box-near" />
          <span className="pt-line pt-six pt-six-far" />
          <span className="pt-line pt-six pt-six-near" />
        </div>
        {rows.map((row, index) => (
          <div key={row.join("-")} className="pt-row" style={{ "--depth": rowDepthScale(index, rows.length) } as React.CSSProperties}>
            {row.map((id) => (
              <PlayerCard
                key={id}
                {...shared}
                player={players[id]}
                armband={id === captain ? "captain" : id === viceCaptain ? "vice" : undefined}
                state={stateOf(id)}
              />
            ))}
          </div>
        ))}
      </div>
      <div className="pt-bench">
        <div className="pt-bench-head">
          <span className="ds-label">Bench</span>
          <span className="ds-head-note">{benchNote ?? "Comes on in this order if a starter doesn't play"}</span>
        </div>
        <div className="pt-bench-row">
          {bench.map((id, index) => (
            <PlayerCard key={id} {...shared} player={players[id]} subLabel={SUB_LABELS[index]} state={stateOf(id)} />
          ))}
        </div>
      </div>
    </section>
  );
}

interface PlayerCardProps {
  player: PitchPlayer;
  week: number;
  armband?: "captain" | "vice";
  captainMultiplier: number;
  subLabel?: string;
  state?: "selected" | "incoming";
  tagFor?: (playerId: number) => PlayerTag;
  noteFor?: (playerId: number) => PitchNote | undefined;
  onClick: (playerId: number) => void;
}

// What the value tag shows: the page's own tag, or his xP (times the armband for the captain).
function cardTag(player: PitchPlayer, week: number, armband: PlayerCardProps["armband"], captainMultiplier: number, tagFor: PlayerCardProps["tagFor"]) {
  if (tagFor) {
    const tag = tagFor(player.id);
    return { text: tag.text, label: tag.label, tone: tag.tone, times: null };
  }
  const weekXp = player.xp[String(week)] ?? 0;
  if (armband === "captain") {
    const asCaptain = armbandXp(weekXp, captainMultiplier);
    return { text: asCaptain.text, label: asCaptain.label, tone: "xp", times: asCaptain.multiplier };
  }
  return { text: formatXp(weekXp), label: `${formatXp(weekXp)} expected points`, tone: "xp", times: null };
}

// One player: shirt, name, position and tag, and a note line, in a card that never changes size.
function PlayerCard({ player, week, armband, captainMultiplier, subLabel, state, tagFor, noteFor, onClick }: PlayerCardProps) {
  const tag = cardTag(player, week, armband, captainMultiplier, tagFor);
  const note = noteFor?.(player.id) ?? { text: player.team, tone: "plain" };
  const classes = ["pt-player"];
  if (subLabel) classes.push("pt-player-sub");
  if (state) classes.push(`pt-player-${state}`);
  if (armband === "captain") classes.push("pt-player-captain");
  const role = armband === "captain" ? ", captain" : armband === "vice" ? ", vice-captain" : "";
  return (
    <button
      type="button"
      className={classes.join(" ")}
      onClick={() => onClick(player.id)}
      aria-pressed={state === "selected" ? true : undefined}
      aria-label={`${player.name}, ${player.team}, ${tag.label}${role}${player.setPieces?.penalties === 1 ? ", takes penalties" : ""}, ${note.text}`}
    >
      <span className="pt-shirt">
        <ClubKit clubCode={player.team} isGoalkeeper={player.position === "GK"} width={34} />
        {player.setPieces?.penalties === 1 && <span className="pt-pen" title="First-choice penalty taker">P</span>}
      </span>
      <span className="pt-name">{player.name}</span>
      <span className="pt-meta">
        <span className="pt-pos">{player.position}</span>
        <span className={`pt-tag pt-tag-${tag.tone}`}>
          {tag.text}
          {tag.times && <span className="pt-times">{tag.times}</span>}
        </span>
      </span>
      <span className={`pt-note pt-note-${note.tone}`}>{note.text}</span>
      {armband && <span className={armband === "captain" ? "pt-armband" : "pt-armband pt-armband-vice"}>{armband === "captain" ? "C" : "V"}</span>}
      {subLabel && <span className="pt-order">{subLabel}</span>}
    </button>
  );
}
