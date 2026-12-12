"use client";

// The current time, refreshed every `intervalMs`. It starts as null so the
// server's HTML and the browser's first render match; the clock appears
// once the page has loaded.

import { useEffect, useState } from "react";

export function useNow(intervalMs: number): Date | null {
  const [now, setNow] = useState<Date | null>(null);
  useEffect(() => {
    const update = () => setNow(new Date());
    update();
    const timer = setInterval(update, intervalMs);
    return () => clearInterval(timer);
  }, [intervalMs]);
  return now;
}
