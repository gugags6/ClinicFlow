import { notFound, redirect } from "next/navigation";
import { ForbiddenError, NotFoundError } from "./errors";

/** Maps service errors raised while rendering a page to the matching Next.js response. */
export function handlePageError(error: unknown): never {
  if (error instanceof NotFoundError) notFound();
  if (error instanceof ForbiddenError) redirect("/forbidden");
  throw error;
}
