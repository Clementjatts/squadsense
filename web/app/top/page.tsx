// Top managers: what the overall top 1,000 and 5,000 FPL teams owned,
// captained, chipped and bought at the last deadline, against your plan
// for the coming week. The sync reads them once per gameweek
// (jobs/squadsense/top_managers.py). Only the players the lists name are
// sent to the browser.

import { PageHero } from "@/components/PageHero";
import { TopManagersView } from "@/components/top/TopManagersView";
import { getSnapshot } from "@/lib/snapshot";
import type { Player, TopManagers } from "@/lib/types";

export const dynamic = "force-dynamic";

// The players any tier's lists name, so the page sends their names and clubs and nothing else.
function playersNamed(top: TopManagers, players: Record<string, Player>): Record<string, Player> {
  const ids = new Set<number>();
  for (const tier of top.tiers) {
    for (const list of [tier.costing, tier.gaining, tier.owned, tier.captains, tier.transfersIn, tier.transfersOut]) {
      for (const line of list) ids.add(line.playerId);
    }
  }
  return Object.fromEntries([...ids].filter((id) => players[String(id)]).map((id) => [String(id), players[String(id)]]));
}

// "Thu 19 Dec, 12:40" in UK time, for when the tiers were read.
function readAt(iso: string): string {
  return new Date(iso).toLocaleString("en-GB", { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Europe/London" });
}

export default async function TopManagersPage() {
  const { snapshot } = await getSnapshot();
  const top = snapshot.topManagers ?? null;
  const cutoff = (key: string) => top?.tiers.find((tier) => tier.key === key)?.cutoff;
  return (
    <div className="bc-page">
      <PageHero
        eyebrow={top ? `Their GW${top.gameweek} picks, your GW${snapshot.weeks[0]} plan` : "Not read yet"}
        title="Top managers"
        subtitle="What the best 1,000 and 5,000 teams in the game own, captain, chip and buy. Where your plan differs from them is where your week can win or lose ground."
        figures={[
          { label: "Top 1k cut-off", value: cutoff("1k")?.toLocaleString("en-GB") ?? "-", note: "overall points", accent: true },
          { label: "Top 5k cut-off", value: cutoff("5k")?.toLocaleString("en-GB") ?? "-", note: "overall points" },
          { label: "Last read", value: top ? `GW${top.gameweek}` : "-", note: top ? readAt(top.fetchedAt) : "once per deadline" },
        ]}
      />
      {top && top.tiers.length > 0 ? (
        <TopManagersView top={top} players={playersNamed(top, snapshot.players)} planWeek={snapshot.weeks[0]} />
      ) : (
        <section className="ds-card">
          <div className="ds-card-head"><h2 className="ds-title">Not read yet</h2></div>
          <p className="tm-message">
            The top managers are read once per gameweek, a couple of hours after each deadline. This page fills in after the next read and the sync after it.
          </p>
        </section>
      )}
    </div>
  );
}
