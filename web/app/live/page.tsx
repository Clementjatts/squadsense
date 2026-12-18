// Live gameweek: points as matches happen, with provisional bonus,
// automatic substitutions and how you stand against the top 1k and 5k. The numbers come
// from /api/live, which LiveView asks for once a minute.

import { LiveView } from "@/components/LiveView";

export const dynamic = "force-dynamic";

export default function LivePage() {
  return (
    <div className="ds-page">
      <LiveView />
    </div>
  );
}
