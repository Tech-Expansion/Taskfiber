/**
 * TaskFiber's pages run the visitor's Fiber node in the browser (fiber-js, vendored CKBolt library), which needs
 * cross-origin isolation for its SharedArrayBuffers. Every page gets it: TaskFiber opens no wallet popups, and its own
 * assets are same-origin (fonts are self-hosted by next/font, item images are served by the app). The CKB RPC answers
 * with CORS, which isolation allows. The one third-party embed, the template's Spline scene behind every page, is a
 * credentialless iframe, which isolation allows (components/scene/scene-background.tsx).
 */
const ISOLATION = [
  { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
  // require-corp, not credentialless: Safari has no credentialless (CKBolt next.config.mjs, same reasoning).
  { key: "Cross-Origin-Embedder-Policy", value: "require-corp" },
  { key: "Cross-Origin-Resource-Policy", value: "same-origin" },
];

/** @type {import('next').NextConfig} */
const nextConfig = {
  output: "standalone",
  turbopack: { root: import.meta.dirname },
  // The server reads data/samples at run time (process.cwd()), so file tracing would walk the whole project: keep it
  // out of the spike nodes' live stores (locked files) and everything else that is not the app.
  outputFileTracingExcludes: {
    "*": ["spikes/**", "docs/**", "tests/**", "deploy/**", "scripts/**", ".git/**", "interface.zip", "coverage/**"],
  },
  outputFileTracingIncludes: {
    "*": ["data/samples/**"],
  },
  poweredByHeader: false,
  images: { unoptimized: true },
  // Server-only packages loaded by Node at run time instead of bundled: the native SQLite module and the vendored
  // CKBolt hub code's NestJS helpers.
  serverExternalPackages: ["better-sqlite3", "@nestjs/common", "reflect-metadata", "ws"],
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          ...ISOLATION,
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
        ],
      },
    ];
  },
};

export default nextConfig;
