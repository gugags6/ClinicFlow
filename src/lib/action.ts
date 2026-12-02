import { unstable_rethrow } from "next/navigation";
import { normalizeError } from "./errors";
import type { ActionResult } from "@/types";

/**
 * Centralised error handling for server actions: expected domain errors become typed results the UI
 * can render (including per-field messages); Next.js control-flow errors (redirect, notFound) pass
 * through untouched.
 */
export async function runAction<T>(fn: () => Promise<T>): Promise<ActionResult<T>> {
  try {
    return { ok: true, data: await fn() };
  } catch (error) {
    unstable_rethrow(error);
    const appError = normalizeError(error);
    return {
      ok: false,
      error: { code: appError.code, message: appError.message, fieldErrors: appError.fieldErrors },
    };
  }
}
