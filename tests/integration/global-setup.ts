import { execSync } from "node:child_process";
import { assertTestDatabaseUrl } from "../test-database";

/**
 * Brings the isolated test database schema up to date before the integration run. Uses the
 * non-destructive `migrate deploy`; each test then clears the tables it needs (see helpers.ts).
 */
export default function setup() {
  const url = assertTestDatabaseUrl(process.env.CLINICFLOW_TEST_DATABASE_URL);
  execSync("npx prisma migrate deploy", { stdio: "inherit", env: { ...process.env, DATABASE_URL: url } });
}
