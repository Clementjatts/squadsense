// Home page: the Transfer Planner with the Dashboard folded in (19 December
// 2026). The top row and the week's decisions come from the Planner's live
// plan, which is what you follow, so nothing here can disagree with it. The
// squad table, "Keep an eye on" and "What changed" only read the snapshot,
// so they render here on the server and stay out of the browser's copy.
// The Planner gets the snapshot without the parts it never shows (lib/slim.ts).

import { Planner } from "@/components/Planner";
import { KeepAnEye } from "@/components/dashboard/KeepAnEye";
import { SquadTable } from "@/components/dashboard/SquadTable";
import { WhatChanged } from "@/components/dashboard/WhatChanged";
import { alreadyMadeLine, madeMovesForPage } from "@/lib/madeMoves";
import { forOnePage } from "@/lib/slim";
import { getSnapshot } from "@/lib/snapshot";

export const dynamic = "force-dynamic"; // always read the latest snapshot

export default async function HomePage() {
  const { snapshot, isDemo } = await getSnapshot();
  // Moves already marked "Done on FPL" for the coming week, so their buttons show them as made.
  const marks = await madeMovesForPage(snapshot.weeks[0]);
  const madeLine = alreadyMadeLine(snapshot.madeMoves, (id) => snapshot.players[String(id)]?.name ?? `#${id}`);

  return (
    <div className="bc-page pl-page">
      {isDemo && <div className="demo-banner">Demo mode. These are made-up numbers. Run the sync job to see real FPL data.</div>}
      <Planner snapshot={forOnePage(snapshot)} markedOuts={[...marks.marked]} markError={marks.error} madeLine={madeLine} />

      {/* The squad table sets the row's height; the two lists beside it share that height and scroll inside. */}
      <div className="ds-grid ds-grid-analysis pl-analysis">
        <SquadTable snapshot={snapshot} />
        <div className="ds-side-stack">
          <KeepAnEye snapshot={snapshot} />
          <WhatChanged snapshot={snapshot} />
        </div>
      </div>
    </div>
  );
}
