// The Gameweek page: Live and the Review on one page. The review's cards
// are rendered here on the server from the snapshot; GameweekView asks
// /api/live for the live numbers every minute and places both.

import { GameweekView, type ReviewNodes } from "@/components/gameweek/GameweekView";
import { SeasonReview } from "@/components/SeasonReview";
import { AcrossFpl, Decisions, ExpectedVsScored, NotStarted } from "@/components/review/ReviewCards";
import { ModelCheckCard, PlanVsYou, SeasonTransfers } from "@/components/review/ReviewChecks";
import { getSnapshot } from "@/lib/snapshot";
import type { GameweekReview, Player } from "@/lib/types";

export const dynamic = "force-dynamic";

export default async function GameweekPage() {
  const { snapshot } = await getSnapshot();
  const review = snapshot.review ?? null;
  const team = review?.team ?? null;
  const nodes: ReviewNodes = {
    acrossFpl: review && <AcrossFpl review={review} snapshot={snapshot} />,
    decisions: review && (team ? <Decisions review={review} team={team} snapshot={snapshot} /> : <NotStarted gameweek={review.gameweek} />),
    expected: team && <ExpectedVsScored team={team} snapshot={snapshot} />,
    planVsYou: review && team && <PlanVsYou check={team.planCheck} captainId={team.captain.playerId} gameweek={review.gameweek} snapshot={snapshot} />,
    transfers: team && <SeasonTransfers transfers={team.transfers} snapshot={snapshot} />,
    modelCheck: review && <ModelCheckCard check={review.modelCheck} />,
    season: review?.season && <SeasonReview season={review.season} />,
  };
  return (
    <div className="bc-page gw-page">
      <GameweekView review={review} players={reviewPlayers(review, snapshot.players)} nodes={nodes} />
    </div>
  );
}

// Only the reviewed team's players go to the browser, for its pitch.
function reviewPlayers(review: GameweekReview | null, players: Record<string, Player>): Record<string, Player> {
  const team = review?.team;
  if (!team) return {};
  const ids = [...team.starters, ...(team.bench ?? [])].map((line) => String(line.playerId));
  return Object.fromEntries(ids.filter((id) => players[id]).map((id) => [id, players[id]]));
}
