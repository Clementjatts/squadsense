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
