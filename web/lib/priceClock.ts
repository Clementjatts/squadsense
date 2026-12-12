// The Price Watch clock: time left until FPL's daily price change at 00:00
// UK, and when the sync runs. The sync times are the pg_cron schedule in
// db/sync-schedule.sql, which runs on UTC; change both together.

const UK_ZONE = "Europe/London";
const SECONDS_PER_DAY = 24 * 60 * 60;

// Every scheduled sync as [hour, minute] in UTC, earliest first: the
// nightly full run, every two hours through the day, then four runs in the
// last two hours before the price change.
export const SYNC_TIMES_UTC: [number, number][] = [
  [1, 37],
  [7, 17], [9, 17], [11, 17], [13, 17], [15, 17], [17, 17], [19, 17], [21, 17],
  [22, 15], [22, 45], [23, 15], [23, 45],
];

// Hours, minutes and seconds of the day in London for one moment, which
// handles the clocks changing between GMT and BST.
function ukClock(date: Date): { hour: number; minute: number; second: number } {
  const parts = new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23", timeZone: UK_ZONE }).formatToParts(date);
  const read = (type: string) => Number(parts.find((part) => part.type === type)?.value);
  return { hour: read("hour"), minute: read("minute"), second: read("second") };
}

// Seconds from `now` until the next midnight in London.
export function secondsUntilUkMidnight(now: Date): number {
  const { hour, minute, second } = ukClock(now);
  return SECONDS_PER_DAY - (hour * 3600 + minute * 60 + second);
}

// "03:41:12" for the countdown.
export function countdownText(seconds: number): string {
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${pad(Math.floor(seconds / 3600))}:${pad(Math.floor((seconds % 3600) / 60))}:${pad(seconds % 60)}`;
}

// How far through the London day a moment is, from 0 at midnight to just under 1.
export function ukDayShare(date: Date): number {
  return 1 - secondsUntilUkMidnight(date) / SECONDS_PER_DAY;
}

// "21:17": a moment as a 24-hour London time.
export function ukTime(date: Date): string {
  return new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: UK_ZONE }).format(date);
}

// Every scheduled sync on the UTC days either side of `date`, in order.
function syncsAround(date: Date): Date[] {
  const times: Date[] = [];
  for (const dayOffset of [-1, 0, 1]) {
    for (const [hour, minute] of SYNC_TIMES_UTC) {
      times.push(new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate() + dayOffset, hour, minute)));
    }
  }
  return times;
}

// The first scheduled sync after `now`.
export function nextSyncAfter(now: Date): Date {
  const next = syncsAround(now).find((time) => time.getTime() > now.getTime());
  if (!next) throw new Error(`No sync scheduled after ${now.toISOString()}`);
  return next;
}

// The scheduled syncs that fall on the same London day as `date`, in order.
export function syncTimesOnUkDay(date: Date): Date[] {
  const dayStart = date.getTime() - Math.round(ukDayShare(date) * SECONDS_PER_DAY) * 1000;
  const dayEnd = dayStart + SECONDS_PER_DAY * 1000;
  return syncsAround(date).filter((time) => time.getTime() >= dayStart && time.getTime() < dayEnd);
}
