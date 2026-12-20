/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  // Next 16.4 writes its own AGENTS.md into web/ on `next dev`. This project
  // keeps its rules in CLAUDE.md, so that is switched off.
  agentRules: false,
  // Pages folded into others on 5 December 2026: the season roadmap into the
  // Chip Planner and the likely lineups into Fixtures. Old links land on
  // the section that replaced them. Mini-leagues were replaced by the top
  // managers on 18 December 2026. The Planner became the home page on 19
  // December 2026; the redirect keeps ?buy=, ?sell= and ?captain=. Live and
  // the Review became the Gameweek page on 20 December 2026.
  async redirects() {
    return [
      { source: "/roadmap", destination: "/chips#roadmap", permanent: false },
      { source: "/lineups", destination: "/fixtures#lineups", permanent: false },
      { source: "/leagues", destination: "/top", permanent: false },
      { source: "/planner", destination: "/", permanent: false },
      { source: "/live", destination: "/gameweek#live", permanent: false },
      { source: "/review", destination: "/gameweek#review", permanent: false },
    ];
  },
};

export default nextConfig;
