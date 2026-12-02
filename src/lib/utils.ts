import { clsx, type ClassValue } from "clsx";
import type { Paginated } from "@/types";

export function cn(...inputs: ClassValue[]): string {
  return clsx(inputs);
}

export const DEFAULT_PAGE_SIZE = 10;

export function parsePage(value: unknown): number {
  const n = Number(Array.isArray(value) ? value[0] : value);
  return Number.isInteger(n) && n > 0 ? n : 1;
}

export function paginate<T>(items: T[], total: number, page: number, pageSize: number): Paginated<T> {
  return { items, total, page, pageSize, pageCount: Math.max(1, Math.ceil(total / pageSize)) };
}

/** Normalises optional form text: trims and converts blank strings to null for storage. */
export function blankToNull(value: string | null | undefined): string | null {
  const v = value?.trim();
  return v ? v : null;
}

/** Reads a single string value from Next.js searchParams. */
export function param(value: string | string[] | undefined): string | undefined {
  const v = Array.isArray(value) ? value[0] : value;
  return v && v.length > 0 ? v : undefined;
}
