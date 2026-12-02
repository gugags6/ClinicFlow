import { Prisma, type Notification } from "@prisma/client";
import { prisma } from "@/lib/db";
import type { TransportMap } from "@/lib/notifications/transport";

/**
 * Background worker for the PostgreSQL-backed notification queue.
 *
 * Claiming uses `FOR UPDATE SKIP LOCKED`, so any number of worker processes can run side by side:
 * each due row is claimed by exactly one worker. A row whose worker died mid-delivery (PROCESSING
 * with a lock older than `lockTimeoutMs`) is reclaimed. Failed deliveries are retried with
 * exponential backoff until `maxAttempts`, then marked FAILED.
 *
 * Delivery semantics are at-least-once (a crash between "provider accepted" and "row marked SENT"
 * re-sends after the lock times out); the row id is passed to the transport as an idempotency key.
 */

export interface WorkerOptions {
  workerId: string;
  transports: TransportMap;
  batchSize?: number;
  lockTimeoutMs?: number;
  baseBackoffMs?: number;
  now?: () => Date;
}

export interface BatchResult {
  claimed: number;
  sent: number;
  retried: number;
  failed: number;
}

export function backoffMs(attempt: number, base = 30_000): number {
  return Math.min(base * 2 ** Math.max(0, attempt - 1), 60 * 60_000);
}

/** Atomically claims up to `batchSize` due jobs for this worker. */
export async function claimBatch(opts: WorkerOptions): Promise<Notification[]> {
  const now = (opts.now ?? (() => new Date()))();
  const staleBefore = new Date(now.getTime() - (opts.lockTimeoutMs ?? 5 * 60_000));
  return prisma.$queryRaw<Notification[]>(Prisma.sql`
    UPDATE "Notification"
       SET "status" = 'PROCESSING', "lockedAt" = ${now}, "lockedBy" = ${opts.workerId},
           "attempts" = "attempts" + 1, "updatedAt" = ${now}
     WHERE "id" IN (
       SELECT "id" FROM "Notification"
        WHERE ("status" = 'PENDING' AND "runAt" <= ${now})
           OR ("status" = 'PROCESSING' AND "lockedAt" < ${staleBefore})
        ORDER BY "runAt", "id"
        LIMIT ${opts.batchSize ?? 20}
        FOR UPDATE SKIP LOCKED
     )
     RETURNING *`);
}

export async function processBatch(opts: WorkerOptions): Promise<BatchResult> {
  const jobs = await claimBatch(opts);
  const result: BatchResult = { claimed: jobs.length, sent: 0, retried: 0, failed: 0 };
  const now = opts.now ?? (() => new Date());

  for (const job of jobs) {
    try {
      const { providerMessageId } = await opts.transports[job.channel].send({
        notificationId: job.id,
        channel: job.channel,
        to: job.recipient,
        subject: job.subject,
        body: job.body,
      });
      // Only the worker holding the lock may complete the job.
      await prisma.notification.updateMany({
        where: { id: job.id, lockedBy: opts.workerId, status: "PROCESSING" },
        data: { status: "SENT", sentAt: now(), providerMessageId, lockedAt: null, lockedBy: null, lastError: null },
      });
      result.sent++;
    } catch (error) {
      const message = (error instanceof Error ? error.message : String(error)).slice(0, 500);
      const exhausted = job.attempts >= job.maxAttempts;
      await prisma.notification.updateMany({
        where: { id: job.id, lockedBy: opts.workerId, status: "PROCESSING" },
        data: exhausted
          ? { status: "FAILED", lastError: message, lockedAt: null, lockedBy: null }
          : {
              status: "PENDING",
              lastError: message,
              lockedAt: null,
              lockedBy: null,
              runAt: new Date(now().getTime() + backoffMs(job.attempts, opts.baseBackoffMs)),
            },
      });
      if (exhausted) result.failed++;
      else result.retried++;
    }
  }
  return result;
}

/** Polls the queue until `signal` is aborted. */
export async function runWorker(
  opts: WorkerOptions & { pollIntervalMs?: number; signal: AbortSignal; log?: (msg: string) => void },
): Promise<void> {
  const log = opts.log ?? (() => {});
  while (!opts.signal.aborted) {
    let result: BatchResult | null = null;
    try {
      result = await processBatch(opts);
      if (result.claimed > 0) {
        log(`claimed=${result.claimed} sent=${result.sent} retried=${result.retried} failed=${result.failed}`);
      }
    } catch (error) {
      log(`batch error: ${error instanceof Error ? error.message : String(error)}`);
    }
    // Drain quickly while there is work; otherwise sleep.
    if (!result || result.claimed < (opts.batchSize ?? 20)) {
      await new Promise<void>((resolve) => {
        const t = setTimeout(resolve, opts.pollIntervalMs ?? 2_000);
        opts.signal.addEventListener("abort", () => (clearTimeout(t), resolve()), { once: true });
      });
    }
  }
}
