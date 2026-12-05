// The Chips page's roadmap cards: one for each later chip half (each
// chip's week and why) and one per block of five weeks (the squad to aim
// for, against today's squad). Lists have a fixed number of slots, so
// every card in a row is the same height whatever it holds.

import { formatGain, formatPrice } from "@/lib/format";
import type { RoadmapHalf, RoadmapPick, RoadmapPlayer, RoadmapWindow } from "@/lib/types";

const POSITION_SHORT: Record<number, string> = { 1: "GK", 2: "DEF", 3: "MID", 4: "FWD" };

// "GW24, +3.1 xP" for the best other week, so you can see how close the call is.
function nextBestLine(pick: RoadmapPick): string | null {
  if (!pick.nextBest || pick.gain === null) return null;
  const gap = pick.gain - pick.nextBest.gain;
  return `Next best: GW${pick.nextBest.week} (${formatGain(pick.nextBest.gain)} xP, ${gap.toFixed(1)} less)`;
}

export function HalfCard({ half }: { half: RoadmapHalf }) {
  return (
    <section className="card">
      <div className="card-head">
        <h2>GW{half.start}-{half.stop} chips</h2>
        <span className="muted">{half.chipsLeft} left</span>
      </div>
      {half.picks.length === 0 && <p className="muted" style={{ margin: 0 }}>No chip adds points in the weeks the roadmap covers.</p>}
      <ul className="share-list roadmap-picks">
        {half.picks.map((pick) => (
          <li key={pick.chip}>
            <div className="roadmap-pick-head">
              <b className="roadmap-pick-name">{pick.label}</b>
              <span className={pick.source === "plan" ? "chip good" : "chip"}>GW{pick.week}{pick.source === "plan" ? ", in the plan" : ""}</span>
              <b className="num">{pick.gain === null ? "n/a" : `${formatGain(pick.gain)} xP`}</b>
            </div>
            <span className="muted">{pick.reason}</span>
            {nextBestLine(pick) && <span className="muted">{nextBestLine(pick)}</span>}
          </li>
        ))}
      </ul>
    </section>
  );
}

function PlayerLine({ player }: { player: RoadmapPlayer }) {
  return (
    <li className="roadmap-player">
      <span className="roadmap-name" title={player.name}>{player.name}</span>
      <span className="muted">{player.club} {POSITION_SHORT[player.position]}</span>
      <span className="num">{formatPrice(player.price)}</span>
      <span className="num">{player.xp.toFixed(1)}</span>
    </li>
  );
}

const PLAYERS_SHOWN = 6; // per side, so every window card stays a similar height

// Up to PLAYERS_SHOWN players and a line for the rest, padded with empty
// slots so both sides, and every card, keep the same height.
function PlayerList({ players }: { players: RoadmapPlayer[] }) {
  const hidden = players.length - PLAYERS_SHOWN;
  const empty = Math.max(0, PLAYERS_SHOWN - players.length);
  return (
    <ul className="share-list roadmap-list">
      {players.slice(0, PLAYERS_SHOWN).map((player) => <PlayerLine key={player.id} player={player} />)}
      {Array.from({ length: empty }, (_, index) => <li key={`empty-${index}`} className="roadmap-player empty" aria-hidden="true" />)}
      <li className="roadmap-more muted">{hidden > 0 ? `and ${hidden} more` : ""}</li>
    </ul>
  );
}

export function WindowCard({ window }: { window: RoadmapWindow }) {
  // Weakest of yours first on the left, strongest targets first on the right.
  const out = [...window.out].sort((a, b) => a.xp - b.xp);
  const into = [...window.in].sort((a, b) => b.xp - a.xp);
  const [first, last] = window.weeks;
  return (
    <section className="card roadmap-window">
      <div className="card-head">
        <h2>GW{first}-{last}</h2>
        <span className="muted roadmap-clubs" title={`Clubs to aim for: ${window.topClubs.join(", ")}`}>Aim for: {window.topClubs.join(", ")}</span>
      </div>
      <div className="roadmap-xp">
        <span><span className="muted">Today&apos;s squad</span><b className="num">{window.todayXp.toFixed(1)}</b></span>
        <span><span className="muted">Likely squad</span><b className="num">{window.projectedXp.toFixed(1)}</b></span>
        <span><span className="muted">Target</span><b className="num bc-accent">{window.targetXp.toFixed(1)}</b></span>
      </div>
      {window.in.length === 0 ? (
        <p className="muted" style={{ margin: 0 }}>Your squad is already the target for these weeks.</p>
      ) : (
        <div className="roadmap-moves">
          <div>
            <span className="muted">Out ({out.length})</span>
            <PlayerList players={out} />
          </div>
          <div>
            <span className="muted">In ({into.length})</span>
            <PlayerList players={into} />
          </div>
        </div>
      )}
    </section>
  );
}
