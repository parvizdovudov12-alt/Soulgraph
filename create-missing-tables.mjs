import { withDb } from "./scripts/db.mjs";

await withDb(async (client) => {
  await client.query(`CREATE TABLE IF NOT EXISTS user_relationships (
  id varchar PRIMARY KEY,
  follower_id varchar NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  followed_id varchar NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  status text NOT NULL DEFAULT 'accepted',
  created_at timestamp DEFAULT now(),
  updated_at timestamp DEFAULT now()
)`);
  await client.query(`CREATE TABLE IF NOT EXISTS user_sessions (
  sid varchar NOT NULL COLLATE "default",
  sess json NOT NULL,
  expire timestamp(6) NOT NULL,
  CONSTRAINT session_pkey PRIMARY KEY (sid)
)`);
  await client.query("CREATE INDEX IF NOT EXISTS IDX_session_expire ON user_sessions (expire)");
  console.log("MISSING_TABLES_READY");
});
