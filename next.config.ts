import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  // mysql2 và exceljs chạy ở server, không cần bundle
  serverExternalPackages: ['mysql2', 'exceljs'],
};

export default nextConfig;
