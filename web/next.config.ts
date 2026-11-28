import type { NextConfig } from "next";

/** Where the backend listens: in the Docker image both run in one container; locally `pnpm demo` on :4000. */
const backend = process.env.BACKEND_URL ?? "http://127.0.0.1:4000";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  transpilePackages: ["@eq/shared"],
  // one domain: the browser calls /api/* and /uploads/* here, and Next forwards them to the backend
  async rewrites() {
    return [
      { source: "/api/:path*", destination: `${backend}/api/:path*` },
      { source: "/uploads/:path*", destination: `${backend}/uploads/:path*` },
    ];
  },
};

export default nextConfig;
