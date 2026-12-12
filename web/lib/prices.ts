// Small rules about FPL's price predictor, shared by the Dashboard's squad
// table and Price Watch so the two pages always agree.

// FPL's likelihood runs from -5 (falling tonight) to 5 (rising tonight).
// Only the ends of the scale mean the change is expected at the next 00:00.
export function changesTonight(likelihood: number): boolean {
  return Math.abs(likelihood) >= 5;
}

// Our own forecast for one player, from the sync's price_forecast.py: the
// estimated nights until his next change and the chance of a rise or fall
// within 1, 2 and 3 nights.
export interface PriceForecast {
  nights: number | null; // 1 is tonight's change; null when no change is in sight
  direction: 1 | -1;
  rise: [number, number, number];
  fall: [number, number, number];
}

// A rise chance at or above this within 2 nights puts a player in the
// "Rising soon" filter.
export const RISING_SOON_CHANCE = 0.5;

// "Rise tonight · 82%", "Fall within 2 nights · 74%", "Rise in 3+ nights · 20%"
// or "Steady". The chance shown is for the night count named.
export function forecastText(forecast: PriceForecast | null | undefined): string {
  if (!forecast) return "No estimate yet";
  if (forecast.nights === null) return "Steady";
  const word = forecast.direction === 1 ? "Rise" : "Fall";
  const chances = forecast.direction === 1 ? forecast.rise : forecast.fall;
  const nights = Math.max(1, Math.ceil(forecast.nights));
  const percent = (index: number) => `${Math.round(chances[index] * 100)}%`;
  if (nights === 1) return `${word} tonight · ${percent(0)}`;
  if (nights <= 3) return `${word} within ${nights} nights · ${percent(nights - 1)}`;
  return `${word} in 3+ nights · ${percent(2)}`;
}

// True when our forecast gives at least RISING_SOON_CHANCE of a rise within 2 nights.
export function risingSoon(forecast: PriceForecast | null | undefined): boolean {
  return !!forecast && forecast.rise[1] >= RISING_SOON_CHANCE;
}

// Progress as a signed score toward FPL's threshold: "+98", "-92" or "0".
// It isn't a percentage of anything, so it carries no % sign.
export function progressText(progress: number): string {
  const rounded = Math.round(progress);
  if (rounded === 0) return "0";
  return rounded > 0 ? `+${rounded}` : `${rounded}`;
}

// How to draw the progress bar, which is centered on zero: a rise fills the
// right half in mint and a fall fills the left half in red. `share` is how
// much of that half is filled, from 0 to 100; past +100 or -100 it stays full.
export function progressFill(progress: number): { side: "rise" | "fall"; share: number } {
  return { side: progress < 0 ? "fall" : "rise", share: Math.min(Math.abs(progress), 100) };
}

// The color of FPL's projection tag: lit for a change expected tonight,
// softer for the next 2 or 3 nights, plain for everything else and for a
// locked price, which can't change whatever the band says.
export type ProjectionTone = "rise-now" | "fall-now" | "rise-soon" | "fall-soon" | "plain";

export function projectionTone(likelihood: number, lockedUntil: string | null): ProjectionTone {
  if (lockedUntil) return "plain";
  const direction = likelihood > 0 ? "rise" : "fall";
  if (changesTonight(likelihood)) return `${direction}-now`;
  if (Math.abs(likelihood) === 4) return `${direction}-soon`;
  return "plain";
}

// The fields of a Price Watch row the counts below need.
interface PriceDirection {
  id: number;
  likelihood: number;
  lockedUntil: string | null;
}

// How many listed players FPL expects to rise and to fall at tonight's
// change, the same rule as the TONIGHT tag. Locked prices can't move, so
// they aren't counted.
export function tonightCounts(rows: PriceDirection[]): { rising: number; falling: number } {
  const tonight = rows.filter((row) => !row.lockedUntil && changesTonight(row.likelihood));
  return { rising: tonight.filter((row) => row.likelihood > 0).length, falling: tonight.filter((row) => row.likelihood < 0).length };
}

// The watchlist split by which way FPL's projection points, the same rule
// as the Rising and Falling filters. Watched players not in the list count
// as neither.
export function watchSplit(rows: PriceDirection[], watchlist: number[]): { rising: number; falling: number } {
  const watched = rows.filter((row) => watchlist.includes(row.id));
  return { rising: watched.filter((row) => row.likelihood > 0).length, falling: watched.filter((row) => row.likelihood < 0).length };
}

// The filters above the Price Watch list.
export type PriceFilter = "all" | "rising" | "soon" | "falling" | "mine" | "watchlist";

// The fields of a Price Watch row the filters read.
interface FilterableRow extends PriceDirection {
  inSquad: boolean;
  forecast?: PriceForecast | null;
}

// Which rows each filter keeps. Rising and falling go by FPL's projection
// for the next change, not just today's progress.
export function matchesFilter(row: FilterableRow, filter: PriceFilter, watchlist: number[]): boolean {
  switch (filter) {
    case "rising":
      return row.likelihood > 0;
    case "soon":
      return risingSoon(row.forecast);
    case "falling":
      return row.likelihood < 0;
    case "mine":
      return row.inSquad;
    case "watchlist":
      return watchlist.includes(row.id);
    default:
      return true;
  }
}
