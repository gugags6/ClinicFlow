/**
 * Background worker process: `npm run worker`.
 * Runs directly on the host with Node (no Docker or message broker needed): the queue lives in
 * PostgreSQL and delivery uses the mock email/SMS transports.
 */
import { hostname } from "node:os";
import { loadEnvConfig } from "@next/env";

loadEnvConfig(process.cwd());

async function main() {
  // Imported after the environment is loaded so the Prisma client sees DATABASE_URL.
  const { prisma } = await import("@/lib/db");
  const { createTransports } = await import("@/lib/notifications/transport");
  const { runWorker } = await import("./notification-worker");

  const workerId = `${hostname()}:${process.pid}`;
  const controller = new AbortController();
  for (const signal of ["SIGINT", "SIGTERM"] as const) {
    process.on(signal, () => {
      console.log(`[worker ${workerId}] ${signal} received, finishing current batch…`);
      controller.abort();
    });
  }

  console.log(`[worker ${workerId}] started (transport: ${process.env.NOTIFICATION_TRANSPORT ?? "mock"})`);
  await runWorker({
    workerId,
    transports: createTransports(),
    pollIntervalMs: Number(process.env.WORKER_POLL_INTERVAL_MS ?? 2000),
    signal: controller.signal,
    log: (msg) => console.log(`[worker ${workerId}] ${msg}`),
  });
  await prisma.$disconnect();
  console.log(`[worker ${workerId}] stopped`);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
