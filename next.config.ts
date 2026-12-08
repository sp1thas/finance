import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  serverExternalPackages: ["better-sqlite3", "exceljs", "unzipper"],
  // The Docker build sets this to get a self-contained server (.next/standalone) without the full
  // node_modules. Native installs keep the default output so `npm start` works as before.
  ...(process.env.PENNYLOOM_STANDALONE === "1" ? { output: "standalone" as const } : {}),
};

export default nextConfig;
