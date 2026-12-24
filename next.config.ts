import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  /* config options here */
  cacheComponents: true,
  partialPrefetching: true,
  // both files are read at run time by path, so file tracing is told to ship them
  outputFileTracingIncludes: { "/api/jobs": ["./data/snapshot.json", "./data/vectors.bin"] },
  // no script policy: it needs a nonce on each request, and the page is static
  headers: async () => [{
    source: "/:path*",
    headers: [
      { key: "Content-Security-Policy", value: "frame-ancestors 'none'; object-src 'none'; base-uri 'none'" },
      { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
    ],
  }],
};

export default nextConfig;
