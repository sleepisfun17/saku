import type { NextConfig } from "next";

const development = process.env.NODE_ENV === "development";

// Next's startup scripts and the theme script are inline, so scripts need 'unsafe-inline'. Development also needs eval and
// the hot reload socket. Saku is often served over plain HTTP on a LAN, so nothing here may force HTTPS.
const contentSecurityPolicy = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${development ? " 'unsafe-eval'" : ""}`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data:",
  `connect-src 'self'${development ? " ws:" : ""}`,
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join("; ");

const config: NextConfig = {
  poweredByHeader: false,
  headers: async () => [{ source: "/:path*", headers: [
    { key: "Content-Security-Policy", value: contentSecurityPolicy },
    { key: "X-Frame-Options", value: "DENY" },
    { key: "X-Content-Type-Options", value: "nosniff" },
    { key: "Referrer-Policy", value: "same-origin" },
  ] }],
  output: "standalone",
  outputFileTracingRoot: __dirname,
  serverExternalPackages: ["better-sqlite3"],
  outputFileTracingIncludes: { "/*": ["./drizzle/**/*"] },
  // src/proxy.ts makes Next buffer request bodies, cut off at 10 MB by default. Leave room for a 128 MB backup.
  experimental: { proxyClientMaxBodySize: "130mb" },
};

export default config;
