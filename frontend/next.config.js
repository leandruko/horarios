/** @type {import('next').NextConfig} */
const isBuild = process.env.npm_lifecycle_event === 'build';

const nextConfig = {
  ...(isBuild
    ? {
        output: 'export',
        trailingSlash: true,
        images: { unoptimized: true },
      }
    : {
        async rewrites() {
          return [
            {
              source: '/api-backend/:path*',
              destination: 'http://127.0.0.1:8000/:path*',
            },
          ];
        },
      }),
};

module.exports = nextConfig;


