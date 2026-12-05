"use client";

// The Dashboard's pitch: the coming week's eleven as the Planner plays it
// (lib/plannedWeek.ts), on the shared Broadcast pitch. Clicking a player
// opens his detail panel.

import type { WeekPlan } from "@/lib/planning";
import type { Player } from "@/lib/types";
import { BroadcastPitch } from "../BroadcastPitch";
import { useOpenPlayer } from "../PlayerPanel";

interface LineupBoardProps {
  lineup: Pick<WeekPlan, "starters" | "bench" | "captain" | "viceCaptain" | "chip">;
  players: Record<string, Player>;
  week: number;
}

export function LineupBoard({ lineup, players, week }: LineupBoardProps) {
  const openPlayer = useOpenPlayer();
  return (
    <BroadcastPitch
      title="STARTING XI"
      starters={lineup.starters}
      bench={lineup.bench}
      captain={lineup.captain}
      viceCaptain={lineup.viceCaptain}
      captainMultiplier={lineup.chip === "3xc" ? 3 : 2}
      players={players}
      week={week}
      onPlayerClick={openPlayer}
    />
  );
}
