// Small helpers for showing numbers the same way on every screen.

// FPL prices are tenths of a million, so 145 becomes "£14.5m".
export function formatPrice(tenths: number): string {
  return `£${(tenths / 10).toFixed(1)}m`;
}

// null free transfers means unlimited (a team's first gameweek).
export function formatFreeTransfers(count: number | null): string {
  return count === null ? "Unlimited" : String(count);
}

// Big transfer counts as "+182k" or "-1.2m", always with a sign.
export function formatCount(count: number): string {
  const sign = count >= 0 ? "+" : "-";
  const size = Math.abs(count);
  if (size >= 1_000_000) return `${sign}${(size / 1_000_000).toFixed(1)}m`;
  if (size >= 1_000) return `${sign}${Math.round(size / 1_000)}k`;
  return `${sign}${size}`;
}

export function formatXp(points: number): string {
  return points.toFixed(1);
}

// The captain's tag on the pitch: his xP times the armband (2, or 3 with
// Triple Captain), so the tags add up to the week's total. `multiplier` is
// shown beside the number, and `label` is what screen readers hear.
export function armbandXp(points: number, multiplier: number): { text: string; multiplier: string; label: string } {
  const total = formatXp(points * multiplier);
  return { text: total, multiplier: `×${multiplier}`, label: `${total} expected points as captain (${formatXp(points)} × ${multiplier})` };
}

// Shows "+5.4" or "-0.9" for differences, so the sign is never missing.
export function formatGain(points: number): string {
  return `${points >= 0 ? "+" : ""}${points.toFixed(1)}`;
}

// Turns the deadline into "Sat 11:00" in UK time.
export function formatDeadline(isoTime: string): string {
  return new Intl.DateTimeFormat("en-GB", {
    weekday: "short",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "Europe/London",
  }).format(new Date(isoTime));
}

/**
 * Time left to a deadline, to the minute: "1d 14h 22m", "3h 05m", "42m".
 * Falls back to the day and time ("Sat 11:00") once it has passed.
 */
export function formatCountdown(isoTime: string, now: number): string {
  const minutesLeft = Math.floor((new Date(isoTime).getTime() - now) / 60_000);
  if (minutesLeft < 0) return formatDeadline(isoTime);
  const days = Math.floor(minutesLeft / 1440);
  const hours = Math.floor((minutesLeft % 1440) / 60);
  const minutes = String(minutesLeft % 60).padStart(2, "0");
  if (days > 0) return `${days}d ${hours}h ${minutes}m`;
  if (hours > 0) return `${hours}h ${minutes}m`;
  return `${minutesLeft}m`;
}
