import type { NextConfig } from 'next';

const isDev = process.env.NODE_ENV !== 'production';

const nextConfig: NextConfig = {
  output: 'standalone',
  // Avoid dev/prod build artifact collisions (e.g. missing chunk modules).
  distDir: isDev ? '.next-dev' : '.next',
};

export default nextConfig;
