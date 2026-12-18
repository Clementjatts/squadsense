"use client";

// The Live page body. Asks /api/live for fresh numbers every minute while
// the tab is open. Two rows of two cards that end on one line: your live
// score beside a summary of where your players stand, then your team on
// the shared pitch (or as a list) beside this week's matches. Once the
// week's top managers have been read, a full-width card follows with the
// players whose ownership in the top 1k and 5k differs most from yours.

import { useEffect, useState } from "react";
import { liveNote, liveTag, type LivePitch, type LivePitchLine } from "@/lib/livePitch";
import { kickoffLabel, listSections, liveSummary } from "@/lib/liveSummary";
import { signedPoints, type TopOwnershipLine } from "@/lib/topManagers";
import { BroadcastPitch } from "./BroadcastPitch";
import { ClubKit } from "./ClubKit";
import { PlayerLink, useOpenPlayer } from "./PlayerPanel";
import { SegmentedControl } from "./SegmentedControl";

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

type Mine = { points: number; hits: number; lineup: LiveLine[]; subs: { out: number; in: number }[]; playersLeft: number; pitch?: LivePitch }; // no pitch in answers from before 5 December 2026

interface LiveFixtureRow {
  id: number;
  home: string;
  away: string;
  homeScore: number | null;
  awayScore: number | null;
  minutes: number;
  kickoff?: string | null;
  status: "done" | "playing" | "waiting";
}

// One top-manager tier live: its average score so far and the players whose ownership differs most from yours.
interface LiveTop {
  key: "1k" | "5k";
  label: string;
  teams: number;
  average: number; // before automatic subs, after the tier's average hits
  ownership: (TopOwnershipLine & { name: string })[];
}

interface LiveResponse {
  gameweek: number;
  fetchedAt: string;
  fplWeek?: { average: number; highest: number } | null; // FPL's average and highest score so far, once FPL publishes them
  mine: Mine | null;
  top?: LiveTop[]; // empty until this week's top managers have been read; missing from answers before 18 December 2026
  fixtures: LiveFixtureRow[];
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

export function LiveView() {
  const state = useLiveData();
  if (state.kind !== "ready") {
    return (
      <section className="ds-card">
        <div className="ds-card-head"><h2 className="ds-title">Live gameweek</h2></div>
        <p className="lv-message">{state.kind === "loading" ? "Loading live points..." : `Couldn't load live points: ${state.message}`}</p>
      </section>
    );
  }
  const { data } = state;
  const top = data.top ?? [];
  return (
    <>
      <div className="ds-grid lv-grid-even">
        <ScoreCard data={data} />
        <SummaryCard data={data} />
      </div>
      <div className="ds-grid lv-grid-team">
        {data.mine ? <MyTeam mine={data.mine} gameweek={data.gameweek} /> : (
          <section className="ds-card">
            <div className="ds-card-head"><h2 className="ds-title">Starting XI</h2></div>
            <p className="lv-message">Your team has no picks for this gameweek yet.</p>
          </section>
        )}
        <MatchesCard fixtures={data.fixtures} />
      </div>
      {top.length > 0 && <TopOwnershipCard tiers={top} />}
    </>
  );
}

// Formats a fetch time as "00:12" in UK time.
function updatedAt(fetchedAt: string): string {
  return new Date(fetchedAt).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/London" });
}

// The live score after hits, with the top 5k's live average and your gap to it on the right.
function ScoreCard({ data }: { data: LiveResponse }) {
  const mine = data.mine;
  const tier = (data.top ?? []).find((candidate) => candidate.key === "5k") ?? data.top?.[0];
  const finished = data.fixtures.filter((fixture) => fixture.status === "done").length;
  return (
    <section className="ds-card">
      <div className="ds-card-head">
        <h2 className="ds-title">Live gameweek<span className="ds-title-meta">GW{data.gameweek}</span></h2>
        <span className="ds-head-note">Updated {updatedAt(data.fetchedAt)}, every minute</span>
      </div>
      <div className="lv-score">
        <div className="lv-score-main">
          <div className="ds-giant">{mine ? mine.points - mine.hits : "-"}<small>pts</small></div>
          <span className="lv-score-note"><span className="lv-dot" aria-hidden="true" />Provisional bonus included</span>
          <span className="lv-score-note">{mine && mine.hits > 0 ? `${mine.points} before the ${mine.hits}-point hit` : "No hits this week"}</span>
        </div>
        <div className="lv-score-side">
          {tier && mine ? (
            <>
              <span className="ds-label">{tier.label} average</span>
              <span className="lv-place">{tier.average.toFixed(0)}<small>pts</small></span>
              <span className="lv-score-note lv-score-gap">
                <b className={mine.points - mine.hits > tier.average ? "bc-accent" : mine.points - mine.hits < tier.average ? "ds-warn" : undefined}>
                  {signedPoints(mine.points - mine.hits - tier.average)}
                </b>
                <span>against them so far</span>
              </span>
              <span className="lv-score-note">From their deadline lineups</span>
            </>
          ) : (
            <>
              <span className="ds-label">Matches finished</span>
              <span className="lv-place">{finished}<small>of {data.fixtures.length}</small></span>
            </>
          )}
        </div>
      </div>
    </section>
  );
}

// Where the players who count stand, the captain and bench in points, and FPL's own figures for the week.
function SummaryCard({ data }: { data: LiveResponse }) {
  const summary = data.mine?.pitch ? liveSummary(data.mine.pitch) : null;
  const finished = data.fixtures.filter((fixture) => fixture.status === "done").length;
  const captain = summary?.captain;
  const facts: { label: string; value: React.ReactNode; accent?: boolean }[] = [
    { label: "Playing now", value: summary ? `${summary.playing} of ${summary.counted}` : "-", accent: (summary?.playing ?? 0) > 0 },
    { label: "Finished", value: summary ? summary.finished : "-" },
    { label: "Still to play", value: summary ? summary.waiting : "-" },
    { label: "Matches finished", value: `${finished} of ${data.fixtures.length}` },
    {
      label: captain?.isVice ? "Vice-captain" : "Captain",
      value: captain ? <><span className="lv-fact-name">{captain.name}</span>{captain.points}<span className="lv-times">×{captain.multiplier}</span></> : "-",
    },
    { label: data.mine?.pitch?.benchCounts ? "Bench (Bench Boost)" : "Left on the bench", value: summary ? (data.mine?.pitch?.benchCounts ? "Counted" : `${summary.benchPoints} pts`) : "-" },
    { label: "FPL average", value: data.fplWeek ? data.fplWeek.average : "Not out yet" },
    { label: "FPL highest", value: data.fplWeek?.highest ? data.fplWeek.highest : "Not out yet" },
  ];
  return (
    <section className="ds-card">
      <div className="ds-card-head">
        <h2 className="ds-title">Live summary</h2>
        <span className="ds-head-note">Players who count, after automatic subs</span>
      </div>
      <dl className="lv-facts">
        {facts.map((fact) => (
          <div key={fact.label} className="lv-fact">
            <dt>{fact.label}</dt>
            <dd className={fact.accent ? "bc-accent" : undefined}>{fact.value}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

// The bonus a player has so far: confirmed bonus as "+3", a guess from BPS
// as "+3?", both when a double gameweek has one match confirmed and one
// still going. Empty when he has none.
function bonusLabel(line: LivePitchLine): string {
  const parts: string[] = [];
  if (line.confirmedBonus > 0) parts.push(`+${line.confirmedBonus}`);
  if (line.provisionalBonus > 0) parts.push(`+${line.provisionalBonus}?`);
  return parts.join(" ");
}

const STATUS_LABELS = { done: "Finished", playing: "Playing", waiting: "Not started" };
const FULL_MATCH_MINUTES = 90;

type TeamView = "pitch" | "list";

// Your team, on the pitch by default, or as the list with minutes and bonus.
function MyTeam({ mine, gameweek }: { mine: Mine; gameweek: number }) {
  const [view, setView] = useState<TeamView>("pitch");
  const toggle = (
    <SegmentedControl
      label="How to show your team"
      layoutGroup="live-team-view"
      options={[{ value: "pitch", label: "Pitch" }, { value: "list", label: "List" }]}
      value={view}
      onChange={setView}
    />
  );
  if (!mine.pitch) {
    // An answer from before the pitch was added: a page left open over a deploy.
    return (
      <section className="ds-card">
        <div className="ds-card-head"><h2 className="ds-title">Starting XI</h2></div>
        <p className="lv-message">Reload the page to see your team.</p>
      </section>
    );
  }
  return view === "pitch"
    ? <LivePitchCard pitch={mine.pitch} gameweek={gameweek} toggle={toggle} />
    : <LiveTeamList pitch={mine.pitch} subs={mine.subs} gameweek={gameweek} toggle={toggle} />;
}

// The note beside "Bench": what the bench is doing this week.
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
function LivePitchCard({ pitch, gameweek, toggle }: { pitch: LivePitch; gameweek: number; toggle: React.ReactNode }) {
  const openPlayer = useOpenPlayer();
  const subbedOn = Object.entries(pitch.lines).filter(([, line]) => line.subbedOn).map(([id]) => Number(id));
  return (
    <BroadcastPitch
      title="Starting XI"
      headAction={toggle}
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

// Your team as a list: the starters in blocks by position, then the bench,
// each block with the points it has added. Every player is a fixed 56 px
// row: shirt, name, club and position, match status, a minutes bar, bonus
// and points. Clicking a row opens his details.
function LiveTeamList({ pitch, subs, gameweek, toggle }: { pitch: LivePitch; subs: Mine["subs"]; gameweek: number; toggle: React.ReactNode }) {
  const openPlayer = useOpenPlayer();
  const name = (id: number) => pitch.players[String(id)]?.name ?? `#${id}`;
  return (
    <section className="ds-card">
      <div className="ds-card-head">
        <h2 className="ds-title">Starting XI<span className="ds-title-meta">GW{gameweek}</span></h2>
        {toggle}
      </div>
      <div className="lv-team-list">
        {listSections(pitch).map((section) => (
          <div key={section.key} className={`lv-block${section.key === "bench" ? " lv-block-bench" : ""}`}>
            <div className="lv-block-head">
              <span className="ds-label">{section.label}</span>
              <span className="lv-block-points">
                {section.key === "bench" && !pitch.benchCounts ? benchNote(pitch) : `${section.points} pts`}
              </span>
            </div>
            {section.ids.map((id, index) => (
              <TeamListRow
                key={id}
                player={pitch.players[String(id)]}
                line={pitch.lines[String(id)]}
                armband={id === pitch.captain ? "C" : id === pitch.viceCaptain ? "V" : null}
                order={section.key === "bench" && !pitch.lines[String(id)]?.subbedOff ? ["GK", "1st", "2nd", "3rd"][index] : null}
                onOpen={openPlayer}
              />
            ))}
          </div>
        ))}
      </div>
      {subs.length > 0 && (
        <p className="lv-foot">Automatic subs: {subs.map((sub) => `${name(sub.in)} for ${name(sub.out)}`).join(", ")}.</p>
      )}
    </section>
  );
}

interface TeamListRowProps {
  player: LivePitch["players"][string];
  line: LivePitchLine;
  armband: "C" | "V" | null;
  order: string | null; // the bench order, for bench players
  onOpen: (playerId: number) => void;
}

// One player in the list view. Points are what he has added for you
// (captains doubled); an uncounted bench player shows his own points dimmed.
function TeamListRow({ player, line, armband, order, onOpen }: TeamListRowProps) {
  const counted = line.multiplier > 0;
  const points = line.points * Math.max(1, line.multiplier);
  const minutesShare = Math.min(1, line.minutes / FULL_MATCH_MINUTES);
  const bonus = bonusLabel(line);
  const rowClasses = ["lv-player", `lv-player-${line.status}`];
  if (!counted) rowClasses.push("lv-player-uncounted");
  if (line.subbedOn) rowClasses.push("lv-player-subbed");
  return (
    <button type="button" className={rowClasses.join(" ")} onClick={() => onOpen(player.id)}>
      <span className="lv-player-shirt">
        <ClubKit clubCode={player.team} isGoalkeeper={player.position === "GK"} width={30} />
        {armband && <span className={`lv-armband${armband === "V" ? " lv-armband-vice" : ""}`}>{armband}</span>}
      </span>
      <span className="lv-player-id">
        <span className="lv-player-name">{player.name}</span>
        <span className="lv-player-meta">
          {player.team} {player.position}
          {order && <span className="lv-player-tag">{order}</span>}
          {line.subbedOn && <span className="lv-player-tag lv-player-tag-on">Came on</span>}
          {line.subbedOff && <span className="lv-player-tag">Subbed off</span>}
        </span>
      </span>
      <span className={`lv-player-status lv-status-${line.status}`}>
        {line.status === "playing" && <span className="lv-dot" aria-hidden="true" />}
        {STATUS_LABELS[line.status]}
        {line.status !== "waiting" && <span className="lv-status-minutes">{line.minutes}&apos;</span>}
      </span>
      <span className="lv-minutes" aria-label={`${line.minutes} minutes`}>
        <span className="lv-minutes-track"><span className="lv-minutes-fill" style={{ width: `${minutesShare * 100}%` }} /></span>
        <span className="lv-minutes-text">{line.minutes}&apos;</span>
      </span>
      <span className="lv-player-bonus" aria-label={bonus ? `bonus ${bonus}` : "no bonus"}>{bonus}</span>
      <span className="lv-player-points">
        {line.status === "waiting" ? "-" : points}
        {line.multiplier > 1 && <small>×{line.multiplier}</small>}
      </span>
    </button>
  );
}

// The status pill at the end of a match row: minutes while it's on, FT once it's over, the kick-off before.
function MatchStatus({ fixture }: { fixture: LiveFixtureRow }) {
  if (fixture.status === "playing") return <span className="ds-status ds-status-accent lv-match-status">{fixture.minutes}&apos;</span>;
  if (fixture.status === "done") return <span className="ds-status lv-match-status">FT</span>;
  return <span className="lv-match-status lv-kickoff">{kickoffLabel(fixture.kickoff) || "TBC"}</span>;
}

// This week's matches with scores, each a fixed 52 px row with both clubs' shirts.
function MatchesCard({ fixtures }: { fixtures: LiveFixtureRow[] }) {
  const playing = fixtures.filter((fixture) => fixture.status === "playing").length;
  const finished = fixtures.filter((fixture) => fixture.status === "done").length;
  return (
    <section className="ds-card lv-matches">
      <div className="ds-card-head">
        <h2 className="ds-title">Matches</h2>
        {playing > 0
          ? <span className="ds-status ds-status-accent"><span className="lv-dot" aria-hidden="true" />{playing} live</span>
          : <span className="ds-head-note">{finished} of {fixtures.length} finished</span>}
      </div>
      <ul className="lv-match-list">
        {fixtures.map((fixture) => (
          <li key={fixture.id} className={`lv-match${fixture.status === "playing" ? " lv-match-live" : ""}`}>
            <span className="lv-club lv-club-home"><ClubKit clubCode={fixture.home} width={24} />{fixture.home}</span>
            <b className="lv-match-score">{fixture.status === "waiting" ? "v" : `${fixture.homeScore ?? 0}-${fixture.awayScore ?? 0}`}</b>
            <span className="lv-club"><ClubKit clubCode={fixture.away} width={24} />{fixture.away}</span>
            <MatchStatus fixture={fixture} />
          </li>
        ))}
      </ul>
    </section>
  );
}

// Formats an effective ownership as a percentage, so 1.4 reads "140%".
function percent(value: number): string {
  return `${Math.round(value * 100)}%`;
}

// The players that matter most against the top managers right now, one
// column per tier: their effective ownership at the deadline against
// yours after automatic subs, and what each has gained or cost you so far.
function TopOwnershipCard({ tiers }: { tiers: LiveTop[] }) {
  return (
    <section className="ds-card lv-eo-card">
      <div className="ds-card-head">
        <h2 className="ds-title">Against the top managers</h2>
        <a className="ds-head-link" href="/top">Top managers</a>
      </div>
      <div className="lv-eo-tiers">
        {tiers.map((tier) => (
          <div key={tier.key} className="lv-eo-tier">
            <div className="lv-eo lv-row-head" aria-hidden="true">
              <span>{tier.label}</span>
              <span>Them</span>
              <span>You</span>
              <span>So far</span>
            </div>
            {tier.ownership.length === 0 ? (
              <p className="lv-message">Your lineup matches theirs.</p>
            ) : (
              <ul className="lv-rows lv-eo-list">
                {tier.ownership.map((line) => (
                  <li key={line.element} className="lv-eo">
                    <span className="lv-team-name"><PlayerLink id={line.element} name={line.name} /></span>
                    <span className="lv-num lv-muted">{percent(line.eo)}</span>
                    <span className="lv-num">{percent(line.mine)}</span>
                    <b className={`lv-num ${line.swing > 0 ? "bc-accent" : line.swing < 0 ? "ds-warn" : "lv-muted"}`}>{signedPoints(line.swing)}</b>
                  </li>
                ))}
              </ul>
            )}
          </div>
        ))}
      </div>
      <p className="lv-foot">Captains count twice and Triple Captains three times. A player they own more than you costs you ground every time he scores.</p>
    </section>
  );
}
