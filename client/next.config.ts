import type { NextConfig } from "next";

// OpenNext on Cloudflare does not support Cache Components / Partial
// Prefetching yet; they make the deployed Worker hang (Cloudflare 1101).
// Keep them locally, disable them for the Cloudflare build.
const onCloudflare = process.env.CF_PAGES === "1";

const nextConfig: NextConfig = {
  cacheComponents: !onCloudflare,
  partialPrefetching: !onCloudflare,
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
