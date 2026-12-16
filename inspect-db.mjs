import { withDb } from "./scripts/db.mjs";

await withDb(async (client) => {
  const tables = await client.query(`
    select table_name
    from information_schema.tables
    where table_schema = 'public'
    order by table_name
  `);
  console.log(JSON.stringify(tables.rows, null, 2));

  const usersColumns = await client.query(`
    select column_name, data_type
    from information_schema.columns
    where table_schema = 'public' and table_name = 'users'
    order by ordinal_position
  `);
  console.log("USERS_COLUMNS");
  console.log(JSON.stringify(usersColumns.rows, null, 2));
});
