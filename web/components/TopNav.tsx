"use client";

// The header on every page: logo, page links and the gameweek deadline.
// It's a client component because it highlights the page you're on, and
// the green pill slides between links when you change page. On phones
// the page links are hidden and BottomNav's tab bar is used instead.

import { motion } from "motion/react";
import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { formatCountdown, formatDeadline } from "@/lib/format";
import { BottomNav } from "./BottomNav";
import { BrandMark } from "./BrandMark";
import { AccountMenu } from "./AccountMenu";
import { SearchPalette } from "./SearchPalette";

const PAGES = [
  { label: "Dashboard", href: "/" },
  { label: "Planner", href: "/planner" },
  { label: "Fixtures", href: "/fixtures" },
  { label: "Prices", href: "/prices" },
  { label: "Chips", href: "/chips" },
  { label: "Top managers", href: "/top" },
  { label: "Review", href: "/review" },
  { label: "Live", href: "/live" },
];

interface TopNavProps {
  gameweek: number;
  deadline: string;
}

// Time left to the deadline ("1d 14h 22m"), redrawn every 30 seconds. The
// server and the first browser paint show the day and time instead, since
// "now" differs between them; the box has a fixed width so nothing moves.
function useCountdown(deadline: string): string {
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(timer);
  }, []);
  return now === null ? formatDeadline(deadline) : formatCountdown(deadline, now);
}

export function TopNav({ gameweek, deadline }: TopNavProps) {
  const pathname = usePathname();
  const countdown = useCountdown(deadline);
  return (
    <header className="topnav">
      <Link href="/" className="topnav-brand" aria-label="SquadSense home">
        <BrandMark size={40} />
        <span className="topnav-wordmark">SquadSense</span>
      </Link>
      <nav className="topnav-links" aria-label="Main">
        {PAGES.map((page) => {
          const isActive = pathname === page.href;
          return (
            <Link key={page.href} href={page.href} className="topnav-link" aria-current={isActive ? "page" : undefined}>
              {isActive && (
                <motion.span className="topnav-pill" layoutId="topnav-active-pill" aria-hidden="true" transition={{ type: "spring", stiffness: 420, damping: 38 }} />
              )}
              <span className="topnav-label">{page.label}</span>
            </Link>
          );
        })}
      </nav>
      <SearchPalette />
      <AccountMenu />
      <div className="topnav-deadline">
        <span className="topnav-dot" aria-hidden="true" />
        {/* On phones only "GW13" shows; the word "deadline" is hidden to save room. */}
        <span className="topnav-deadline-label">
          GW{gameweek}
          <span className="topnav-deadline-word"> deadline</span>
        </span>
        <b title={formatDeadline(deadline)}>{countdown}</b>
      </div>
      <BottomNav />
    </header>
  );
}
