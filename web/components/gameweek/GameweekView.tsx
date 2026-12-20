"use client";

// The Gameweek page's layout. Live and the review are the same gameweek at
// two times, so the page shows:
//
// - one finished week, when the week /api/live answers for is the last one
//   whose points FPL has confirmed: the review with the live cards that still
//   matter (final scores, the top managers, the minutes-and-bonus list);
// - two tabs, "GW13 live" and "GW12 review", from a deadline until FPL
//   confirms the points of the week before. The address keeps #live or
//   #review; without one the page opens on live once a match has kicked
//   off (openingView in lib/gameweekView.ts).
//
// Every row's cards end on one line. The review's cards come from the
// server as ready-made nodes; the live ones refresh every minute.

import { useEffect, useState } from "react";
import { openingView, rankMoveLabel, shortRank, weekSummary } from "@/lib/gameweekView";
import { signedPoints } from "@/lib/topManagers";
import type { GameweekReview, Player } from "@/lib/types";
import { PlayerLink } from "../PlayerPanel";
import { ReviewPitch } from "../review/ReviewPitch";
import { SegmentedControl } from "../SegmentedControl";
import { MatchesCard, MyTeam, ScoreCard, SummaryCard, TopOwnershipCard, useLiveData, type LiveResponse } from "./LiveCards";

/** The finished week's cards, rendered on the server. */
export interface ReviewNodes {
  acrossFpl: React.ReactNode;
  decisions: React.ReactNode;
  expected: React.ReactNode;
  planVsYou: React.ReactNode;
  transfers: React.ReactNode;
  modelCheck: React.ReactNode;
  season: React.ReactNode;
}

interface Props {
  review: GameweekReview | null;
  players: Record<string, Player>; // the reviewed team's players, for its pitch
  nodes: ReviewNodes;
}

type Tab = "live" | "review";

export function GameweekView({ review, players, nodes }: Props) {
  const state = useLiveData();
  const [chosen, setChosen] = useState<Tab | null>(null);
  const [hash, setHash] = useState("");
  // The hash is only known in the browser, so read it after the first paint.
  useEffect(() => setHash(window.location.hash), []);

  if (state.kind === "loading") return <Message title="Gameweek" text="Loading live points..." />;
  const live = state.kind === "ready" ? state.data : null;
  const view = openingView({
    liveWeek: live?.gameweek ?? null,
    reviewWeek: review?.gameweek ?? null,
    anyKickedOff: (live?.fixtures ?? []).some((fixture) => fixture.status !== "waiting"),
    hash: chosen ? `#${chosen}` : hash,
  });
  if (!live && !review) {
    return <Message title="Gameweek" text={state.kind === "error" ? `Couldn't load live points: ${state.message}` : "Nothing to show yet."} />;
  }

  // Picks a tab and keeps it in the address, so a reload opens the same one.
  const choose = (tab: Tab) => {
    setChosen(tab);
    history.replaceState(null, "", `#${tab}`);
  };
  const showSwitch = live && review && view !== "finished";
  return (
    <>
      {showSwitch && (
        <div className="gw-switch">
          <SegmentedControl
            label="Which gameweek"
            layoutGroup="gameweek-tab"
            value={view as Tab}
            onChange={choose}
            options={[{ value: "live", label: `GW${live.gameweek} live` }, { value: "review", label: `GW${review.gameweek} review` }]}
          />
          <span className="ds-head-note">
            {view === "live" ? `GW${review.gameweek}'s points are final. Its review is in the other tab.` : `GW${live.gameweek} is being played. Live points are in the other tab.`}
          </span>
        </div>
      )}
      {!live && state.kind === "error" && <p className="gw-note">Live points couldn&apos;t load: {state.message}</p>}
      {view === "live" && live ? <LiveTab live={live} /> : review ? <ReviewTab review={review} players={players} nodes={nodes} live={view === "finished" ? live : null} /> : null}
      {nodes.season}
    </>
  );
}

// A card with one line, for loading and empty states.
function Message({ title, text }: { title: string; text: string }) {
  return (
    <section className="ds-card">
      <div className="ds-card-head"><h2 className="ds-title">{title}</h2></div>
      <p className="lv-message">{text}</p>
    </section>
  );
}

// The week being played: score beside summary, the team beside the matches,
// then the week across FPL beside the top managers.
function LiveTab({ live }: { live: LiveResponse }) {
  const top = live.top ?? [];
  return (
    <>
      <div className="ds-grid lv-grid-even">
        <ScoreCard data={live} />
        <SummaryCard data={live} />
      </div>
      <div className="ds-grid lv-grid-team">
        {live.mine ? <MyTeam mine={live.mine} gameweek={live.gameweek} /> : <Message title="Starting XI" text="Your team has no picks for this gameweek yet." />}
        <MatchesCard fixtures={live.fixtures} />
      </div>
      <div className={`ds-grid ${top.length > 0 ? "lv-grid-even" : "gw-grid-single"}`}>
        <LiveAcrossFpl live={live} />
        {top.length > 0 && <TopOwnershipCard tiers={top} />}
      </div>
    </>
  );
}

// A finished week. With `live` (the same week's live data) it also shows the
// list view, the final scores and the top managers.
function ReviewTab({ review, players, nodes, live }: { review: GameweekReview; players: Record<string, Player>; nodes: ReviewNodes; live: LiveResponse | null }) {
  const top = live?.top ?? [];
  if (!review.team) {
    return (
      <>
        <div className="bc-row bc-row-2">{nodes.decisions}{nodes.acrossFpl}</div>
        {nodes.modelCheck}
      </>
    );
  }
  return (
    <>
      <div className="ds-grid lv-grid-even">
        <FinalScoreCard review={review} live={live} />
        <WeekSummaryCard review={review} />
      </div>
      <div className="bc-row bc-row-wide">
        {live?.mine
          ? <MyTeam mine={live.mine} gameweek={live.gameweek} pitchView={(toggle) => <ReviewPitch review={review} players={players} headAction={toggle} />} />
          : <ReviewPitch review={review} players={players} />}
        {nodes.decisions}
      </div>
      {live ? (
        <>
          <div className={`ds-grid ${top.length > 0 ? "lv-grid-even" : "gw-grid-single"}`}>
            {nodes.acrossFpl}
            {top.length > 0 && <TopOwnershipCard tiers={top} />}
          </div>
          <div className="ds-grid lv-grid-even gw-matches-row">
            <MatchesCard fixtures={live.fixtures} />
            {nodes.expected}
          </div>
        </>
      ) : (
        <div className="bc-row bc-row-2">{nodes.acrossFpl}{nodes.expected}</div>
      )}
      <div className="bc-row bc-row-2">{nodes.planVsYou}{nodes.transfers}</div>
      {nodes.modelCheck}
    </>
  );
}

// The final score after hits, and how it compares: with the week's live data,
// against the top 5k's deadline lineups; without it, against the FPL average.
function FinalScoreCard({ review, live }: { review: GameweekReview; live: LiveResponse | null }) {
  const team = review.team!;
  const total = team.points - team.transferCost;
  const tier = (live?.top ?? []).find((candidate) => candidate.key === "5k") ?? live?.top?.[0];
  return (
    <section className="ds-card">
      <div className="ds-card-head">
        <h2 className="ds-title">Gameweek<span className="ds-title-meta">GW{review.gameweek}</span></h2>
        <span className="ds-head-note">Points final</span>
      </div>
      <div className="lv-score">
        <div className="lv-score-main">
          <div className="ds-giant">{total}<small>pts</small></div>
          <span className="lv-score-note">{team.transferCost > 0 ? `${team.points} before the ${team.transferCost}-point hit` : "No hits this week"}</span>
          <span className="lv-score-note">Bonus confirmed by FPL</span>
        </div>
        <div className="lv-score-side">
          {tier ? (
            <>
              <span className="ds-label">{tier.label} average</span>
              <span className="lv-place">{tier.average.toFixed(0)}<small>pts</small></span>
              <span className="lv-score-note lv-score-gap">
                <b className={toneClass(total - tier.average)}>{signedPoints(total - tier.average)}</b>
                <span>against them</span>
              </span>
              <span className="lv-score-note">From their deadline lineups</span>
            </>
          ) : (
            <>
              <span className="ds-label">Against the FPL average</span>
              <span className={`lv-place ${review.average === null ? "" : toneClass(total - review.average)}`}>
                {review.average === null ? "-" : signedPoints(total - review.average)}<small>pts</small>
              </span>
            </>
          )}
        </div>
      </div>
    </section>
  );
}

// Mint above zero, orange below.
function toneClass(gap: number): string {
  return gap > 0 ? "bc-accent" : gap < 0 ? "ds-warn" : "";
}

// How your eleven did: minutes, forecasts, subs, bench, and your rank.
function WeekSummaryCard({ review }: { review: GameweekReview }) {
  const team = review.team!;
  const summary = weekSummary(team);
  const facts: { label: string; value: React.ReactNode }[] = [
    { label: "Played 60+ minutes", value: `${summary.played} of ${summary.starters}` },
    { label: "Under 60 minutes", value: summary.underSixty },
    { label: "Didn't play", value: summary.missed },
    { label: "Beat their forecast", value: summary.withForecast > 0 ? `${summary.beatForecast} of ${summary.withForecast}` : "No forecast" },
    { label: "Automatic subs", value: summary.autoSubs ?? "-" },
    { label: summary.benchCounted ? "Bench (Bench Boost)" : "Left on the bench", value: summary.benchCounted ? "Counted" : `${summary.benchPoints} pts` },
    { label: "Rank move", value: rankMoveLabel(team.previousRank, team.overallRank) ?? "First week" },
    { label: "Overall rank", value: shortRank(team.overallRank) },
  ];
  return (
    <section className="ds-card">
      <div className="ds-card-head">
        <h2 className="ds-title">Week summary</h2>
        <span className="ds-head-note">Your eleven, after automatic subs</span>
      </div>
      <dl className="lv-facts">
        {facts.map((fact) => (
          <div key={fact.label} className="lv-fact"><dt>{fact.label}</dt><dd>{fact.value}</dd></div>
        ))}
      </dl>
    </section>
  );
}

// The week across FPL while it's played: the average, highest, most captained and top scorers so far.
function LiveAcrossFpl({ live }: { live: LiveResponse }) {
  const across = live.acrossFpl;
  return (
    <section className="card gw-across">
      <div className="card-head"><h2>Across FPL so far</h2></div>
      <div className="summary-grid">
        <div><span className="muted">Highest score</span><b className="num">{live.fplWeek?.highest || "Not out yet"}</b></div>
        <div><span className="muted">Average</span><b className="num">{live.fplWeek?.average || "Not out yet"}</b></div>
        <div><span className="muted">Most captained</span><b>{across?.mostCaptained ? <PlayerLink id={across.mostCaptained.id} name={across.mostCaptained.name} /> : "-"}</b></div>
      </div>
      <span className="muted review-top-title">Top scorers so far</span>
      {(across?.topPlayers ?? []).length === 0 ? (
        <p className="muted" style={{ margin: 0 }}>No points scored yet.</p>
      ) : (
        <ol className="review-top-list">
          {across!.topPlayers.map((line, index) => (
            <li key={line.id} className="review-top-row">
              <span className="muted num">{index + 1}</span>
              <span className="share-name"><PlayerLink id={line.id} name={line.name} /></span>
              <span className="muted">{line.team}</span>
              <b className="num">{line.points}</b>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
