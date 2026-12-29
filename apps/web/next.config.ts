import type { NextConfig } from "next";

const config: NextConfig = {
  transpilePackages: [
    "@ha-manager/auth",
    "@ha-manager/db",
    "@ha-manager/ui",
    "@ha-manager/contracts",
    "@ha-manager/orchestration",
    "@ha-manager/ssh-executor",
  ],
  serverExternalPackages: ["better-sqlite3"],
  agentRules: false,
  experimental: { cpus: 2, agentUpgrade: false },
};
export default config;
