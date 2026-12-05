"use client";

// "Season top scorers": the Planner's list of the players with the most FPL
// points this season, filtered by position and sorted by season points,
// points per £m or our xP for the plan's weeks. "Bring in" starts the same
// "pick who he replaces" step as the player panel's "Add to plan", so you
// can go from the list straight to a planned transfer.
//
// Every row has the same fixed columns (table-layout: fixed), and long names
// are cut short with an ellipsis, so the table never shifts as you switch
// filters.

import { useState } from "react";
import { ClubKit } from "./ClubKit";
import { PlayerLink } from "./PlayerPanel";
import { SegmentedControl } from "./SegmentedControl";
import { formatPrice, formatXp } from "@/lib/format";
import { hasSeasonPoints, rankScorers, type ScorerPosition, type ScorerSort } from "@/lib/topScorers";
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

interface TopScorersProps {
  players: Record<string, Player>;
  squad: number[]; // the selected week's 15, after that week's planned moves
  week: number; // the selected gameweek, for the "Bring in" label
  windowLength: number; // weeks in the plan, for the xP column's heading
  onBringIn: (id: number) => void;
}

export function TopScorers({ players, squad, week, windowLength, onBringIn }: TopScorersProps) {
  const [position, setPosition] = useState<ScorerPosition>("ALL");
  const [sort, setSort] = useState<ScorerSort>("points");
  const [shown, setShown] = useState(PAGE_SIZE);

  const everyone = Object.values(players);
  const rows = rankScorers(everyone, position, sort).slice(0, MAX_ROWS);
  const visible = rows.slice(0, shown);

  // A new filter or sort starts again from the top of the list.
  function choosePosition(next: ScorerPosition) {
    setPosition(next);
    setShown(PAGE_SIZE);
  }
  function chooseSort(next: ScorerSort) {
    setSort(next);
    setShown(PAGE_SIZE);
  }

  return (
    <section className="card top-scorers" aria-label="Season top scorers">
      <div className="card-body">
        <div className="card-head">
          <h2>Season top scorers</h2>
          <span className="muted nowrap">FPL points so far this season</span>
        </div>
        <div className="top-scorers-toolbar">
          <SegmentedControl label="Position" layoutGroup="top-scorers-position" options={POSITION_OPTIONS} value={position} onChange={choosePosition} />
          <SegmentedControl
            label="Sort by"
            layoutGroup="top-scorers-sort"
            options={[
              { value: "points", label: "Points" },
              { value: "value", label: "Pts per £m" },
              { value: "xp", label: `xP next ${windowLength}` },
            ]}
            value={sort}
            onChange={chooseSort}
          />
        </div>
        {!hasSeasonPoints(everyone) ? (
          <p className="muted" style={{ margin: 0 }}>Season points arrive with the next sync.</p>
        ) : (
          <>
            <div className="table-wrap">
              <table className="top-scorers-table">
                <colgroup>
                  <col className="ts-col-rank" />
                  <col className="ts-col-player" />
                  <col className="ts-col-pos ts-pos" />
                  <col className="ts-col-num ts-col-pts" />
                  <col className="ts-col-num ts-value" />
                  <col className="ts-col-num ts-col-price" />
                  <col className="ts-col-num ts-col-xp" />
                  <col className="ts-col-action" />
                </colgroup>
                <thead>
                  <tr>
                    <th scope="col" className="right">#</th>
                    <th scope="col">Player</th>
                    <th scope="col" className="ts-pos">Pos</th>
                    <th scope="col" className="right">Pts</th>
                    <th scope="col" className="right ts-value">Pts/£m</th>
                    <th scope="col" className="right">Price</th>
                    <th scope="col" className="right">xP {windowLength}w</th>
                    <th scope="col"><span className="visually-hidden">Bring in</span></th>
                  </tr>
                </thead>
                <tbody>
                  {visible.map(({ rank, player, points, pointsPerMillion }) => (
                    <tr key={player.id} className={squad.includes(player.id) ? "ts-owned" : undefined}>
                      <td className="right muted ts-rank">{rank}</td>
                      <td>
                        <span className="ts-player">
                          <ClubKit clubCode={player.team} isGoalkeeper={player.position === "GK"} width={22} />
                          <span className="ts-name">
                            <PlayerLink id={player.id} name={player.name} />
                          </span>
                          <span className="muted ts-club">{player.team}</span>
                        </span>
                      </td>
                      <td className="muted ts-pos">{player.position}</td>
                      <td className="right ts-points">{points}</td>
                      <td className="right muted ts-value">{pointsPerMillion.toFixed(1)}</td>
                      <td className="right">{formatPrice(player.price)}</td>
                      <td className="right">{formatXp(player.windowXp)}</td>
                      <td className="right">
                        {squad.includes(player.id) ? (
                          <span className="bc-tag ts-owned-tag">Yours</span>
                        ) : (
                          <button type="button" className="btn ts-btn" onClick={() => onBringIn(player.id)} aria-label={`Bring in ${player.name} in GW${week}`}>
                            Bring in
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {shown < rows.length && (
              <button type="button" className="btn ts-more" onClick={() => setShown(shown + PAGE_SIZE)}>
                Show {Math.min(PAGE_SIZE, rows.length - shown)} more
              </button>
            )}
          </>
        )}
      </div>
    </section>
  );
}
