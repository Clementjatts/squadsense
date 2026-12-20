// The Gameweek page's review checks on your decisions and on the model: the plan's
// first week against what you did, every transfer this season scored on
// real points, and the model's xP against real points across all players.
// Server-rendered; player names open the detail panel.

import { PlayerLink } from "@/components/PlayerPanel";
import { formatXp } from "@/lib/format";
import { bandGap } from "@/lib/reviewChecks";
import type { ModelCheck, PlanCheck, Snapshot, TransferLine } from "@/lib/types";

const CHIP_NAMES: Record<string, string> = { bboost: "Bench Boost", "3xc": "Triple Captain", freehit: "Free Hit", wildcard: "Wildcard" };

// A signed whole number for a points gap: "+4", "−3" or "0".
export function signed(value: number): string {
  if (value === 0) return "0";
  return `${value > 0 ? "+" : "−"}${Math.abs(value)}`;
}

function useName(snapshot: Snapshot) {
  return (id: number) => snapshot.players[String(id)]?.name ?? `#${id}`;
}

// The plan's moves, captain and chip next to yours, and what following it would have added.
export function PlanVsYou({ check, captainId, gameweek, snapshot }: { check: PlanCheck | null | undefined; captainId: number; gameweek: number; snapshot: Snapshot }) {
  const name = useName(snapshot);
  if (!check) {
    return (
      <section className="card">
        <div className="card-head"><h2>The plan against you</h2></div>
        <p className="muted" style={{ margin: 0 }}>No plan was saved before the GW{gameweek} deadline, so there&apos;s nothing to compare.</p>
      </section>
    );
  }
  const planGain = check.pointsGap > 0;
  return (
    <section className="card">
      <div className="card-head">
        <h2>The plan against you</h2>
        <span className="muted">What the Planner showed at the GW{gameweek} deadline</span>
      </div>
      <div className="review-plan-verdict">
        <b className={`review-decision-verdict review-tone-${check.pointsGap === 0 ? "plain" : planGain ? "short" : "good"}`}>{signed(-check.pointsGap)}</b>
        <span>
          {check.pointsGap === 0
            ? "Your choices scored the same as the plan's."
            : planGain
              ? `Following the plan's moves and captain would have added ${check.pointsGap}.`
              : `Your own choices beat the plan by ${-check.pointsGap}.`}
        </span>
      </div>
      <dl className="review-plan-list">
        <div>
          <dt className="muted">Transfers</dt>
          <dd>
            {check.followedMoves ? "You made the plan's moves" : check.planMoves.length === 0 ? "The plan said roll the transfer" : (
              <>Plan: {check.planMoves.map((move, index) => (
                <span key={`${move.out}-${move.in}`}>{index > 0 && ", "}<PlayerLink id={move.out} name={name(move.out)} /> out, <PlayerLink id={move.in} name={name(move.in)} /> in</span>
              ))}</>
            )}
            <span className="muted"> (plan {signed(check.planMovesNet)}, yours {signed(check.yourMovesNet)})</span>
          </dd>
        </div>
        <div>
          <dt className="muted">Captain</dt>
          <dd>
            {check.planCaptain === null ? "No captain in the plan" : check.planCaptain.playerId === captainId ? "You captained the plan's pick" : (
              <>Plan: <PlayerLink id={check.planCaptain.playerId} name={name(check.planCaptain.playerId)} /> ({check.planCaptain.points})</>
            )}
            {check.captainGap !== 0 && <span className="muted"> ({signed(-check.captainGap)} for your pick)</span>}
          </dd>
        </div>
        <div>
          <dt className="muted">Chip</dt>
          <dd>
            {check.planChip === check.chip
              ? (check.chip ? `You both played ${CHIP_NAMES[check.chip] ?? check.chip}` : "Neither played a chip")
              : `Plan: ${check.planChip ? CHIP_NAMES[check.planChip] ?? check.planChip : "no chip"}. You: ${check.chip ? CHIP_NAMES[check.chip] ?? check.chip : "no chip"}`}
            <span className="muted"> (not scored)</span>
          </dd>
        </div>
      </dl>
    </section>
  );
}

// Every transfer since your team started, newest first, scored against the player sold.
export function SeasonTransfers({ transfers, snapshot }: { transfers: TransferLine[] | undefined; snapshot: Snapshot }) {
  const name = useName(snapshot);
  const lines = [...(transfers ?? [])].reverse();
  const total = lines.filter((line) => !line.freeHit).reduce((sum, line) => sum + line.sinceNet, 0);
  return (
    <section className="card">
      <div className="card-head">
        <h2>Your transfers</h2>
        <span className="muted">Points the player bought scored minus the player sold, while you kept him</span>
      </div>
      {lines.length === 0 ? (
        <p className="muted" style={{ margin: 0 }}>No transfers yet. Each one shows here once its gameweek is over.</p>
      ) : (
        <>
          <ul className="review-transfer-list">
            {lines.map((line) => (
              <li key={`${line.gameweek}-${line.out}-${line.in}`} className="review-transfer-row">
                <span className="muted num">GW{line.gameweek}</span>
                <span className="share-name">
                  <PlayerLink id={line.in} name={name(line.in)} /> <span className="muted">for</span> <PlayerLink id={line.out} name={name(line.out)} />
                </span>
                <span className="muted small">{line.freeHit ? "Free Hit week" : `${line.weeks} wk${line.weeks === 1 ? "" : "s"}`}</span>
                <b className={`num review-tone-${line.sinceNet > 0 ? "good" : line.sinceNet < 0 ? "short" : "plain"}`}>{signed(line.sinceNet)}</b>
              </li>
            ))}
          </ul>
          <p className="muted" style={{ margin: 0 }}>
            Altogether {signed(total)}, not counting Free Hit weeks or hits. A transfer stops counting once you sell the player again.
          </p>
        </>
      )}
    </section>
  );
}

// The model's xP against real points for every player in the game, by xP band and by position.
export function ModelCheckCard({ check }: { check: ModelCheck | null | undefined }) {
  if (!check) return null;
  const widest = Math.max(1, ...check.bands.map((band) => Math.max(band.xp, band.points)), ...check.positions.map((row) => Math.max(row.xp, row.points)));
  const weekList = check.weeks.map((week) => `GW${week}`).join(", ");
  return (
    <section className="card">
      <div className="card-head">
        <h2>How the model did</h2>
        <span className="muted">Every player, {weekList}: {check.playerWeeks.toLocaleString("en-GB")} player-weeks</span>
      </div>
      <p className="model-check-legend muted">
        <span><span className="model-check-key model-check-xp" aria-hidden="true" /> Average xP</span>
        <span><span className="model-check-key model-check-points" aria-hidden="true" /> Average points</span>
        <span>Right: points minus xP</span>
      </p>
      <div className="model-check-grid">
        <ModelRows title="By expected points" rows={check.bands.map((band) => ({ ...band, key: band.label, label: `${band.label} xP` }))} widest={widest} />
        <ModelRows title="By position, 2+ xP" rows={check.positions.map((row) => ({ ...row, key: row.position, label: row.position }))} widest={widest} />
      </div>
      {check.versusFpl && (
        <p className="muted" style={{ margin: 0 }}>
          Average miss per player, {check.versusFpl.count.toLocaleString("en-GB")} player-weeks: ours{" "}
          <b className="num">{check.versusFpl.ours.toFixed(2)}</b>, FPL&apos;s own xP <b className="num">{check.versusFpl.fpl.toFixed(2)}</b>,
          half and half <b className="num">{check.versusFpl.blend.toFixed(2)}</b>. Lower is better.
        </p>
      )}
      <p className="muted" style={{ margin: 0 }}>
        {check.weeks.length < 6
          ? `${check.weeks.length} week${check.weeks.length === 1 ? "" : "s"} is too few to act on. A gap that holds for six weeks or more is worth fixing in the model.`
          : "A gap that holds across these weeks is worth fixing in the model."}
      </p>
    </section>
  );
}

interface ModelRow { key: string; label: string; count: number; xp: number; points: number }

// One table of paired bars: the model's average xP above, the real average points below.
function ModelRows({ title, rows, widest }: { title: string; rows: ModelRow[]; widest: number }) {
  return (
    <div>
      <span className="muted review-top-title">{title}</span>
      <ul className="model-check-rows">
        {rows.map((row) => {
          const gap = bandGap({ label: row.label, count: row.count, xp: row.xp, points: row.points });
          return (
            <li key={row.key} className="model-check-row">
              <span className="model-check-label">{row.label}<span className="muted small"> {row.count.toLocaleString("en-GB")}</span></span>
              <span className="model-check-bars" aria-label={`${row.label}: expected ${formatXp(row.xp)}, scored ${row.points.toFixed(1)}`}>
                <span className="model-check-bar model-check-xp" style={{ width: `${(row.xp / widest) * 100}%` }} />
                <span className="model-check-bar model-check-points" style={{ width: `${(row.points / widest) * 100}%` }} />
              </span>
              <b className={`num review-tone-${gap === null || Math.abs(gap) < 0.3 ? "plain" : gap > 0 ? "good" : "short"}`}>{gap === null ? "-" : signed(gap)}</b>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
