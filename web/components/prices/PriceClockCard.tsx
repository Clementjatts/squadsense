"use client";

// The top-left card of Price Watch: a ticking countdown to FPL's price
// change at 00:00 UK beside a few facts about the list, then a strip of
// today showing when the sync runs, so you can see the last runs before 00:00.

import { countdownText, secondsUntilUkMidnight, syncTimesOnUkDay, ukDayShare, ukTime } from "@/lib/priceClock";
import { useNow } from "./useNow";

const DAY_MARKS = ["00:00", "06:00", "12:00", "18:00", "00:00"];

interface PriceClockCardProps {
  listed: number; // players in the Price Watch list
  locked: number; // of those, players whose price FPL has locked
  historyDays: number | null; // days of history behind our forecast, null before it shows
}

export function PriceClockCard({ listed, locked, historyDays }: PriceClockCardProps) {
  const now = useNow(1000);
  return (
    <section className="ds-card pw-clock">
      <div className="ds-card-head">
        <h2 className="ds-title">
          Next price change<span className="ds-title-meta">00:00 UK</span>
        </h2>
        <span className="ds-head-note">FPL changes prices once a day</span>
      </div>
      <div className="pw-clock-body">
        <div className="pw-clock-figure">
          <span className="ds-giant pw-countdown" role="timer" aria-label="Time until prices change">
            {now ? countdownText(secondsUntilUkMidnight(now)) : "--:--:--"}
          </span>
          <span className="ds-label">Until prices change</span>
        </div>
        <dl className="pw-clock-facts">
          <div>
            <dt>Players listed</dt>
            <dd>{listed}</dd>
          </div>
          <div>
            <dt>Prices locked</dt>
            <dd>{locked}</dd>
          </div>
          <div>
            <dt>Forecast data</dt>
            <dd>{historyDays === null ? "Under 7 days" : `${historyDays} days`}</dd>
          </div>
        </dl>
        <SyncDay now={now} />
      </div>
    </section>
  );
}

// Today from midnight to midnight: the part gone is filled, each sync is a
// tick (lit once it has run), and a marker shows now.
function SyncDay({ now }: { now: Date | null }) {
  const syncs = now ? syncTimesOnUkDay(now) : [];
  return (
    <div className="pw-day">
      <div className="pw-day-head">
        <span className="ds-label">Syncs today, UK time</span>
        <span className="pw-day-count">{now ? `${syncs.filter((time) => time <= now).length} of ${syncs.length} run` : ""}</span>
      </div>
      <div className="pw-day-track">
        {now && <span className="pw-day-gone" style={{ width: `${ukDayShare(now) * 100}%` }} />}
        {syncs.map((time) => (
          <span
            key={time.toISOString()}
            className={`pw-day-tick${now && time <= now ? " pw-day-tick-done" : ""}`}
            style={{ left: `${ukDayShare(time) * 100}%` }}
            title={`Sync at ${ukTime(time)}`}
          />
        ))}
        {now && <span className="pw-day-now" style={{ left: `${ukDayShare(now) * 100}%` }} title={`Now, ${ukTime(now)}`} />}
      </div>
      <div className="pw-day-axis" aria-hidden="true">
        {DAY_MARKS.map((mark, index) => <span key={index}>{mark}</span>)}
      </div>
      <p className="pw-day-note">Four runs in the last two hours catch FPL&apos;s final numbers before the change.</p>
    </div>
  );
}
