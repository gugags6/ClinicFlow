import path from "node:path";
import { loadEnv } from "vite";
import { defineConfig } from "vitest/config";

const env = loadEnv("test", process.cwd(), "");
const testDatabaseUrl =
  env.TEST_DATABASE_URL ?? "postgresql://clinicflow:clinicflow@localhost:5432/clinicflow_test?schema=public";

// Global setup runs in the main process, where per-project `env` is not applied.
process.env.CLINICFLOW_TEST_DATABASE_URL = testDatabaseUrl;

const alias = { "@": path.resolve(process.cwd(), "src") };

export default defineConfig({
  resolve: { alias },
  test: {
    projects: [
      {
        resolve: { alias },
        test: {
          name: "unit",
          include: ["tests/unit/**/*.test.ts"],
          environment: "node",
        },
      },
      {
        resolve: { alias },
        test: {
          name: "integration",
          include: ["tests/integration/**/*.test.ts"],
          environment: "node",
          globalSetup: ["tests/integration/global-setup.ts"],
          // Tests share one database: run files sequentially for deterministic state.
          fileParallelism: false,
          testTimeout: 30_000,
          hookTimeout: 60_000,
          env: { DATABASE_URL: testDatabaseUrl, NODE_ENV: "test" },
        },
      },
    ],
  },
});
