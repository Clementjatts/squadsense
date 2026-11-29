/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  // Next 16.4 writes its own AGENTS.md into web/ on `next dev`. This project
  // keeps its rules in CLAUDE.md, so that is switched off.
  agentRules: false,
};

export default nextConfig;
