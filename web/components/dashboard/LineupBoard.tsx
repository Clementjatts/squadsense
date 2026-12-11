"use client";

// The Dashboard's pitch: the coming week's eleven as the Planner plays it
// (lib/plannedWeek.ts), on the shared pitch. Each card's note (fixture,
// injury chance or the captain's chance of 10+) is worked out on the server
// and passed in, so the page doesn't send the whole snapshot to the browser.
// Clicking a player opens his detail panel.

import type { CardNote } from "@/lib/dashboard";
import type { WeekPlan } from "@/lib/planning";
import type { Player } from "@/lib/types";
import { BroadcastPitch } from "../BroadcastPitch";
import { useOpenPlayer } from "../PlayerPanel";

interface LineupBoardProps {
  lineup: Pick<WeekPlan, "starters" | "bench" | "captain" | "viceCaptain" | "chip">;
  players: Record<string, Player>;
  week: number;
  notes: Record<string, CardNote>;
}

export function LineupBoard({ lineup, players, week, notes }: LineupBoardProps) {
  const openPlayer = useOpenPlayer();
  return (
    <BroadcastPitch
      title={`GW${week} starting XI`}
      hint="Click a player for his details"
      starters={lineup.starters}
      bench={lineup.bench}
      captain={lineup.captain}
      viceCaptain={lineup.viceCaptain}
      captainMultiplier={lineup.chip === "3xc" ? 3 : 2}
      players={players}
      week={week}
      noteFor={(id) => notes[String(id)]}
      onPlayerClick={openPlayer}
    />
  );
}
