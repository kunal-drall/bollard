import type { NextConfig } from "next";
import { createMDX } from "fumadocs-mdx/next";

const nextConfig: NextConfig = {
  /* config options here */
  cacheComponents: true,
  partialPrefetching: true,
  turbopack: {
    // @anchor-lang/core's browser build references require("fs") inside NodeWallet; stub it for the client bundle.
    resolveAlias: {
      fs: { browser: "./src/lib/shims/empty.ts" },
    },
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

// Fumadocs MDX (docs): compiles content/docs and generates .source on dev/build.
// It merges its own turbopack rules after the ones above and keeps every other option.
// `macro: false`: the docs don't use fumadocs-mdx/macro, so skip its loader on every JS/TS file.
const withMDX = createMDX({ macro: false });

export default withMDX(nextConfig);
