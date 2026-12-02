import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  serverExternalPackages: [
    "pdfjs-dist",
    "exceljs",
    "mammoth",
    "playwright",
    "jszip",
    "@prisma/client",
    "prisma",
  ],
  eslint: { ignoreDuringBuilds: true },
};

export default nextConfig;
