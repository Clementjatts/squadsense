// The white lines of a full-size pitch (105 by 68 meters), drawn as SVG
// under the players. Wide screens get it sideways with the home goal on the
// left; phones get it upright with the home goal at the bottom. CSS shows
// one of the two. Lines keep the same thickness at any size.

// Every marking, drawn sideways: home goal at x 0, away goal at x 105.
function Lines() {
  return (
    <g fill="none" stroke="currentColor" vectorEffect="non-scaling-stroke">
      <rect x="1" y="1" width="103" height="66" vectorEffect="non-scaling-stroke" />
      <line x1="52.5" y1="1" x2="52.5" y2="67" vectorEffect="non-scaling-stroke" />
      <circle cx="52.5" cy="34" r="9.15" vectorEffect="non-scaling-stroke" />
      <circle cx="52.5" cy="34" r="0.5" fill="currentColor" stroke="none" />
      {/* Penalty areas, goal areas, spots and the arcs outside each box. */}
      <rect x="1" y="13.84" width="16.5" height="40.32" vectorEffect="non-scaling-stroke" />
      <rect x="87.5" y="13.84" width="16.5" height="40.32" vectorEffect="non-scaling-stroke" />
      <rect x="1" y="24.84" width="5.5" height="18.32" vectorEffect="non-scaling-stroke" />
      <rect x="98.5" y="24.84" width="5.5" height="18.32" vectorEffect="non-scaling-stroke" />
      <circle cx="12" cy="34" r="0.4" fill="currentColor" stroke="none" />
      <circle cx="93" cy="34" r="0.4" fill="currentColor" stroke="none" />
      <path d="M17.5 26.69 A9.15 9.15 0 0 1 17.5 41.31" vectorEffect="non-scaling-stroke" />
      <path d="M87.5 26.69 A9.15 9.15 0 0 0 87.5 41.31" vectorEffect="non-scaling-stroke" />
      {/* Corner arcs. */}
      <path d="M1 2 A1 1 0 0 0 2 1 M103 1 A1 1 0 0 0 104 2 M104 66 A1 1 0 0 0 103 67 M2 67 A1 1 0 0 0 1 66" vectorEffect="non-scaling-stroke" />
    </g>
  );
}

export function PitchMarkings() {
  return (
    <>
      <svg className="mc-lines mc-lines-wide" viewBox="0 0 105 68" aria-hidden="true">
        <Lines />
      </svg>
      {/* Turned a quarter left, so the home goal sits at the bottom. */}
      <svg className="mc-lines mc-lines-tall" viewBox="0 0 68 105" aria-hidden="true">
        <g transform="translate(0 105) rotate(-90)">
          <Lines />
        </g>
      </svg>
    </>
  );
}
