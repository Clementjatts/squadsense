// The Deadline room's four cards: moves to make, news, tonight's prices and
// the lineup check. Each card has a header, a body with room for the same
// number of fixed-height rows (it scrolls inside when there are more), and a
// one-line footer, so the cards in a row always end on one line and long
// text never moves anything. The lists come from lib/deadlineRoom.ts.

import Link from "next/link";
import type { ReactNode } from "react";
import { MadeMoveButton } from "@/components/MadeMoveButton";
import { formatDeadline, formatXp } from "@/lib/format";
import type { BenchLine, DoubtLine, MoveLine, NewsLine, PriceLine } from "@/lib/deadlineRoom";
import type { Player } from "@/lib/types";

type Players = Record<string, Player>;
type Tone = "accent" | "warn" | "info" | "plain";

const TAG_CLASS: Record<Tone, string> = { accent: "bc-tag", warn: "bc-tag bc-tag-warn", info: "bc-tag bc-tag-info", plain: "bc-tag dr-tag-plain" };

/** "Saka ARS", or the id when the snapshot doesn't have him. */
function nameAndClub(players: Players, id: number): ReactNode {
  const player = players[String(id)];
  if (!player) return `#${id}`;
  return (
    <>
      {player.name} <span className="muted">{player.team}</span>
    </>
  );
}

/** The frame every card shares: title and count, a fixed body, and a one-line footer. */
function RoomCard({ title, count, footer, children }: { title: string; count: string; footer: ReactNode; children: ReactNode }) {
  return (
    <section className="bc-card dr-card" aria-label={title}>
      <div className="dr-head">
        <span className="bc-title-small">{title}</span>
        <span className="bc-eyebrow nowrap">{count}</span>
      </div>
      <div className="dr-body">{children}</div>
      <div className="dr-foot bc-one-line">{footer}</div>
    </section>
  );
}

/** One fixed-height row: a tag on the left, two lines of text, and an optional slot on the right. */
function Row({ tag, tone, title, detail, side, hint }: { tag: string; tone: Tone; title: ReactNode; detail: ReactNode; side?: ReactNode; hint?: string }) {
  return (
    <div className="dr-row" title={hint}>
      <span className="dr-tag-slot">
        <span className={TAG_CLASS[tone]}>{tag}</span>
      </span>
      <span className="dr-text">
        <b>{title}</b>
        <span className="dr-detail">{detail}</span>
      </span>
      <span className="dr-side">{side}</span>
    </div>
  );
}

function Empty({ children }: { children: ReactNode }) {
  return <p className="dr-empty">{children}</p>;
}

const MOVE_TONES: Record<NonNullable<MoveLine["tag"]>, Tone> = { FIRM: "accent", "CLOSE CALL": "info", "MAKE NOW": "warn", "YOUR PICK": "plain", DONE: "plain" };

/** The Planner's moves for the coming week, each with its tag and a "Done on FPL" button. */
export function MovesCard({ lines, players, gameweek, marked, markError }: { lines: MoveLine[]; players: Players; gameweek: number; marked: Set<number>; markError: string | null }) {
  const left = lines.filter((line) => !line.done && !marked.has(line.out)).length;
  return (
    <RoomCard
      title="MOVES TO MAKE"
      count={lines.length === 0 ? "NONE" : `${left} LEFT`}
      footer={<>Captain, vice and chip are on the <Link href="/planner" className="bc-accent">Planner</Link> · <Link href="/plan" className="bc-accent">why these moves</Link></>}
    >
      {lines.length === 0 && <Empty>No transfers this week. Roll the free transfer.</Empty>}
      {lines.map((line) => (
        <Row
          key={`${line.out}-${line.in}`}
          tag={line.tag ?? "PLAN"}
          tone={line.tag ? MOVE_TONES[line.tag] : "plain"}
          title={nameAndClub(players, line.in)}
          detail={<>for {nameAndClub(players, line.out)}{line.note ? ` · ${line.note}` : ""}</>}
          hint={line.note ?? undefined}
          side={line.done ? <span className="muted nowrap">In your squad</span> : <MadeMoveButton gameweek={gameweek} out={line.out} into={line.in} marked={marked.has(line.out)} compact />}
        />
      ))}
      {markError && <p className="bc-warn dr-error">{markError}</p>}
    </RoomCard>
  );
}

/** "75%", or OUT for a player FPL gives no chance. */
function chanceTag(chance: number | null): string {
  if (chance === null) return "NEWS";
  return chance === 0 ? "OUT" : `${chance}%`;
}

/** What moved in the plan since the brief email, for the News card's footer. */
function briefNote(brief: { saved: boolean; changes: string[] } | undefined): ReactNode {
  if (!brief || !brief.saved) return <span className="muted">The plan brief email goes out about a day before the deadline.</span>;
  if (brief.changes.length === 0) return <span className="muted">The plan hasn&apos;t changed since the brief email.</span>;
  return <span className="bc-warn" title={brief.changes.join("; ")}>Changed since the brief email: {brief.changes.join("; ")}.</span>;
}

/** Injury, illness and ban news on the team you'll field, newest first. */
export function NewsCard({ lines, players, brief }: { lines: NewsLine[]; players: Players; brief?: { saved: boolean; changes: string[] } }) {
  const fresh = lines.filter((line) => line.isNew).length;
  return (
    <RoomCard title="NEWS" count={fresh > 0 ? `${fresh} NEW` : `${lines.length}`} footer={briefNote(brief)}>
      {lines.length === 0 && <Empty>No injury or ban news on the team you&apos;ll field.</Empty>}
      {lines.map((line) => (
        <Row
          key={line.playerId}
          tag={chanceTag(line.chance)}
          tone={line.chance === null || line.chance >= 75 ? "info" : "warn"}
          title={nameAndClub(players, line.playerId)}
          detail={line.news}
          hint={line.news}
          side={line.isNew ? <span className="bc-tag">NEW</span> : line.addedAt ? <span className="muted nowrap">{formatDeadline(line.addedAt)}</span> : null}
        />
      ))}
    </RoomCard>
  );
}

/** Players this week's moves buy or sell whose price is likely to change at 00:00. */
export function PricesCard({ lines, players, beforeDeadline }: { lines: PriceLine[]; players: Players; beforeDeadline: boolean }) {
  return (
    <RoomCard
      title="TONIGHT'S PRICES"
      count={beforeDeadline ? `${lines.length}` : "AFTER DEADLINE"}
      footer={<>FPL&apos;s own predictor, the same as the TONIGHT tag on <Link href="/prices" className="bc-accent">Price Watch</Link></>}
    >
      {!beforeDeadline && <Empty>The deadline comes before tonight&apos;s price change, so it can&apos;t change what this week&apos;s moves cost.</Empty>}
      {beforeDeadline && lines.length === 0 && <Empty>Nobody you&apos;re buying or selling is likely to change price tonight.</Empty>}
      {beforeDeadline &&
        lines.map((line) => (
          <Row
            key={line.playerId}
            tag={line.direction > 0 ? "RISE" : "FALL"}
            tone={line.direction > 0 ? "accent" : "warn"}
            title={nameAndClub(players, line.playerId)}
            detail={line.advice}
            hint={line.advice}
            side={<span className="muted nowrap">{line.role === "buying" ? "Buying" : "Selling"}</span>}
          />
        ))}
    </RoomCard>
  );
}

/** Doubtful starters with who'd come on for each, then the bench in FPL's order. */
export function LineupCheckCard({ doubts, bench, players, benchBoost }: { doubts: DoubtLine[]; bench: BenchLine[]; players: Players; benchBoost: boolean }) {
  const name = (id: number | null) => (id === null ? "nobody" : players[String(id)]?.name ?? `#${id}`);
  const problems = doubts.length + bench.filter((line) => line.warning).length;
  return (
    <RoomCard
      title="LINEUP CHECK"
      count={problems === 0 ? "ALL CLEAR" : `${problems} TO CHECK`}
      footer={<>Change the eleven or bench order on the <Link href="/planner" className="bc-accent">Planner</Link>, then set it on FPL</>}
    >
      <h3 className="dr-label">
        <span>Doubtful starters</span>
        <span className="num">{doubts.length}</span>
      </h3>
      {doubts.length === 0 && <Empty>Every starter is fit as far as FPL knows.</Empty>}
      {doubts.map((line) => (
        <Row
          key={line.playerId}
          tag={chanceTag(line.chance)}
          tone="warn"
          title={nameAndClub(players, line.playerId)}
          detail={`If he doesn't play, ${name(line.cover)} comes on`}
        />
      ))}
      <h3 className="dr-label">
        <span>{benchBoost ? "Bench (Bench Boost: all four play)" : "Bench order"}</span>
        <span className="num">{bench.length}</span>
      </h3>
      {bench.map((line) => (
        <Row
          key={line.playerId}
          tag={line.slot}
          tone={line.warning ? "warn" : "plain"}
          title={nameAndClub(players, line.playerId)}
          detail={line.warning ?? (benchBoost ? "Plays this week" : "Fit")}
          side={<span className="nowrap"><b>{formatXp(line.xp)}</b> <span className="muted">xP</span></span>}
        />
      ))}
    </RoomCard>
  );
}
