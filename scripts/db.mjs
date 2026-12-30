import "dotenv/config";
import pg from "pg";

export function requireDatabaseUrl() {
  const connectionString = process.env.DATABASE_URL?.trim();
  if (!connectionString) {
    const error = new Error(
      "DATABASE_URL is not set. Export it or put it in .env. These scripts do not store a database password.",
    );
    error.code = "MISSING_DATABASE_URL";
    throw error;
  }

  return connectionString;
}

function redact(message, connectionString) {
  if (!connectionString) {
    return message;
  }

  return message.split(connectionString).join("[redacted-database-url]");
}

export function createDbClient() {
  const connectionString = requireDatabaseUrl();
  const sslDisabled = process.env.DB_SSL === "false";

  return new pg.Client({
    connectionString,
    ssl: sslDisabled ? undefined : { rejectUnauthorized: process.env.DB_SSL_REJECT_UNAUTHORIZED !== "false" },
    connectionTimeoutMillis: 10_000,
  });
}

export async function withDb(run) {
  let connectionString = "";

  try {
    connectionString = requireDatabaseUrl();
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exit(1);
  }

  const client = createDbClient();

  try {
    await client.connect();
    await run(client);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.error(redact(message, connectionString));
    process.exitCode = 1;
  } finally {
    await client.end().catch(() => {});
  }
}
