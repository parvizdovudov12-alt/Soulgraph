import { withDb } from "./scripts/db.mjs";

await withDb(async (client) => {
  const result = await client.query(
    "select table_name from information_schema.tables where table_schema='public' order by table_name",
  );
  console.log(JSON.stringify(result.rows, null, 2));
});
