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
