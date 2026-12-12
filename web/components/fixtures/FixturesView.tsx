"use client";

// The Fixtures page's two views behind one switch: likely lineups for the
// coming gameweek, or the fixture ticker for the weeks after. Both stay
// mounted, so a picked match or ticker window survives switching back.
// The address keeps #lineups or #ticker, so old links and the /lineups
// redirect still open the right view.

import { useEffect, useState, type ReactNode } from "react";

type View = "lineups" | "ticker";

interface FixturesViewProps {
  lineups: ReactNode;
  ticker: ReactNode;
}

const VIEWS: { value: View; label: string }[] = [
  { value: "lineups", label: "Likely lineups" },
  { value: "ticker", label: "Fixture ticker" },
];

// The view named in the address, or likely lineups when none is.
function viewFromHash(hash: string): View {
  return hash === "#ticker" ? "ticker" : "lineups";
}

export function FixturesView({ lineups, ticker }: FixturesViewProps) {
  const [view, setView] = useState<View>("lineups");

  // The hash is only known in the browser, so read it after the first paint.
  useEffect(() => {
    setView(viewFromHash(window.location.hash));
  }, []);

  // Switches view and writes it into the address without adding history.
  const pick = (next: View) => {
    setView(next);
    window.history.replaceState(null, "", `#${next}`);
  };

  return (
    <>
      <div className="fx-switch" role="group" aria-label="Fixtures view">
        {VIEWS.map((option) => (
          <button key={option.value} type="button" className="fx-switch-option" aria-pressed={view === option.value}
            onClick={() => pick(option.value)}>
            {option.label}
          </button>
        ))}
      </div>
      <div className="fx-view" hidden={view !== "lineups"}>{lineups}</div>
      <div className="fx-view" hidden={view !== "ticker"}>{ticker}</div>
    </>
  );
}
