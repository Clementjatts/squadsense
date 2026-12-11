// The projection card's line: one point per gameweek of the plan, each
// labelled with its xP, over a soft fill. Drawn as an SVG that scales to
// its box; hovering a point shows the same numbers as a tooltip.

import { formatXp } from "@/lib/format";

const WIDTH = 560;
const HEIGHT = 170;
const TOP = 40; // room for the value labels above the highest point
const BOTTOM = 26; // room for the gameweek labels
const SIDE = 34; // keeps the first and last labels inside the box

interface Point {
  week: number;
  xp: number;
  x: number;
  y: number;
}

// Places each week across the width and scales its xP between the lowest and highest week.
function placePoints(weeks: { week: number; xp: number }[]): Point[] {
  const lowest = Math.min(...weeks.map((item) => item.xp));
  const highest = Math.max(...weeks.map((item) => item.xp));
  const spread = highest - lowest || 1;
  const step = weeks.length > 1 ? (WIDTH - SIDE * 2) / (weeks.length - 1) : 0;
  const plotHeight = HEIGHT - TOP - BOTTOM;
  return weeks.map((item, index) => ({ ...item, x: SIDE + index * step, y: TOP + plotHeight * (1 - (item.xp - lowest) / spread) }));
}

// A smooth path through the points (each bend's handles sit a third of the way to its neighbors).
function smoothPath(points: Point[]): string {
  return points
    .map((point, index) => {
      if (index === 0) return `M${point.x},${point.y}`;
      const before = points[index - 1];
      const third = (point.x - before.x) / 3;
      return `C${before.x + third},${before.y} ${point.x - third},${point.y} ${point.x},${point.y}`;
    })
    .join(" ");
}

export function ProjectionChart({ weeks }: { weeks: { week: number; xp: number }[] }) {
  const points = placePoints(weeks);
  const line = smoothPath(points);
  const floor = HEIGHT - BOTTOM;
  const area = `${line} L${points[points.length - 1].x},${floor} L${points[0].x},${floor} Z`;
  return (
    <svg className="ds-chart" viewBox={`0 0 ${WIDTH} ${HEIGHT}`} role="img" aria-label={weeks.map((item) => `GW${item.week} ${formatXp(item.xp)} xP`).join(", ")}>
      <defs>
        <linearGradient id="ds-chart-fill" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="var(--accent)" stopOpacity="0.28" />
          <stop offset="100%" stopColor="var(--accent)" stopOpacity="0" />
        </linearGradient>
      </defs>
      {points.map((point) => (
        <line key={`grid-${point.week}`} className="ds-chart-grid" x1={point.x} x2={point.x} y1={TOP - 16} y2={floor} />
      ))}
      <line className="ds-chart-base" x1={SIDE} x2={WIDTH - SIDE} y1={floor} y2={floor} />
      <path d={area} fill="url(#ds-chart-fill)" />
      <path d={line} className="ds-chart-line" />
      {points.map((point, index) => (
        <g key={point.week} className={index === 0 ? "ds-chart-point ds-chart-now" : "ds-chart-point"}>
          <title>{`GW${point.week}: ${formatXp(point.xp)} xP`}</title>
          <rect className="ds-chart-hit" x={point.x - 30} y={TOP - 34} width="60" height={floor - TOP + 34} />
          <rect className="ds-chart-label-box" x={point.x - 25} y={point.y - 31} width="50" height="20" rx="5" />
          <text className="ds-chart-label" x={point.x} y={point.y - 17}>{formatXp(point.xp)}</text>
          <circle cx={point.x} cy={point.y} r="5" />
          <text className="ds-chart-axis" x={point.x} y={HEIGHT - 6}>GW{point.week}</text>
        </g>
      ))}
    </svg>
  );
}
