import type { NextConfig } from "next";

const config: NextConfig = {
  output: "standalone",
  outputFileTracingRoot: __dirname,
  serverExternalPackages: ["better-sqlite3"],
  outputFileTracingIncludes: { "/*": ["./drizzle/**/*"] },
  // src/proxy.ts makes Next buffer request bodies, cut off at 10 MB by default. Leave room for a 128 MB backup.
  experimental: { proxyClientMaxBodySize: "130mb" },
};

export default config;
