import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  cacheComponents: true,
  allowedDevOrigins: ["192.168.1.7"],
  distDir: process.env.TRUST_CORE_NEXT_DIST_DIR || ".next",
  partialPrefetching: true,
  experimental: {
    agentFeedback: true,
    agentUpgrade: "security",
  },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
