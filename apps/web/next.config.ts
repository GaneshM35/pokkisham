import type { NextConfig } from 'next';

const securityHeaders = [
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'X-Frame-Options', value: 'DENY' },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=(), payment=()' },
  { key: 'Strict-Transport-Security', value: 'max-age=63072000; includeSubDomains' },
];

const nextConfig: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  experimental: {
    // Document uploads are capped at 20 MB; leave room for multipart framing.
    proxyClientMaxBodySize: '22mb',
  },
  transpilePackages: [
    '@pokkisham/api-client',
    '@pokkisham/business-logic',
    '@pokkisham/demo-data',
    '@pokkisham/shared-types',
    '@pokkisham/ui-tokens',
    '@pokkisham/validation',
  ],
  async headers() {
    return [{ source: '/:path*', headers: securityHeaders }];
  },
};

export default nextConfig;
