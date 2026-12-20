import type { NextConfig } from 'next';
const nextConfig: NextConfig = {
  // v6.0 load optimizations: gzip HTML/JS responses, hide the framework
  // banner, serve modern image formats with a long cache TTL when the
  // dashboard uses next/image, and send conservative security headers on
  // every response (the preview renderer must stay frameable in the
  // same-origin editor, so no X-Frame-Options here).
  compress: true,
  poweredByHeader: false,
  reactStrictMode: true,
  serverExternalPackages: ['sharp'],
  experimental: {
    serverActions: { allowedOrigins: ['localhost:3000'] },
    // v7.1: tree-shake the two big icon/date barrels (smaller client bundles).
    optimizePackageImports: ['lucide-react', 'date-fns'],
  },
  images: {
    remotePatterns: [{ protocol: 'https', hostname: '**' }],
    formats: ['image/avif', 'image/webp'],
    minimumCacheTTL: 86400,
  },
  async headers() {
    return [{
      source: '/:path*',
      headers: [
        { key: 'X-Content-Type-Options', value: 'nosniff' },
        { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
      ],
    }];
  },
};
export default nextConfig;
