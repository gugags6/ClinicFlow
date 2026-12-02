import { Prisma } from "@prisma/client";
import { prisma } from "./db";
import { AppError, normalizeError } from "./errors";

const MAX_RETRIES = 3;

/** Deadlocks and serialization failures are transient: the whole transaction can safely be retried. */
function isTransient(error: unknown): boolean {
  if (error instanceof AppError) return false;
  if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2034") return true;
  const message = error instanceof Error ? error.message : "";
  return /deadlock detected|could not serialize access|40P01|40001/.test(message);
}

/**
 * Runs `fn` in an interactive transaction and converts any failure (including database constraint
 * violations such as overlapping-appointment exclusion constraints) into a typed AppError.
 *
 * Under heavy concurrency, transactions are retried (with jittered backoff) on deadlocks and
 * serialization failures, and wait up to `maxWait` for a pooled connection instead of failing fast.
 */
export async function transaction<T>(fn: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await prisma.$transaction(fn, { maxWait: 20_000, timeout: 30_000 });
    } catch (error) {
      if (attempt < MAX_RETRIES && isTransient(error)) {
        await new Promise((r) => setTimeout(r, 10 * attempt + Math.random() * 40));
        continue;
      }
      throw normalizeError(error);
    }
  }
}

/** Injectable clock so time-dependent rules can be tested deterministically. */
export const clock = {
  now: (): Date => new Date(),
};
