"use client";

// The Live page body. Asks /api/live for fresh numbers every minute while
// the tab is open, and shows your team on the pitch (or as a list), the
// fixtures and live league tables.

import { SegmentedControl } from "./SegmentedControl";
import { useEffect, useState } from "react";
import type { OwnershipLine } from "@/lib/live";
import { liveNote, liveTag, type LivePitch } from "@/lib/livePitch";
import { BroadcastPitch } from "./BroadcastPitch";
import { PageHero } from "./PageHero";
import { PlayerLink, useOpenPlayer } from "./PlayerPanel";

const REFRESH_MS = 60_000;

interface LiveLine {
  element: number;
  multiplier: number;
  subbedOn: boolean;
  points: number;
  provisionalBonus: number;
  confirmedBonus: number;
  minutes: number;
  status: "done" | "playing" | "waiting";
}

interface LiveResponse {
  gameweek: number;
  fetchedAt: string;
  mine: { points: number; hits: number; lineup: LiveLine[]; subs: { out: number; in: number }[]; playersLeft: number; pitch: LivePitch } | null;
  leagues: {
    id: number;
    name: string;
    kind: "full" | "sample"; // a big league only has its sample: its leaders and the teams around you
    size: number;
    groups: LeagueGroupLive[];
  }[];
  fixtures: { id: number; home: string; away: string; homeScore: number | null; awayScore: number | null; minutes: number; status: string }[];
}

// One part of a league with its own live table and ownership list: everyone, "Top 10" or "Around you".
interface LeagueGroupLive {
  key: "all" | "top" | "around";
  label: string;
  rows: { entry: number; teamName: string; live: number; total: number; chip: string | null; playersLeft: number }[];
  ownership: (OwnershipLine & { name: string })[];
}

type LoadState = { kind: "loading" } | { kind: "error"; message: string } | { kind: "ready"; data: LiveResponse };

// Fetches /api/live now and then every REFRESH_MS. A failed refresh keeps
// the last good numbers on screen and shows the error.
function useLiveData(): LoadState {
  const [state, setState] = useState<LoadState>({ kind: "loading" });
  useEffect(() => {
    let cancelled = false;
    async function load() {
      try {
        const response = await fetch("/api/live", { cache: "no-store" });
        const body = await response.json();
        if (!response.ok) throw new Error(body.error ?? `Request failed with status ${response.status}`);
        if (!cancelled) setState({ kind: "ready", data: body as LiveResponse });
      } catch (error) {
        if (!cancelled) setState((previous) => (previous.kind === "ready" ? previous : { kind: "error", message: (error as Error).message }));
      }
    }
    load();
    const timer = setInterval(load, REFRESH_MS);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, []);
  return state;
}

export function LiveView({ names }: { names: Record<string, { name: string; team: string }> }) {
  const state = useLiveData();
  if (state.kind !== "ready") {
    return (
      <>
        <PageHero eyebrow="LIVE" title="LIVE GAMEWEEK" subtitle="Points as the matches happen, refreshed every minute." />
        <section className="card">
          <p className="muted" style={{ margin: 0 }}>{state.kind === "loading" ? "Loading live points..." : `Couldn't load live points: ${state.message}`}</p>
        </section>
      </>
    );
  }
  const { data } = state;
  const played = data.fixtures.filter((fixture) => fixture.status === "done").length;
  return (
    <>
      <PageHero
        eyebrow={`GW${data.gameweek} · UPDATED ${new Date(data.fetchedAt).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })}`}
        title="LIVE GAMEWEEK"
        subtitle="Points as the matches happen, with provisional bonus and automatic subs worked out the way FPL will."
        figures={[
          { label: data.mine && data.mine.hits > 0 ? `Live points (-${data.mine.hits} hits)` : "Live points", value: data.mine ? data.mine.points : "-", accent: true },
          { label: "Starters still to finish", value: data.mine ? data.mine.playersLeft : "-" },
          { label: "Matches finished", value: `${played} / ${data.fixtures.length}` },
        ]}
      />
      <div className="row">
        {/* Your players beside the league tables: about the same length, so both end together. */}
        <div className="col-wide live-team-col" style={{ flex: "1.3 1 600px" }}>
          {data.mine ? <MyTeam mine={data.mine} gameweek={data.gameweek} names={names} /> : (
            <section className="card"><p className="muted" style={{ margin: 0 }}>Your team has no picks for this gameweek yet.</p></section>
          )}
        </div>
        {data.leagues.length > 0 && (
          <div className="col-narrow" style={{ flex: "1 1 400px" }}>
            <LiveLeagues leagues={data.leagues} />
          </div>
        )}
      </div>
      {/* The matches get their own full-width row, in two columns. */}
      <FixtureList fixtures={data.fixtures} />
    </>
  );
}

// The BONUS cell: confirmed bonus as "+3", a guess from BPS as "+3?", both
// when a double gameweek has one match confirmed and one still going.
function bonusLabel(line: LiveLine): string {
  const parts: string[] = [];
  if (line.confirmedBonus > 0) parts.push(`+${line.confirmedBonus}`);
  if (line.provisionalBonus > 0) parts.push(`+${line.provisionalBonus}?`);
  return parts.length > 0 ? parts.join(" ") : "-";
}

const STATUS_LABELS = { done: "Finished", playing: "Playing", waiting: "Not started" };

type TeamView = "pitch" | "list";

// Your team, on the pitch by default, or as the list with minutes and bonus.
function MyTeam({ mine, gameweek, names }: { mine: NonNullable<LiveResponse["mine"]>; gameweek: number; names: Record<string, { name: string; team: string }> }) {
  const [view, setView] = useState<TeamView>("pitch");
  return (
    <>
      <SegmentedControl
        label="How to show your team"
        layoutGroup="live-team-view"
        options={[{ value: "pitch", label: "Pitch" }, { value: "list", label: "List" }]}
        value={view}
        onChange={setView}
      />
      {/* Older API answers (a page left open over a deploy) have no pitch, so they keep the list. */}
      {view === "pitch" && mine.pitch ? <LivePitchCard pitch={mine.pitch} gameweek={gameweek} /> : <MyLineup mine={mine} names={names} />}
    </>
  );
}

// The note beside "Substitutes": what the bench is doing this week.
function benchNote(pitch: LivePitch): string {
  if (pitch.benchCounts) return "Bench Boost: these points count";
  const made = Object.values(pitch.lines).filter((line) => line.subbedOn).length;
  if (made === 1) return "1 automatic sub made";
  if (made > 1) return `${made} automatic subs made`;
  return "Come on if a starter gets no minutes";
}

// Your live team on the shared pitch. Each tag is what the player has earned
// you so far: green while his match is on, a dash before kick-off. A sub who
// came on glows green in the slot of the starter he replaced.
function LivePitchCard({ pitch, gameweek }: { pitch: LivePitch; gameweek: number }) {
  const openPlayer = useOpenPlayer();
  const subbedOn = Object.entries(pitch.lines).filter(([, line]) => line.subbedOn).map(([id]) => Number(id));
  return (
    <BroadcastPitch
      title={`YOUR TEAM IN GW${gameweek}`}
      hint="Green tags are playing now"
      starters={pitch.starters}
      bench={pitch.bench}
      captain={pitch.captain}
      viceCaptain={pitch.viceCaptain}
      players={pitch.players}
      week={gameweek}
      incomingIds={subbedOn}
      tagFor={(id) => liveTag(pitch.lines[String(id)])}
      noteFor={(id) => liveNote(pitch.lines[String(id)])}
      benchNote={benchNote(pitch)}
      onPlayerClick={openPlayer}
    />
  );
}

// Your counted players, in a fixed-height row each, with subs marked.
function MyLineup({ mine, names }: { mine: NonNullable<LiveResponse["mine"]>; names: Record<string, { name: string; team: string }> }) {
  const name = (id: number) => names[String(id)]?.name ?? `#${id}`;
  return (
    <section className="bc-card bc-table-card">
      <div className="table-wrap">
        <table className="bc-table live-table">
          <colgroup>
            <col />
            <col style={{ width: 120 }} />
            <col style={{ width: 70 }} />
            <col style={{ width: 90 }} />
            <col style={{ width: 80 }} />
          </colgroup>
          <thead>
            <tr>
              <th scope="col">PLAYER</th>
              <th scope="col">STATUS</th>
              <th scope="col" className="right">MINS</th>
              <th scope="col" className="right">BONUS</th>
              <th scope="col" className="right">POINTS</th>
            </tr>
          </thead>
          <tbody>
            {mine.lineup.map((line) => (
              <tr key={line.element}>
                <td className="bc-cell-name">
                  <PlayerLink id={line.element} name={name(line.element)} />
                  {line.multiplier > 1 && <span className="bc-set-tag">{line.multiplier === 3 ? "TC" : "C"}</span>}
                  {line.subbedOn && <span className="bc-set-tag">SUB</span>}
                </td>
                <td className={line.status === "playing" ? "bc-accent" : "muted"}>{STATUS_LABELS[line.status]}</td>
                <td className="right bc-cell-num">{line.minutes}</td>
                <td className="right bc-cell-num muted">{bonusLabel(line)}</td>
                <td className="right bc-cell-num bc-cell-strong">{line.points * line.multiplier}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {mine.subs.length > 0 && (
        <p className="bc-note" style={{ padding: "0 16px 14px" }}>
          Automatic subs: {mine.subs.map((sub) => `${name(sub.in)} for ${name(sub.out)}`).join(", ")}.
        </p>
      )}
    </section>
  );
}

// Live mini-league tables, one league at a time.
function LiveLeagues({ leagues }: { leagues: LiveResponse["leagues"] }) {
  const [leagueId, setLeagueId] = useState(leagues[0].id);
  const [groupKey, setGroupKey] = useState<LeagueGroupLive["key"]>("top");
  const league = leagues.find((candidate) => candidate.id === leagueId) ?? leagues[0];
  // A big league shows one of its groups at a time; a small league has just the one.
  const group = league.groups.find((candidate) => candidate.key === groupKey) ?? league.groups[0];
  return (
    <section className="card">
      <div className="card-head">
        <h2>Live tables</h2>
        {leagues.length > 1 ? (
          <select className="bc-select" aria-label="League" value={league.id} onChange={(event) => setLeagueId(Number(event.target.value))}>
            {leagues.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
          </select>
        ) : (
          <span className="muted">{league.name}</span>
        )}
      </div>
      {league.kind === "sample" && (
        <div className="live-sample">
          {league.groups.length > 1 && (
            <SegmentedControl
              label="Compare with"
              options={league.groups.map((item) => ({ value: item.key, label: item.label }))}
              value={group.key}
              onChange={setGroupKey}
              layoutGroup="live-group"
            />
          )}
          <p className="muted small" style={{ margin: 0 }}>
            A sample of this league&apos;s {league.size.toLocaleString("en-GB")} teams: its top 10 and the teams just above and below you.
          </p>
        </div>
      )}
      <div className="live-row live-row-head muted" aria-hidden="true">
        <span>#</span>
        <span>Team</span>
        <span>Left</span>
        <span>Live</span>
        <span>Total</span>
      </div>
      <ol className="share-list">
        {group.rows.map((row, index) => (
          <li key={row.entry} className="live-row">
            <span className="muted num">{index + 1}</span>
            <span className="share-name">{row.teamName}</span>
            <span className="num muted" title="Starters whose matches haven't finished">{row.playersLeft}</span>
            <span className="num muted">+{row.live}</span>
            <b className="num">{row.total}</b>
          </li>
        ))}
      </ol>
      {group.ownership.length > 0 && <OwnershipList lines={group.ownership} />}
    </section>
  );
}

// Formats an effective ownership as a percentage, so 1.4 reads "140%".
function percent(value: number): string {
  return `${Math.round(value * 100)}%`;
}

// The players that matter most in this league right now: effective
// ownership among your rivals against yours, and what each has gained or
// cost you so far. "Net" is positive when you own him more than they do.
function OwnershipList({ lines }: { lines: (OwnershipLine & { name: string })[] }) {
  return (
    <div className="live-eo">
      <h3 className="live-eo-title">Effective ownership</h3>
      <p className="muted small" style={{ margin: 0 }}>
        Captains count twice. A player your rivals own more than you costs you ground every time he scores.
      </p>
      <div className="live-eo-row live-row-head muted" aria-hidden="true">
        <span>Player</span>
        <span>Rivals</span>
        <span>You</span>
        <span>So far</span>
      </div>
      <ul className="share-list">
        {lines.map((line) => (
          <li key={line.element} className="live-eo-row">
            <span className="share-name"><PlayerLink id={line.element} name={line.name} /></span>
            <span className="num muted">{percent(line.eo)}</span>
            <span className="num">{percent(line.mine)}</span>
            <b className={`num ${line.swing > 0 ? "bc-accent" : line.swing < 0 ? "bc-warn" : "muted"}`}>
              {line.swing > 0 ? "+" : ""}{line.swing.toFixed(1)}
            </b>
          </li>
        ))}
      </ul>
    </div>
  );
}

// This week's matches with scores.
function FixtureList({ fixtures }: { fixtures: LiveResponse["fixtures"] }) {
  return (
    <section className="card live-matches">
      <div className="card-head"><h2>Matches</h2></div>
      <ul className="share-list">
        {fixtures.map((fixture) => (
          <li key={fixture.id} className="live-fixture">
            <span>{fixture.home}</span>
            <b className="num">{fixture.homeScore ?? "-"} : {fixture.awayScore ?? "-"}</b>
            <span>{fixture.away}</span>
            <span className={fixture.status === "playing" ? "bc-accent" : "muted"}>
              {fixture.status === "playing" ? `${fixture.minutes}'` : fixture.status === "done" ? "FT" : ""}
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}
