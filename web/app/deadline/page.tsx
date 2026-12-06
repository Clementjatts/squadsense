// The Deadline room: the page to open in the last hours before a deadline.
// It shows only what the Planner doesn't: which moves are still to make and
// how sure the plan is of each, news on the team you'll field, tonight's
// price changes that touch this week's moves, and a lineup check. The plan
// itself (captain, chip, the reasons) stays on the Planner and Plan pages.

import { LineupCheckCard, MovesCard, NewsCard, PricesCard } from "@/components/deadline/DeadlineCards";
import { PageHero } from "@/components/PageHero";
import { benchLines, doubtLines, moveLines, newsLines, priceChangeBeforeDeadline, priceLines } from "@/lib/deadlineRoom";
import { formatDeadline } from "@/lib/format";
import { madeMovesForPage } from "@/lib/madeMoves";
import { plannedWeeks } from "@/lib/plannedWeek";
import { loadSavedDraft } from "@/lib/savedDraft";
import { getSnapshot } from "@/lib/snapshot";

export const dynamic = "force-dynamic"; // always read the latest snapshot and marks

export default async function DeadlineRoomPage() {
  const { snapshot, isDemo } = await getSnapshot();
  const saved = await loadSavedDraft();
  const planned = plannedWeeks(snapshot, saved.draft);
  const week = planned.weeks[0];
  const marks = await madeMovesForPage(snapshot.gameweek);
  const moves = moveLines(snapshot, planned);
  const doubts = doubtLines(snapshot, week);
  const movesLeft = moves.filter((line) => !line.done && !marks.marked.has(line.out)).length;

  return (
    <div className="bc-page">
      {isDemo && <div className="demo-banner">Demo mode. These are made-up numbers. Run the sync job to see real FPL data.</div>}
      {saved.error && <div className="demo-banner">{saved.error}</div>}
      <PageHero
        eyebrow={`GW${snapshot.gameweek} DEADLINE`}
        title="DEADLINE ROOM"
        subtitle="What to check before the deadline. The plan itself is on the Planner."
        figures={[
          { label: "Deadline", value: formatDeadline(snapshot.deadline), accent: true },
          { label: "Moves left", value: String(movesLeft) },
          { label: "Doubtful starters", value: String(doubts.length) },
        ]}
      />
      <div className="bc-row bc-row-2">
        <MovesCard lines={moves} players={snapshot.players} gameweek={snapshot.gameweek} marked={marks.marked} markError={marks.error} />
        <LineupCheckCard doubts={doubts} bench={benchLines(snapshot, week)} players={snapshot.players} benchBoost={week.chip === "bboost"} />
      </div>
      <div className="bc-row bc-row-2">
        <NewsCard lines={newsLines(snapshot, week)} players={snapshot.players} brief={snapshot.briefCheck} />
        <PricesCard lines={priceLines(snapshot, moves)} players={snapshot.players} beforeDeadline={priceChangeBeforeDeadline(snapshot.deadline, new Date())} />
      </div>
    </div>
  );
}
