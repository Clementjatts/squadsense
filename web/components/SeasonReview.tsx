// "Season so far" on the Gameweek page: totals for every finished week since
// your team started, a slot for each of the 38 gameweeks (your points, with
// the FPL average marked), and a table with rank, bench points and captain choice.
// Server-rendered; nothing here is interactive.

import { formatXp } from "@/lib/format";
import type { SeasonReview as SeasonData, SeasonWeek } from "@/lib/types";

export function SeasonReview({ season }: { season: SeasonData }) {
  if (season.weeks.length === 0) return null;
  return (
    <>
      <div className="bc-section-head">
        <span className="bc-section-slash" aria-hidden="true" />
        <div>
          <h2 className="bc-section-title">Season so far</h2>
          <p className="bc-note">Every finished week since your team started</p>
        </div>
      </div>
      <SeasonTotals season={season} />
      <PointsChart weeks={season.weeks} />
      <SeasonTable weeks={season.weeks} />
    </>
  );
}

// Four headline tiles, plus how the saved forecasts compare with what happened.
function SeasonTotals({ season }: { season: SeasonData }) {
  const { totals, weeks } = season;
  const first = weeks[0];
  const last = weeks[weeks.length - 1];
  const rankMove = first.overallRank - last.overallRank;
  return (
    <section className="card">
      <div className="summary-grid season-totals">
        <div>
          <span className="muted">Points (after hits)</span>
          <b className="num">{totals.points}</b>
        </div>
        <div>
          <span className="muted">Weeks above average</span>
          <b className="num">{totals.aboveAverage} of {totals.weeks}</b>
        </div>
        <div>
          <span className="muted">Left on the bench</span>
          <b className="num">{totals.benchPoints}</b>
        </div>
        <div>
          <span className="muted">Captain right</span>
          <b className="num">{totals.captainWeeks === 0 ? "-" : `${totals.captainRight} of ${totals.captainWeeks}`}</b>
        </div>
      </div>
      <p className="muted" style={{ margin: 0 }}>
        Overall rank {last.overallRank.toLocaleString("en-GB")}
        {weeks.length > 1 && (
          <> ({rankMove >= 0 ? "up" : "down"} {Math.abs(rankMove).toLocaleString("en-GB")} since GW{first.gameweek})</>
        )}
        . Hits cost {totals.transferCost}. A different captain in your eleven would have added {totals.captainLost} points.
        {totals.transferNet !== undefined && <> In their own weeks, your transfers scored {totals.transferNet >= 0 ? `${totals.transferNet} more` : `${-totals.transferNet} fewer`} than the players sold.</>}
        {totals.planWeeks ? <> You made the plan&apos;s moves in {totals.planFollowed} of {totals.planWeeks} week{totals.planWeeks === 1 ? "" : "s"}.</> : null}
        {totals.forecastWeeks > 0 && (
          <> In the {totals.forecastWeeks} week{totals.forecastWeeks === 1 ? "" : "s"} with a saved forecast, the model expected{" "}
            {formatXp(totals.forecastPredicted)} and you scored {totals.forecastActual}.</>
        )}
      </p>
    </section>
  );
}

const SEASON_WEEKS = 38;

// A slot for every gameweek of the season: your bar where a week is
// finished, an empty slot otherwise, so the chart fills in left to right
// instead of one bar sitting alone in a corner.
function seasonSlots(weeks: SeasonWeek[]): { gameweek: number; week: SeasonWeek | null }[] {
  const byWeek = new Map(weeks.map((week) => [week.gameweek, week]));
  return Array.from({ length: SEASON_WEEKS }, (_, index) => ({ gameweek: index + 1, week: byWeek.get(index + 1) ?? null }));
}

// One bar per week, scaled to the season's best week, with a tick at the FPL average.
function PointsChart({ weeks }: { weeks: SeasonWeek[] }) {
  const top = Math.max(...weeks.map((week) => Math.max(week.points, week.average ?? 0)), 1);
  const percent = (value: number) => `${Math.max(0, (value / top) * 100)}%`;
  return (
    <section className="card">
      <div className="card-head">
        <h2>Points each week</h2>
        <span className="muted">Line marks the FPL average</span>
      </div>
      <div className="season-chart" role="img" aria-label={weeks.map((week) => `GW${week.gameweek} ${week.points} points, average ${week.average ?? "unknown"}`).join("; ")}>
        {seasonSlots(weeks).map(({ gameweek, week }) => (
          <div key={gameweek} className={week ? "season-chart-col" : "season-chart-col season-chart-empty"}>
            <span className="season-chart-value num">{week ? week.points : ""}</span>
            <div className="season-chart-track">
              {week && <div className={week.average !== null && week.points > week.average ? "season-chart-bar above" : "season-chart-bar"} style={{ height: percent(week.points) }} />}
              {week?.average != null && <div className="season-chart-average" style={{ bottom: percent(week.average) }} />}
            </div>
            <span className="season-chart-label">{gameweek}</span>
          </div>
        ))}
      </div>
    </section>
  );
}

// Every week in a row: points against average and forecast, rank, bench,
// captain, what that week's transfers gained, and whether you made the plan's moves.
function SeasonTable({ weeks }: { weeks: SeasonWeek[] }) {
  return (
    <section className="bc-card bc-table-card">
      <div className="table-wrap">
        <table className="bc-table review-table season-table">
          <thead>
            <tr>
              <th scope="col">GW</th>
              <th scope="col" className="right">POINTS</th>
              <th scope="col" className="right">AVERAGE</th>
              <th scope="col" className="right">FORECAST</th>
              <th scope="col" className="right">RANK</th>
              <th scope="col" className="right">BENCH</th>
              <th scope="col" className="right">CAPTAIN LOST</th>
              <th scope="col" className="right">TRANSFERS</th>
              <th scope="col" className="right">PLAN</th>
            </tr>
          </thead>
          <tbody>
            {[...weeks].reverse().map((week) => (
              <tr key={week.gameweek}>
                <td className="bc-cell-num">GW{week.gameweek}</td>
                <td className="right bc-cell-num bc-cell-strong">
                  {week.points}
                  {week.transferCost > 0 && <span className="bc-warn small"> (-{week.transferCost})</span>}
                </td>
                <td className="right bc-cell-num muted">{week.average ?? "-"}</td>
                <td className="right bc-cell-num muted">{week.predicted === null ? "-" : formatXp(week.predicted)}</td>
                <td className="right bc-cell-num">{week.overallRank.toLocaleString("en-GB")}</td>
                <td className="right bc-cell-num">{week.benchPoints}</td>
                <td className={`right bc-cell-num ${week.captainLost ? "bc-warn" : "muted"}`}>
                  {week.captainLost === null ? "-" : week.captainLost === 0 ? "0" : `-${week.captainLost}`}
                </td>
                <td className={`right bc-cell-num ${!week.transferNet ? "muted" : week.transferNet > 0 ? "bc-accent" : "bc-warn"}`}>
                  {week.transferNet === undefined ? "-" : week.transferNet > 0 ? `+${week.transferNet}` : week.transferNet}
                </td>
                <td className="right muted">{week.followedPlan == null ? "-" : week.followedPlan ? "Followed" : "Changed"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
