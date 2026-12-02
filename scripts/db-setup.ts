/**
 * Prepares a NATIVE PostgreSQL installation (no Docker):  npm run db:setup
 *
 * Connects with an administrator account (PG_ADMIN_URL, e.g. the "postgres" superuser created by
 * the PostgreSQL installer) and, idempotently:
 *   1. creates the application role from DATABASE_URL (LOGIN, CREATEDB — CREATEDB lets
 *      `prisma migrate dev` create its temporary shadow database),
 *   2. creates the development database (DATABASE_URL) and the test database (TEST_DATABASE_URL),
 *   3. enables the btree_gist extension in both (needed by the double-booking exclusion constraints).
 * Afterwards run `npm run db:deploy` and `npm run db:seed`.
 */
import { loadEnvConfig } from "@next/env";
import { Client } from "pg";

loadEnvConfig(process.cwd());

function required(name: string): URL {
  const value = process.env[name];
  if (!value) {
    console.error(`Missing ${name}. Copy .env.example to .env and fill it in.`);
    process.exit(1);
  }
  return new URL(value);
}

const ident = (s: string) => `"${s.replace(/"/g, '""')}"`;
const literal = (s: string) => `'${s.replace(/'/g, "''")}'`;

async function main() {
  const admin = required("PG_ADMIN_URL");
  const app = required("DATABASE_URL");
  const test = process.env.TEST_DATABASE_URL ? new URL(process.env.TEST_DATABASE_URL) : null;

  const role = decodeURIComponent(app.username);
  const password = decodeURIComponent(app.password);
  if (!password) {
    console.error(
      "DATABASE_URL has no password. Choose one for the app role and put it after the user name: " +
        "postgresql://clinicflow:<password>@localhost:5432/clinicflow (same in TEST_DATABASE_URL).",
    );
    process.exit(1);
  }
  const databases = [app, test].filter((u): u is URL => u !== null).map((u) => u.pathname.replace(/^\//, ""));

  const adminClient = new Client({ connectionString: admin.toString() });
  await adminClient.connect();
  try {
    const roleExists = await adminClient.query("SELECT 1 FROM pg_roles WHERE rolname = $1", [role]);
    if (roleExists.rowCount === 0) {
      await adminClient.query(`CREATE ROLE ${ident(role)} LOGIN CREATEDB PASSWORD ${literal(password)}`);
      console.log(`✔ created role ${role}`);
    } else {
      await adminClient.query(`ALTER ROLE ${ident(role)} LOGIN CREATEDB PASSWORD ${literal(password)}`);
      console.log(`✔ role ${role} exists (password and privileges refreshed)`);
    }

    for (const db of databases) {
      const exists = await adminClient.query("SELECT 1 FROM pg_database WHERE datname = $1", [db]);
      if (exists.rowCount === 0) {
        await adminClient.query(`CREATE DATABASE ${ident(db)} OWNER ${ident(role)}`);
        console.log(`✔ created database ${db}`);
      } else {
        console.log(`✔ database ${db} exists`);
      }
      const dbUrl = new URL(admin.toString());
      dbUrl.pathname = `/${db}`;
      const dbClient = new Client({ connectionString: dbUrl.toString() });
      await dbClient.connect();
      try {
        await dbClient.query("CREATE EXTENSION IF NOT EXISTS btree_gist");
        await dbClient.query(`GRANT ALL ON SCHEMA public TO ${ident(role)}`);
        console.log(`  ✔ btree_gist enabled in ${db}`);
      } finally {
        await dbClient.end();
      }
    }
  } finally {
    await adminClient.end();
  }
  console.log("\nNext: npm run db:deploy && npm run db:seed");
}

main().catch((error) => {
  console.error(`Database setup failed: ${error instanceof Error ? error.message : error}`);
  process.exit(1);
});
