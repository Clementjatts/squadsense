"use client";

// The Top managers page body. A Top 1k / Top 5k switch, then three rows of
// cards that end on one line: where your plan differs from the tier
// (costing you beside gaining you), most owned beside captaincy and chips,
// then most bought beside most sold. Every list row is a fixed height, so
// long names never move the layout.

import { useState } from "react";
import { ClubKit } from "../ClubKit";
import { PlayerLink } from "../PlayerPanel";
import { SegmentedControl } from "../SegmentedControl";
import { formatXp } from "@/lib/format";
import { chipRows, chosenTier, mineTag, percentText, signedPoints } from "@/lib/topManagers";
import type { ExposureLine, Player, TopManagers, TopShare, TopTier } from "@/lib/types";

interface ViewProps {
  top: TopManagers;
  players: Record<string, Player>;
  planWeek: number; // the coming gameweek your plan is for
}

export function TopManagersView({ top, players, planWeek }: ViewProps) {
  const [tierKey, setTierKey] = useState<string>("5k");
  const tier = chosenTier(top, tierKey)!;
  return (
    <>
      <div className="tm-bar">
        <SegmentedControl
          label="Tier"
          options={top.tiers.map((item) => ({ value: item.key, label: item.label }))}
          value={tier.key}
          onChange={setTierKey}
          layoutGroup="top-tier"
        />
        <span className="ds-head-note">
          {tier.teams.toLocaleString("en-GB")} teams read at the GW{top.gameweek} deadline · average hits {tier.hits.toFixed(1)} pts
        </span>
      </div>
      <DifferCard tier={tier} players={players} planWeek={planWeek} gameweek={top.gameweek} />
      <div className="tm-row">
        <ShareCard title="Most owned" note={`Share of the ${tier.label.toLowerCase()} who own him`} lines={tier.owned} players={players}
          planWeek={planWeek} empty="No squads read." />
        <div className="tm-stack">
          <ShareCard title="Captains" note="Share who gave him the armband" lines={tier.captains} players={players} planWeek={planWeek} empty="No captains read." />
          <ChipsCard tier={tier} />
        </div>
      </div>
      <div className="tm-row">
        <TransfersCard title="Most bought" lines={tier.transfersIn} tier={tier} players={players} planWeek={planWeek} />
        <TransfersCard title="Most sold" lines={tier.transfersOut} tier={tier} players={players} planWeek={planWeek} />
      </div>
    </>
  );
}

// Your planned eleven and captain against the tier's effective ownership, as
// "Costing you" and "Gaining you" lists, with the total swing in the header.
function DifferCard({ tier, players, planWeek, gameweek }: { tier: TopTier; players: Record<string, Player>; planWeek: number; gameweek: number }) {
  return (
    <section className="ds-card">
      <div className="ds-card-head">
        <h2 className="ds-title">Where you differ<span className="ds-title-meta">GW{planWeek}</span></h2>
        <span className="ds-head-note">
          Expected swing against the average {tier.label.toLowerCase()} manager:{" "}
          <b className={tier.swing > 0 ? "bc-accent" : tier.swing < 0 ? "ds-warn" : undefined}>{signedPoints(tier.swing)} pts</b>
        </span>
      </div>
      <div className="tm-differ">
        <ExposureList title="Costing you" note="They own him more than your plan does" lines={tier.costing} players={players}
          empty="No player gives them an edge over your plan." />
        <ExposureList title="Gaining you" note="Your plan owns him more than they do" lines={tier.gaining} players={players}
          empty="None of your planned players is rarer at the top than in your team." />
      </div>
      <p className="tm-foot">
        Their GW{gameweek} lineups against your GW{planWeek} plan, since theirs stay hidden until the deadline. Captains count twice, benches
        not at all. The swing is your share minus theirs, times his xP for GW{planWeek}.
      </p>
    </section>
  );
}

// One side of the differ card: each player's ownership, theirs against yours, and the expected swing.
function ExposureList({ title, note, lines, players, empty }: { title: string; note: string; lines: ExposureLine[]; players: Record<string, Player>; empty: string }) {
  return (
    <div className="tm-list">
      <div className="tm-list-head">
        <h3 className="ds-label">{title}</h3>
        <span className="tm-list-note">{note}</span>
      </div>
      <div className="tm-line tm-line-exposure tm-line-head" aria-hidden="true">
        <span>Player</span>
        <span>Them</span>
        <span>You</span>
        <span>Swing</span>
      </div>
      {lines.length === 0 ? (
        <p className="tm-empty">{empty}</p>
      ) : (
        <ul className="tm-lines">
          {lines.map((line) => (
            <li key={line.playerId} className="tm-line tm-line-exposure">
              <PlayerCell id={line.playerId} players={players}
                detail={`owned ${percentText(line.owned)} · captained ${percentText(line.captained)} · ${formatXp(line.xp)} xP`} />
              <span className="tm-num tm-muted">{percentText(line.eo)}</span>
              <span className="tm-num">{percentText(line.mine)}</span>
              <b className={`tm-num ${line.swing > 0 ? "bc-accent" : "ds-warn"}`}>{signedPoints(line.swing)}</b>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

// A player's shirt, name (opens his panel) and a second line under it.
function PlayerCell({ id, players, detail }: { id: number; players: Record<string, Player>; detail: string }) {
  const player = players[String(id)];
  return (
    <span className="tm-player">
      <ClubKit clubCode={player?.team ?? ""} isGoalkeeper={player?.position === "GK"} width={26} />
      <span className="tm-player-text">
        <span className="tm-name">{player ? <PlayerLink id={id} name={player.name} /> : `#${id}`}</span>
        <span className="tm-detail">{player ? `${player.team} · ${player.position} · ${detail}` : detail}</span>
      </span>
    </span>
  );
}

interface ShareCardProps {
  title: string;
  note: string;
  lines: TopShare[];
  players: Record<string, Player>;
  planWeek: number;
  empty: string;
}

// A ranked list of players with each one's share as a bar, and a tag on the ones in your plan.
function ShareCard({ title, note, lines, players, planWeek, empty }: ShareCardProps) {
  return (
    <section className="ds-card">
      <div className="ds-card-head">
        <h2 className="ds-title">{title}</h2>
        <span className="ds-head-note">{note}</span>
      </div>
      <ShareLines lines={lines} players={players} planWeek={planWeek} empty={empty} />
    </section>
  );
}

// The rows of a share list: shirt and name with his xP for the coming week, a bar from 0 to 100%, the share, and your plan's tag.
function ShareLines({ lines, players, planWeek, empty }: Omit<ShareCardProps, "title" | "note">) {
  if (lines.length === 0) return <p className="tm-empty tm-empty-pad">{empty}</p>;
  return (
    <ol className="tm-lines tm-lines-pad">
      {lines.map((line, index) => {
        const player = players[String(line.playerId)];
        const tag = mineTag(line.mine);
        return (
          <li key={line.playerId} className={`tm-line tm-line-share${line.mine ? " tm-line-mine" : ""}`}>
            <span className="tm-rank">{index + 1}</span>
            <PlayerCell id={line.playerId} players={players} detail={`${formatXp(player?.xp[String(planWeek)] ?? 0)} xP in GW${planWeek}`} />
            <span className="tm-bar-track" aria-hidden="true"><span className="tm-bar-fill" style={{ width: `${Math.min(100, line.share * 100)}%` }} /></span>
            <b className="tm-num">{percentText(line.share)}</b>
            <span className={tag ? "tm-tag" : "tm-tag tm-tag-empty"}>{tag}</span>
          </li>
        );
      })}
    </ol>
  );
}

// Share of the tier that played each chip at this deadline, every chip in a fixed row.
function ChipsCard({ tier }: { tier: TopTier }) {
  return (
    <section className="ds-card">
      <div className="ds-card-head">
        <h2 className="ds-title">Chips played</h2>
        <span className="ds-head-note">This gameweek</span>
      </div>
      <ul className="tm-lines tm-lines-pad">
        {chipRows(tier).map((row) => (
          <li key={row.chip} className="tm-line tm-line-chip">
            <span className="tm-name">{row.name}</span>
            <span className="tm-bar-track" aria-hidden="true"><span className="tm-bar-fill" style={{ width: `${Math.min(100, row.share * 100)}%` }} /></span>
            <b className="tm-num">{percentText(row.share)}</b>
          </li>
        ))}
      </ul>
    </section>
  );
}

// Most bought or most sold since the week before, among the teams whose last squad could be compared.
function TransfersCard({ title, lines, tier, players, planWeek }: { title: string; lines: TopShare[]; tier: TopTier; players: Record<string, Player>; planWeek: number }) {
  const note = tier.transferTeams > 0 ? `Share of ${tier.transferTeams.toLocaleString("en-GB")} teams, Free Hits left out` : "From the second week read";
  return (
    <ShareCard title={title} note={note} lines={lines} players={players} planWeek={planWeek}
      empty={tier.transferTeams > 0 ? "No transfers found." : "Transfers need last week's squads too, so they show from the next gameweek read."} />
  );
}
