// Checks for our own price forecast's wording and the "Rising soon" filter
// rule in lib/prices.ts.
// Run with: npm test

import { forecastText, risingSoon, type PriceForecast } from "../lib/prices.ts";

// Prints PASS or FAIL for one check, and makes the run fail if any check fails.
const check = (label: string, cond: boolean) => {
  console.log(cond ? "PASS" : "FAIL", label);
  if (!cond) process.exitCode = 1;
};

const riser = (nights: number | null, rise: [number, number, number]): PriceForecast => ({
  nights, direction: 1, rise, fall: [0, 0, 0],
});

check("a crossing before 00:00 reads as tonight", forecastText(riser(0.6, [0.82, 0.97, 0.99])) === "Rise tonight · 82%");
check("1.4 nights reads as within 2 nights with the 2-night chance", forecastText(riser(1.4, [0.3, 0.74, 0.9])) === "Rise within 2 nights · 74%");
check("more than 3 nights reads as 3+", forecastText(riser(4.2, [0, 0.01, 0.2])) === "Rise in 3+ nights · 20%");
check("a faller uses the fall chances", forecastText({ nights: 2.5, direction: -1, rise: [0, 0, 0], fall: [0.1, 0.4, 0.8] }) === "Fall within 3 nights · 80%");
check("no change in sight reads as steady", forecastText(riser(null, [0, 0, 0])) === "Steady");
check("no forecast at all says so", forecastText(null) === "No estimate yet");
check("rising soon at 50% within 2 nights", risingSoon(riser(1.6, [0.2, 0.5, 0.8])));
check("not rising soon below 50%", !risingSoon(riser(2.6, [0.05, 0.49, 0.8])));
check("not rising soon without a forecast", !risingSoon(undefined));

// The Price Watch row helpers: signed progress, the zero-centered bar, the
// projection's color and the counts on the summary tiles.
import { progressFill, progressText, projectionTone, tonightCounts, watchSplit } from "../lib/prices.ts";

check("a rise reads with a plus sign", progressText(98.4) === "+98");
check("a fall reads with a minus sign", progressText(-92) === "-92");
check("no progress reads as 0", progressText(0.2) === "0");
check("a rise fills the right half", progressFill(50).side === "rise" && progressFill(50).share === 50);
check("a fall fills the left half", progressFill(-92).side === "fall" && progressFill(-92).share === 92);
check("progress over 100 fills the half and no more", progressFill(132).share === 100);
check("tonight's rise is lit as a rise", projectionTone(5, null) === "rise-now");
check("tonight's fall is lit as a fall", projectionTone(-5, null) === "fall-now");
check("2 or 3 nights is a softer rise", projectionTone(4, null) === "rise-soon");
check("building is plain", projectionTone(3, null) === "plain");
check("a locked price is plain whatever the band", projectionTone(5, "2026-12-14T00:00:00Z") === "plain");

const row = (id: number, likelihood: number) => ({ id, likelihood, lockedUntil: null });
const rows = [row(1, 5), row(2, 5), row(3, -5), row(4, 4), row(5, -3), { id: 6, likelihood: 5, lockedUntil: "2026-12-14T00:00:00Z" }];
const counts = tonightCounts(rows);
check("counts rises and falls expected tonight, leaving out locked prices", counts.rising === 2 && counts.falling === 1);
const split = watchSplit(rows, [1, 4, 5, 9]);
check("splits the watchlist by FPL's direction", split.rising === 2 && split.falling === 1);
