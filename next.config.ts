import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  /* config options here */
  cacheComponents: true,
  partialPrefetching: true,
  // the snapshot is read at run time by path, so file tracing is told to ship it
  outputFileTracingIncludes: { "/api/jobs": ["./data/snapshot.json"] },
};

export default nextConfig;
