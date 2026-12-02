import { randomBytes } from "node:crypto";

/**
 * Throw-away password for tests, generated at runtime so no credential is ever stored in the
 * repository. It satisfies the password policy (≥ 10 characters, a letter and a digit).
 */
export function generateTestPassword(): string {
  return `Tp-${randomBytes(8).toString("hex")}-1`;
}

/** One password per test process, shared by fixtures and assertions in the same run. */
export const TEST_PASSWORD = generateTestPassword();
