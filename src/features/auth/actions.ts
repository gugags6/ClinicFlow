"use server";

import { headers } from "next/headers";
import { AuthError } from "next-auth";
import { signIn, signOut } from "@/auth";
import { loginSchema } from "@/schemas/user";
import type { ActionResult } from "@/types";

/**
 * Post-login destination. Only same-origin targets are accepted (prevents open redirects); absolute
 * URLs are reduced to their path. Anything else falls back to the dashboard.
 */
async function safeCallbackUrl(value: unknown): Promise<string> {
  if (typeof value !== "string" || value.length === 0 || value.length > 2000) return "/dashboard";
  const host = (await headers()).get("host") ?? "localhost";
  let url: URL;
  try {
    url = new URL(value, `http://${host}`);
  } catch {
    return "/dashboard";
  }
  if (url.host !== host || value.startsWith("//") || value.startsWith("/\\")) return "/dashboard";
  if (url.pathname === "/login" || url.pathname.startsWith("/api/")) return "/dashboard";
  return `${url.pathname}${url.search}`;
}

export async function loginAction(input: unknown, callbackUrl?: string): Promise<ActionResult> {
  const parsed = loginSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: { code: "VALIDATION_ERROR", message: "Enter a valid email and password." } };
  }
  try {
    await signIn("credentials", { ...parsed.data, redirectTo: await safeCallbackUrl(callbackUrl) });
    return { ok: true, data: undefined };
  } catch (error) {
    if (error instanceof AuthError) {
      return { ok: false, error: { code: "UNAUTHORIZED", message: "Invalid email or password." } };
    }
    throw error; // includes the redirect thrown by a successful sign-in
  }
}

export async function logoutAction(): Promise<void> {
  await signOut({ redirectTo: "/login" });
}
