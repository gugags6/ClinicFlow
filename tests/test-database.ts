/**
 * Safety guard shared by integration and end-to-end tests: test helpers delete data, so they must only
 * ever run against a dedicated test database (its name must contain "test").
 */
export function assertTestDatabaseUrl(url: string | undefined): string {
  const dbName = url ? new URL(url).pathname.replace(/^\//, "") : "";
  if (!url || !/test/i.test(dbName)) {
    throw new Error(
      `Refusing to run destructive test setup against "${dbName || "<unset>"}". ` +
        "Set TEST_DATABASE_URL in .env (see .env.example) to a dedicated test database whose name contains 'test'.",
    );
  }
  return url;
}
