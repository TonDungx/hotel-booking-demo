// Applies supabase/migrations in order, then seeds an empty database.
// node scripts/db.mjs           migrate
// node scripts/db.mjs --reset   drop everything first (local databases only)
import { readFileSync, readdirSync } from "node:fs";
import { pathToFileURL } from "node:url";
import pg from "pg";

const root = new URL("../supabase/", import.meta.url);
const read = (p) => readFileSync(new URL(p, root), "utf8");

export async function migrate(url, { reset = false } = {}) {
  if (reset && !["localhost", "127.0.0.1", "db"].includes(new URL(url).hostname))
    throw new Error("--reset only works on a local database");
  const db = new pg.Client({ connectionString: url });
  await db.connect();
  try {
    if (reset)
      await db.query("drop schema public cascade; create schema public; drop schema if exists auth cascade");
    const { rows } = await db.query("select to_regnamespace('auth') is not null as has_auth");
    if (!rows[0].has_auth) await db.query(read("local/auth_shim.sql"));
    await db.query(`create table if not exists schema_migrations (name text primary key);
      alter table schema_migrations enable row level security`);
    const done = new Set((await db.query("select name from schema_migrations")).rows.map((r) => r.name));
    for (const name of readdirSync(new URL("migrations/", root)).sort()) {
      if (done.has(name)) continue;
      await db.query("begin");
      await db.query(read(`migrations/${name}`));
      await db.query("insert into schema_migrations values ($1)", [name]);
      await db.query("commit");
      console.log("applied", name);
    }
    const empty = (await db.query("select count(*)::int n from room_types")).rows[0].n === 0;
    if (empty) {
      await db.query(read("seed.sql"));
      console.log("seeded");
    }
  } finally {
    await db.end();
  }
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL is not set, see .env.example");
  await migrate(process.env.DATABASE_URL, { reset: process.argv.includes("--reset") });
}
