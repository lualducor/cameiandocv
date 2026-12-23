import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  /* config options here */
  cacheComponents: true,
  partialPrefetching: true,
  // both files are read at run time by path, so file tracing is told to ship them
  outputFileTracingIncludes: { "/api/jobs": ["./data/snapshot.json", "./data/vectors.bin"] },
};

export default nextConfig;
