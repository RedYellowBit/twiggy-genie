import { schema, claim, lookup, finish, type Receipt } from "./receipts.js";
import pg from "pg";
import { createHash, randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import {
  initial,
  secret,
  ensure,
  Problem,
  type State,
  type Profile,
} from "./commerce.js";
const dbUrl = process.env.DATABASE_URL;
const pool = dbUrl
  ? new pg.Pool({ connectionString: dbUrl, max: 4, idleTimeoutMillis: 5000, connectionTimeoutMillis: 5000 })
  : null;
let local: import("node:sqlite").DatabaseSync;
const ddl =
  "CREATE TABLE IF NOT EXISTS genie_accounts (id text PRIMARY KEY, email text UNIQUE, password text, token text UNIQUE, expires bigint, state text NOT NULL)";
let started: Promise<void> | undefined;
function ready() {
  return started ??= setup().catch(error => {
    started = undefined;
    throw error;
  });
}
async function setup() {
  if (pool) {
    await pool.query(ddl);
    await pool.query(schema);
    return;
  }
  ensure(!process.env.VERCEL, "Database not configured", 503);
  const { DatabaseSync } = await import("node:sqlite");
  local = new DatabaseSync(process.env.SQLITE_FILE ?? "genie.db");
  local.exec(
    "PRAGMA busy_timeout=5000; PRAGMA journal_mode=WAL; " + ddl + ";" + schema,
  );
}
async function query(sql: string, args: (string | number | null)[]) {
  await ready();
  if (pool) return (await pool.query(sql, args)).rows[0];
  return local.prepare(sql.replace(/\$\d+/g, "?")).get(...args) as any;
}
const digest = (t: string) => createHash("sha256").update(t).digest("hex");
const expires = () => Date.now() + 7 * 86400000;
function hash(password: string, salt = randomBytes(16).toString("hex")) {
  return new Promise<string>((resolve, reject) =>
    scrypt(
      password,
      salt,
      64,
      { N: 32768, maxmem: 64 * 1024 * 1024 },
      (err, k) => (err ? reject(err) : resolve(salt + ":" + k.toString("hex"))),
    ),
  );
}
export async function create(
  profile: Profile,
  email?: string,
  password?: string,
) {
  const token = secret();
  const created = await query(
    "INSERT INTO genie_accounts VALUES ($1,$2,$3,$4,$5,$6) ON CONFLICT(email) DO NOTHING RETURNING id",
    [
      secret(),
      email ?? null,
      password ? await hash(password) : null,
      digest(token),
      expires(),
      JSON.stringify(initial(profile)),
    ],
  );
  ensure(created, "Account already exists", 409);
  return { token };
}
export async function login(email: string, password: string) {
  const row = await query(
    "SELECT id,password FROM genie_accounts WHERE email=$1",
    [email],
  );
  const actual = await hash(password, row?.password.split(":")[0]);
  ensure(
    row && timingSafeEqual(Buffer.from(actual), Buffer.from(row.password)),
    "Invalid credentials",
    401,
  );
  const token = secret();
  await query(
    "UPDATE genie_accounts SET token=$1,expires=$2 WHERE id=$3 RETURNING id",
    [digest(token), expires(), row.id],
  );
  return { token };
}
export async function logout(token: string) {
  await query(
    "UPDATE genie_accounts SET token=NULL WHERE token=$1 RETURNING id",
    [digest(token)],
  );
}
export async function transact<T>(
  token: string,
  fn: (s: State) => T,
  write = true,
  op?: Receipt,
): Promise<T> {
  ensure(token, "Bearer token required", 401);
  await ready();
  const args = [digest(token), Date.now()];
  const select =
    "SELECT id,state,expires FROM genie_accounts WHERE token=$1 AND expires>$2";
  const apply = (row: any) => {
    if (!row) throw new Problem("Invalid or expired token", 401);
    const s: State = JSON.parse(row.state),
      result = fn(s);
    if (result instanceof Promise) throw new Error("Async state change");
    return { result, json: JSON.stringify(s) };
  };
  const update = "UPDATE genie_accounts SET state=$1 WHERE token=$2";
  if (!write) return apply(await query(select, args)).result;
  if (!pool) {
    local.exec("BEGIN IMMEDIATE");
    try {
      const stmt = (sql: string) => local.prepare(sql.replace(/\$\d+/g, "?"));
      const row = stmt(select).get(...args);
      ensure(
        row && Number(row.expires) > Date.now(),
        "Invalid or expired token",
        401,
      );
      if (op && !stmt(claim).get(row.id, op.id, op.fingerprint)) {
        const result = op.replay(stmt(lookup).get(row.id, op.id) as any);
        local.exec("COMMIT");
        op.trace("completed", "replay");
        return result;
      }
      op?.trace("claimed", "execute");
      const { result, json } = apply(row);
      stmt(update).run(json, args[0]);
      if (op)
        ensure(
          stmt(finish).run(JSON.stringify(result), row.id, op.id).changes === 1,
          "Receipt write failed",
          500,
        );
      local.exec("COMMIT");
      op?.trace("completed", "return");
      return result;
    } catch (e) {
      local.exec("ROLLBACK");
      if (op && !(e instanceof Problem && e.status === 409))
        op.trace("rolled_back", "reject");
      throw e;
    }
  }
  const db = await pool.connect();
  let broken = false;
  let committing = false;
  try {
    await db.query("BEGIN");
    await db.query("SET LOCAL lock_timeout = '3s'");
    const row = (await db.query(select + " FOR UPDATE", args)).rows[0];
    ensure(
      row && Number(row.expires) > Date.now(),
      "Invalid or expired token",
      401,
    );
    // The order, its single-use confirmation and receipt share one commit.
    // No external calls or asynchronous commerce functions inside this lock.
    if (op) {
      const key = [row.id, op.id];
      const inserted = await db.query(claim, [...key, op.fingerprint]);
      if (!inserted.rowCount) {
        const result = op.replay((await db.query(lookup, key)).rows[0]);
        await db.query("COMMIT");
        op.trace("completed", "replay");
        return result;
      }
      op.trace("claimed", "execute");
    }
    const { result, json } = apply(row);
    await db.query(update, [json, args[0]]);
    if (op)
      ensure(
        (await db.query(finish, [JSON.stringify(result), row.id, op.id]))
          .rowCount === 1,
        "Receipt write failed",
        500,
      );
    committing = true;
    await db.query("COMMIT");
    op?.trace("completed", "return");
    return result;
  } catch (e) {
    await db.query("ROLLBACK").catch(() => {
      broken = true;
    });
    if (op && !(e instanceof Problem && e.status === 409)) {
      if (committing || broken) op.trace("unknown", "retry_same_id");
      else
        op.trace(
          "rolled_back",
          e instanceof Problem ? "reject" : "retry_same_id",
        );
    }
    throw e;
  } finally {
    db.release(broken);
  }
}
