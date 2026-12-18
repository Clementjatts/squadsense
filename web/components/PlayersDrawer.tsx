"use client";

// The Planner's Players drawer: one list that slides in from the right, in
// place of the old "Replace X" table, "Season top scorers" card and "Bring
// in X" table. It has three views:
// - replace: a player is picked to go out, so it lists who could come in
//   for him, with each one's gain and either Add or why he's blocked;
// - browse: every player ranked by season points, points per £m or xP, with
//   Bring in, which switches to the next view;
// - bring in: your players in his position, weakest first, each with Sell.
// The page isn't dimmed on a Mac, so the pitch stays clickable and a click
// on another player switches who you're replacing. Minimize shrinks it to a
// small card in the corner; phones get a full-height sheet.

import { AnimatePresence, motion } from "motion/react";
import { useEffect, useRef, useState } from "react";
import { ClubKit } from "./ClubKit";
import { PlayerLink } from "./PlayerPanel";
import { SegmentedControl } from "./SegmentedControl";
import { formatGain, formatPrice, formatXp } from "@/lib/format";
import { blockedReason, drawerRows, sellOptions, type DrawerRow } from "@/lib/playersDrawer";
import { hasSeasonPoints, type ScorerPosition, type ScorerSort } from "@/lib/topScorers";
import type { Player } from "@/lib/types";

const PAGE_SIZE = 15; // rows shown at first, and added by each "Show more"
const MAX_ROWS = 60;

const POSITION_OPTIONS: { value: ScorerPosition; label: string }[] = [
  { value: "ALL", label: "All" },
  { value: "GK", label: "GK" },
  { value: "DEF", label: "DEF" },
  { value: "MID", label: "MID" },
  { value: "FWD", label: "FWD" },
];

// What the drawer is showing. `fromBrowse` lets the bring-in view go back to the list.
export type DrawerView =
  | { kind: "replace"; outId: number }
  | { kind: "browse" }
  | { kind: "bringIn"; inId: number; fromBrowse: boolean };

interface PlayersDrawerProps {
  view: DrawerView;
  minimized: boolean;
  players: Record<string, Player>;
  squad: number[]; // the selected week's 15, after that week's planned moves
  bank: number; // money in the bank before this week's moves
  week: number;
  windowLength: number; // weeks in the plan, for the xP column
  onAdd: (outId: number, inId: number) => void;
  onBringIn: (inId: number) => void;
  onBack: () => void; // from bring-in back to the list
  onMinimize: (minimized: boolean) => void;
  onClose: () => void;
}

export function PlayersDrawer(props: PlayersDrawerProps) {
  const { view, minimized, onClose } = props;

  // Escape closes the drawer, unless the player panel is open on top of it (that closes first).
  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape" && !document.querySelector(".player-panel")) onClose();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <AnimatePresence initial={false} mode="wait">
      {minimized ? (
        <MinimizedCard key="min" {...props} />
      ) : (
        <motion.aside
          key="open"
          className="pd"
          aria-label="Players"
          initial={{ x: 48, opacity: 0 }}
          animate={{ x: 0, opacity: 1 }}
          exit={{ x: 48, opacity: 0 }}
          transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
        >
          {view.kind === "bringIn" ? (
            <BringInView key={`bring-${view.inId}`} {...props} view={view} />
          ) : (
            // A new player to replace, or switching to browse, starts the list afresh.
            <PlayerList key={view.kind === "replace" ? `replace-${view.outId}` : "browse"} {...props} />
          )}
        </motion.aside>
      )}
    </AnimatePresence>
  );
}

// The drawer's heading: a mono eyebrow, a shirt and name, and a short note, with minimize and close.
function DrawerHead({ eyebrow, player, note, onMinimize, onClose, onBack }: {
  eyebrow: string; player: Player | null; note: string; onMinimize: () => void; onClose: () => void; onBack?: () => void;
}) {
  // Focus the drawer's first button when it opens, so the keyboard starts there.
  const firstButton = useRef<HTMLButtonElement>(null);
  useEffect(() => firstButton.current?.focus({ preventScroll: true }), []);

  return (
    <div className="pd-head">
      <div className="pd-title">
        {onBack && (
          <button type="button" className="btn pd-icon" onClick={onBack} aria-label="Back to the list">
            ‹
          </button>
        )}
        <span className="pd-eyebrow">{eyebrow}</span>
        {player && <ClubKit clubCode={player.team} isGoalkeeper={player.position === "GK"} width={20} />}
        {player && <b className="pd-name">{player.name}</b>}
        <span className="pd-note">{note}</span>
      </div>
      <div className="pd-actions">
        <button ref={firstButton} type="button" className="btn pd-icon" onClick={onMinimize} aria-label="Minimize">
          –
        </button>
        <button type="button" className="btn pd-icon" onClick={onClose} aria-label="Close">
          ×
        </button>
      </div>
    </div>
  );
}

// The replace and browse views: tabs, sorts and the ranked rows.
function PlayerList({ view, players, squad, bank, week, windowLength, onAdd, onBringIn, onMinimize, onClose }: PlayersDrawerProps) {
  const outPlayer = view.kind === "replace" ? players[view.outId] : null;
  const [position, setPosition] = useState<ScorerPosition>("ALL");
  const [sort, setSort] = useState<ScorerSort>(outPlayer ? "xp" : "points");
  const [shown, setShown] = useState(PAGE_SIZE);

  const rows = drawerRows({ players, squad, bank, outId: outPlayer?.id ?? null, position, sort }).slice(0, MAX_ROWS);
  const visible = rows.slice(0, shown);
  const noPoints = !hasSeasonPoints(Object.values(players));

  // A new tab or sort starts again from the top of the list.
  function choosePosition(next: ScorerPosition) {
    setPosition(next);
    setShown(PAGE_SIZE);
  }
  function chooseSort(next: ScorerSort) {
    setSort(next);
    setShown(PAGE_SIZE);
  }

  return (
    <>
      <DrawerHead
        eyebrow={outPlayer ? "Replacing" : "Players"}
        player={outPlayer}
        note={outPlayer ? `${outPlayer.position} · up to ${formatPrice(bank + outPlayer.sellingPrice)}` : `Bring one in for GW${week}`}
        onMinimize={() => onMinimize(true)}
        onClose={onClose}
      />
      <div className="pd-toolbar">
        {/* Replacing keeps to his position, so the tabs only show while browsing. */}
        {!outPlayer && (
          <SegmentedControl label="Position" layoutGroup="pd-position" options={POSITION_OPTIONS} value={position} onChange={choosePosition} />
        )}
        <SegmentedControl
          label="Sort by"
          layoutGroup="pd-sort"
          options={[
            { value: "xp", label: `xP next ${windowLength}` },
            { value: "points", label: "Points" },
            { value: "value", label: "Pts/£m" },
          ]}
          value={sort}
          onChange={chooseSort}
        />
      </div>
      <div className="pd-body">
        {noPoints && <p className="muted pd-message">Season points arrive with the next sync.</p>}
        <table className="pd-table">
          <colgroup>
            <col className="pd-col-rank" />
            <col />
            <col className="pd-col-num" />
            <col className="pd-col-num pd-value" />
            <col className="pd-col-price" />
            <col className="pd-col-num pd-own" />
            <col className="pd-col-num" />
            {outPlayer && <col className="pd-col-num pd-gain" />}
            <col className="pd-col-action" />
          </colgroup>
          <thead>
            <tr>
              <th scope="col" className="right">#</th>
              <th scope="col">Player</th>
              <th scope="col" className="right">Pts</th>
              <th scope="col" className="right pd-value">Pts/£m</th>
              <th scope="col" className="right">Price</th>
              <th scope="col" className="right pd-own">Own</th>
              <th scope="col" className="right">xP<span className="pd-weeks"> {windowLength}w</span></th>
              {outPlayer && <th scope="col" className="right pd-gain">Gain</th>}
              <th scope="col"><span className="visually-hidden">Action</span></th>
            </tr>
          </thead>
          <tbody>
            {visible.map((row) => (
              <PlayerRow
                key={row.player.id}
                row={row}
                showGain={outPlayer !== null}
                onAdd={() => (outPlayer ? onAdd(outPlayer.id, row.player.id) : onBringIn(row.player.id))}
                addLabel={outPlayer ? "Add" : "Bring in"}
                week={week}
              />
            ))}
          </tbody>
        </table>
        {shown < rows.length && (
          <button type="button" className="btn pd-more" onClick={() => setShown(shown + PAGE_SIZE)}>
            Show {Math.min(PAGE_SIZE, rows.length - shown)} more
          </button>
        )}
      </div>
    </>
  );
}

// One player's row: shirt, name and club, the numbers, then Add (or Bring
// in), Yours, or the reason he can't come in, all in one fixed-width slot.
function PlayerRow({ row, showGain, onAdd, addLabel, week }: { row: DrawerRow; showGain: boolean; onAdd: () => void; addLabel: string; week: number }) {
  const { rank, player, points, pointsPerMillion, gain, action } = row;
  const rowClass = action.kind === "owned" ? "pd-owned" : action.kind === "blocked" ? "pd-blocked" : undefined;
  return (
    <tr className={rowClass}>
      <td className="right muted pd-rank">{rank}</td>
      <td>
        <span className="pd-player">
          <ClubKit clubCode={player.team} isGoalkeeper={player.position === "GK"} width={22} />
          <span className="pd-player-name">
            <PlayerLink id={player.id} name={player.name} />
          </span>
          <span className="muted pd-club">{player.team}</span>
        </span>
      </td>
      <td className="right pd-points">{points}</td>
      <td className="right muted pd-value">{pointsPerMillion.toFixed(1)}</td>
      <td className="right">{formatPrice(player.price)}</td>
      <td className="right muted pd-own">{player.ownership.toFixed(0)}%</td>
      <td className="right"><b>{formatXp(player.windowXp)}</b></td>
      {showGain && gain !== null && <td className={gain > 0 ? "right pd-gain pd-up" : "right pd-gain muted"}>{formatGain(gain)}</td>}
      <td className="right">
        {action.kind === "owned" && <span className="pd-slot pd-yours">Yours</span>}
        {action.kind === "blocked" && (
          <span className="pd-slot pd-reason" title={action.block.detail}>
            {action.block.label}
          </span>
        )}
        {action.kind === "add" && (
          <button type="button" className="btn pd-slot" onClick={onAdd} aria-label={`${addLabel} ${player.name} in GW${week}`}>
            {addLabel}
          </button>
        )}
      </td>
    </tr>
  );
}

// "Bring in X": your players in his position, weakest first, each with Sell.
function BringInView({ view, players, squad, bank, week, windowLength, onAdd, onBack, onMinimize, onClose }: PlayersDrawerProps & { view: { kind: "bringIn"; inId: number; fromBrowse: boolean } }) {
  const inPlayer = players[view.inId];
  const owned = squad.includes(inPlayer.id);
  return (
    <>
      <DrawerHead
        eyebrow="Bring in"
        player={inPlayer}
        note={`${inPlayer.position} · ${formatPrice(inPlayer.price)}`}
        onMinimize={() => onMinimize(true)}
        onClose={onClose}
        onBack={view.fromBrowse ? onBack : undefined}
      />
      <div className="pd-body">
        <p className="muted pd-message">
          {formatXp(inPlayer.windowXp)} xP over the next {windowLength} weeks.
          {owned ? ` He is already in your GW${week} squad.` : ` Pick who he replaces in GW${week}.`}
        </p>
        {!owned && (
          <table className="pd-table">
            <colgroup>
              <col />
              <col className="pd-col-sells" />
              <col className="pd-col-num" />
              <col className="pd-col-num" />
              <col className="pd-col-action" />
            </colgroup>
            <thead>
              <tr>
                <th scope="col">Your player</th>
                <th scope="col" className="right">Sells for</th>
                <th scope="col" className="right">xP<span className="pd-weeks"> {windowLength}w</span></th>
                <th scope="col" className="right">Gain</th>
                <th scope="col"><span className="visually-hidden">Sell</span></th>
              </tr>
            </thead>
            <tbody>
              {sellOptions(players, squad, inPlayer.id).map((id) => {
                const player = players[id];
                const block = blockedReason(players, squad, bank, id, inPlayer.id);
                const gain = inPlayer.windowXp - player.windowXp;
                return (
                  <tr key={id} className={block ? "pd-blocked" : undefined}>
                    <td>
                      <span className="pd-player">
                        <ClubKit clubCode={player.team} isGoalkeeper={player.position === "GK"} width={22} />
                        <span className="pd-player-name">
                          <PlayerLink id={player.id} name={player.name} />
                        </span>
                        <span className="muted pd-club">{player.team}</span>
                      </span>
                    </td>
                    <td className="right">{formatPrice(player.sellingPrice)}</td>
                    <td className="right"><b>{formatXp(player.windowXp)}</b></td>
                    <td className={gain > 0 ? "right pd-up" : "right muted"}>{formatGain(gain)}</td>
                    <td className="right">
                      {block ? (
                        <span className="pd-slot pd-reason" title={block.detail}>{block.label}</span>
                      ) : (
                        <button type="button" className="btn pd-slot" onClick={() => onAdd(id, inPlayer.id)} aria-label={`Sell ${player.name} for ${inPlayer.name}`}>
                          Sell
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>
    </>
  );
}

// The minimized drawer: who you're replacing (or bringing in) and the budget, with Open and Close.
function MinimizedCard({ view, players, bank, onMinimize, onClose }: PlayersDrawerProps) {
  const player = view.kind === "replace" ? players[view.outId] : view.kind === "bringIn" ? players[view.inId] : null;
  const eyebrow = view.kind === "replace" ? "Replacing" : view.kind === "bringIn" ? "Bring in" : "Players";
  const note = view.kind === "replace" && player ? `${player.position} · up to ${formatPrice(bank + player.sellingPrice)}` : null;
  return (
    <motion.div
      className="pd-min"
      role="region"
      aria-label="Players, minimized"
      initial={{ y: 24, opacity: 0 }}
      animate={{ y: 0, opacity: 1 }}
      exit={{ y: 24, opacity: 0 }}
      transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
    >
      <span className="pd-eyebrow">{eyebrow}</span>
      {player && <ClubKit clubCode={player.team} isGoalkeeper={player.position === "GK"} width={20} />}
      {player && <b className="pd-name">{player.name}</b>}
      {note && <span className="pd-note">{note}</span>}
      <button type="button" className="btn primary" onClick={() => onMinimize(false)}>
        Open list
      </button>
      <button type="button" className="btn pd-icon" onClick={onClose} aria-label="Close">
        ×
      </button>
    </motion.div>
  );
}
