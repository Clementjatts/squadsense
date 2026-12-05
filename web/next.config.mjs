/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  // Next 16.4 writes its own AGENTS.md into web/ on `next dev`. This project
  // keeps its rules in CLAUDE.md, so that is switched off.
  agentRules: false,
  // Pages folded into others on 5 December 2026: the season roadmap into the
  // Chip Planner and the likely lineups into Fixtures. Old links land on
  // the section that replaced them.
  async redirects() {
    return [
      { source: "/roadmap", destination: "/chips#roadmap", permanent: false },
      { source: "/lineups", destination: "/fixtures#lineups", permanent: false },
    ];
  },
};

export default nextConfig;
