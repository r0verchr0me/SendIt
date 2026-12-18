import type { NextConfig } from "next";


const nextConfig: NextConfig = {
  // Self-hosted: files and avatars are served by the app itself; protected
  // files need the visitor's cookies, so images are not proxied by the optimizer.
  images: {
    unoptimized: true,
  },
};


export default nextConfig;
