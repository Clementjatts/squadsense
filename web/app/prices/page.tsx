// Price Watch page: the countdown to tonight's change beside a summary of
// your squad and watchlist, then the list of players closest to a change.
// Everything on it is drawn by the PriceWatchView client component, which
// keeps the filter and watchlist.

import { PriceWatchView } from "@/components/PriceWatchView";
import { getSnapshot } from "@/lib/snapshot";

export const dynamic = "force-dynamic";

export default async function PricesPage() {
  const { snapshot } = await getSnapshot();
  return (
    <div className="ds-page">
      <PriceWatchView watch={snapshot.priceWatch} captainId={snapshot.plannedLineup?.captain ?? null} syncedAt={snapshot.generatedAt} />
    </div>
  );
}
