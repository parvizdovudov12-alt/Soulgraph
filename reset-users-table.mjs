import { withDb } from "./scripts/db.mjs";
import { assertResetAllowed } from "./scripts/reset-guard.mjs";

const decision = assertResetAllowed({
  nodeEnv: process.env.NODE_ENV,
  args: process.argv.slice(2),
});

if (!decision.ok) {
  console.error(decision.reason);
  process.exit(1);
}

await withDb(async (client) => {
  await client.query("drop table if exists public.users cascade");
  console.log("DROPPED_PUBLIC_USERS");
});
