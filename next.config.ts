import type { NextConfig } from "next";

// Cache Components is intentionally left off: almost every route serves live
// match data, so request-time rendering is the simpler, more explainable model.
const nextConfig: NextConfig = {
  // `ws` uses optional native addons; keep it out of the server bundle.
  serverExternalPackages: ["ws", "ioredis"],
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
