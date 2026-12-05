/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  // Next 16.4 writes its own AGENTS.md into web/ on `next dev`. This project
  // keeps its rules in CLAUDE.md, so that is switched off.
  agentRules: false,
  // The season roadmap was folded into the Chip Planner on 5 December 2026,
  // so old links to its page land on the Chips page's roadmap section.
  async redirects() {
    return [{ source: "/roadmap", destination: "/chips#roadmap", permanent: false }];
  },
};

export default nextConfig;
