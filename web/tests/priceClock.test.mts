// Checks for the Price Watch clock in lib/priceClock.ts: the countdown to
// 00:00 UK and the next scheduled sync.
// Run with: npm test

import { countdownText, nextSyncAfter, secondsUntilUkMidnight, syncTimesOnUkDay, ukDayShare, ukTime } from "../lib/priceClock.ts";

// Prints PASS or FAIL for one check, and makes the run fail if any check fails.
const check = (label: string, cond: boolean) => {
  console.log(cond ? "PASS" : "FAIL", label);
  if (!cond) process.exitCode = 1;
};

check("winter: 20:18:48 GMT is 3:41:12 from midnight", secondsUntilUkMidnight(new Date("2026-12-12T20:18:48Z")) === 3 * 3600 + 41 * 60 + 12);
check("summer: 22:00 UTC is 23:00 BST, an hour from midnight", secondsUntilUkMidnight(new Date("2026-07-01T22:00:00Z")) === 3600);
check("the countdown is hours, minutes and seconds", countdownText(3 * 3600 + 41 * 60 + 12) === "03:41:12");
check("the next sync after 21:20 is 22:15", nextSyncAfter(new Date("2026-12-12T21:20:00Z")).toISOString() === "2026-12-12T22:15:00.000Z");
check("the next sync after 23:50 is the nightly run at 01:37", nextSyncAfter(new Date("2026-12-12T23:50:00Z")).toISOString() === "2026-12-13T01:37:00.000Z");
check("the next sync after 02:00 is 07:17", nextSyncAfter(new Date("2026-12-12T02:00:00Z")).toISOString() === "2026-12-12T07:17:00.000Z");
check("UK time in winter matches UTC", ukTime(new Date("2026-12-12T21:17:00Z")) === "21:17");
check("UK time in summer is an hour on", ukTime(new Date("2026-07-01T21:17:00Z")) === "22:17");
check("noon UK is half way through the day", ukDayShare(new Date("2026-12-12T12:00:00Z")) === 0.5);
const day = syncTimesOnUkDay(new Date("2026-12-12T12:00:00Z"));
check("a winter day has 13 syncs", day.length === 13);
check("they are in order through the day", day.every((time, index) => index === 0 || time.getTime() > day[index - 1].getTime()));
check("the last one is 23:45", ukTime(day[day.length - 1]) === "23:45");
