import type { NextConfig } from 'next';

function resolveBackendOrigin(): string {
  const raw =
    process.env.BACKEND_API_ORIGIN?.trim() ||
    process.env.NEXT_PUBLIC_API_URL?.trim() ||
    process.env.NEXT_PUBLIC_API_BASE_URL?.trim() ||
    'http://localhost:4000';

  return raw.replace(/\/+$/, '').replace(/\/api\/v1$/, '');
}

const backendOrigin = resolveBackendOrigin();

const nextConfig: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  transpilePackages: ['@thanhgaming/contracts'],
  async rewrites() {
    return [
      {
        source: '/api/v1/:path*',
        destination: `${backendOrigin}/api/v1/:path*`,
      },
    ];
  },
};

export default nextConfig;
