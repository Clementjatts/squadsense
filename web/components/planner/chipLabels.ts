// Chip names as the Planner shows them, shared by its cards.

import type { PlannerChip } from "@/lib/planning";

export const PLANNER_CHIP_LABELS: Record<PlannerChip, string> = { bboost: "Bench Boost", "3xc": "Triple Captain", freehit: "Free Hit", wildcard: "Wildcard" };
// FPL's own short names, for the gameweek tiles on phones where the full name doesn't fit.
export const PLANNER_CHIP_SHORT: Record<PlannerChip, string> = { bboost: "BB", "3xc": "TC", freehit: "FH", wildcard: "WC" };
