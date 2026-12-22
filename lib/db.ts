import pg from "pg";

pg.types.setTypeParser(pg.types.builtins.DATE, (v) => v); // keep "2026-12-24", no timezone shifts
pg.types.setTypeParser(pg.types.builtins.INT8, Number); // VND totals stay far below 2^53

const store = globalThis as unknown as { pool?: pg.Pool };
function connect() {
  const p = new pg.Pool({ connectionString: process.env.DATABASE_URL, max: 5 });
  // Without a listener, a dropped idle connection would stop the whole server.
  p.on("error", (e) => console.error("idle database connection lost:", e.message));
  return p;
}
export const pool = (store.pool ??= connect());

export async function tx<T>(fn: (db: pg.PoolClient) => Promise<T>): Promise<T> {
  const db = await pool.connect();
  // The pool only listens for errors on idle connections. The next query reports this one.
  const lost = () => {};
  db.on("error", lost);
  try {
    await db.query("begin");
    const result = await fn(db);
    await db.query("commit");
    return result;
  } catch (e) {
    await db.query("rollback").catch(() => {});
    throw e;
  } finally {
    db.off("error", lost);
    db.release();
  }
}

/** Runs queries as the signed-in person, so the row level security policies apply here too. */
export const asUser = <T>(userId: string, fn: (db: pg.PoolClient) => Promise<T>) =>
  tx(async (db) => {
    await db.query("select set_config('request.jwt.claims', $1, true)", [
      JSON.stringify({ sub: userId, role: "authenticated" }),
    ]);
    await db.query("set local role authenticated");
    return fn(db);
  });
