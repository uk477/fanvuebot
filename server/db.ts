import Database from "better-sqlite3";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DB_PATH = path.resolve(__dirname, "..", "data", "orders.db");

import fs from "node:fs";
fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });

const db = new Database(DB_PATH, { verbose: undefined });
db.pragma("journal_mode = WAL");
db.pragma("foreign_keys = ON");

db.exec(`
  CREATE TABLE IF NOT EXISTS orders (
    id            TEXT PRIMARY KEY,
    uid           INTEGER NOT NULL,
    kind          TEXT NOT NULL DEFAULT 'deposit',
    amount_usd    REAL NOT NULL,
    amount_crypto REAL NOT NULL,
    network       TEXT NOT NULL,
    wallet        TEXT NOT NULL,
    status        TEXT NOT NULL DEFAULT 'pending',
    tx_hash       TEXT,
    created_at    TEXT NOT NULL DEFAULT (datetime('now')),
    expires_at    TEXT NOT NULL,
    paid_at       TEXT,
    completed_at  TEXT
  );

  CREATE INDEX IF NOT EXISTS idx_orders_status ON orders(status);
  CREATE INDEX IF NOT EXISTS idx_orders_network ON orders(network, status);
  CREATE INDEX IF NOT EXISTS idx_orders_uid ON orders(uid);

  CREATE TABLE IF NOT EXISTS transactions (
    tx_hash   TEXT PRIMARY KEY,
    network   TEXT NOT NULL,
    from_addr TEXT,
    to_addr   TEXT NOT NULL,
    amount    REAL NOT NULL,
    token     TEXT,
    block     INTEGER,
    ts        TEXT NOT NULL,
    order_id  TEXT REFERENCES orders(id)
  );

  CREATE INDEX IF NOT EXISTS idx_tx_order ON transactions(order_id);

  CREATE TABLE IF NOT EXISTS users (
    uid           INTEGER PRIMARY KEY,
    username      TEXT DEFAULT '',
    first_name    TEXT DEFAULT '',
    last_name     TEXT DEFAULT '',
    balance       REAL NOT NULL DEFAULT 0,
    ref_balance   REAL NOT NULL DEFAULT 0,
    ref_earned    REAL NOT NULL DEFAULT 0,
    ref_count     INTEGER NOT NULL DEFAULT 0,
    referred_by   INTEGER,
    created_at    TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS ref_withdrawals (
    id          TEXT PRIMARY KEY,
    uid         INTEGER NOT NULL,
    amount      REAL NOT NULL,
    network     TEXT NOT NULL,
    address     TEXT NOT NULL,
    status      TEXT NOT NULL DEFAULT 'pending',
    tx_hash     TEXT,
    reject_reason TEXT,
    created_at  TEXT NOT NULL DEFAULT (datetime('now')),
    completed_at TEXT
  );

  CREATE INDEX IF NOT EXISTS idx_ref_w_uid ON ref_withdrawals(uid);
  CREATE INDEX IF NOT EXISTS idx_ref_w_status ON ref_withdrawals(status);

  CREATE TABLE IF NOT EXISTS settings (
    key   TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );
`);

// ── Order types & queries ─────────────────────────────────────────

export interface OrderRow {
  id: string;
  uid: number;
  kind: string;
  amount_usd: number;
  amount_crypto: number;
  network: string;
  wallet: string;
  status: string;
  tx_hash: string | null;
  created_at: string;
  expires_at: string;
  paid_at: string | null;
  completed_at: string | null;
}

const stmts = {
  insertOrder: db.prepare(`
    INSERT INTO orders (id, uid, kind, amount_usd, amount_crypto, network, wallet, status, expires_at)
    VALUES (@id, @uid, @kind, @amount_usd, @amount_crypto, @network, @wallet, 'pending', @expires_at)
  `),
  getOrder: db.prepare(`SELECT * FROM orders WHERE id = ?`),
  getOrdersByUid: db.prepare(
    `SELECT * FROM orders WHERE uid = ? ORDER BY created_at DESC LIMIT 50`,
  ),
  getPending: db.prepare(
    `SELECT * FROM orders WHERE status = 'pending' AND network = ?`,
  ),
  getAllPending: db.prepare(`SELECT * FROM orders WHERE status = 'pending'`),
  getAllOrders: db.prepare(
    `SELECT * FROM orders ORDER BY created_at DESC LIMIT 200`,
  ),
  updateStatus: db.prepare(
    `UPDATE orders SET status = @status WHERE id = @id`,
  ),
  markPaid: db.prepare(`
    UPDATE orders SET status = 'paid', tx_hash = @tx_hash, paid_at = datetime('now')
    WHERE id = @id AND status = 'pending'
  `),
  markCompleted: db.prepare(`
    UPDATE orders SET status = 'completed', completed_at = datetime('now')
    WHERE id = @id AND status = 'paid'
  `),
  expireOld: db.prepare(`
    UPDATE orders SET status = 'expired'
    WHERE status = 'pending' AND expires_at < datetime('now')
  `),
  deleteOrder: db.prepare(`DELETE FROM orders WHERE id = ?`),
  insertTx: db.prepare(`
    INSERT OR IGNORE INTO transactions (tx_hash, network, from_addr, to_addr, amount, token, block, ts, order_id)
    VALUES (@tx_hash, @network, @from_addr, @to_addr, @amount, @token, @block, @ts, @order_id)
  `),
  getTxByHash: db.prepare(`SELECT * FROM transactions WHERE tx_hash = ?`),

  // Users
  upsertUser: db.prepare(`
    INSERT INTO users (uid, username, first_name, last_name)
    VALUES (@uid, @username, @first_name, @last_name)
    ON CONFLICT(uid) DO UPDATE SET
      username = @username,
      first_name = @first_name,
      last_name = @last_name
  `),
  getUser: db.prepare(`SELECT * FROM users WHERE uid = ?`),
  getAllUsers: db.prepare(
    `SELECT * FROM users ORDER BY created_at DESC LIMIT 200`,
  ),
  creditBalance: db.prepare(
    `UPDATE users SET balance = MAX(0, balance + @amount) WHERE uid = @uid`,
  ),
  creditRefBalance: db.prepare(
    `UPDATE users SET ref_balance = MAX(0, ref_balance + @amount), ref_earned = ref_earned + MAX(0, @amount) WHERE uid = @uid`,
  ),
  spendRefBalance: db.prepare(
    `UPDATE users SET ref_balance = MAX(0, ref_balance - @amount) WHERE uid = @uid AND ref_balance >= @amount`,
  ),
  incrementRefCount: db.prepare(
    `UPDATE users SET ref_count = ref_count + 1 WHERE uid = @uid`,
  ),

  // Ref withdrawals
  insertRefWithdrawal: db.prepare(`
    INSERT INTO ref_withdrawals (id, uid, amount, network, address, status)
    VALUES (@id, @uid, @amount, @network, @address, 'pending')
  `),
  getRefWithdrawalsByUid: db.prepare(
    `SELECT * FROM ref_withdrawals WHERE uid = ? ORDER BY created_at DESC LIMIT 50`,
  ),
  getAllRefWithdrawals: db.prepare(
    `SELECT * FROM ref_withdrawals ORDER BY created_at DESC LIMIT 100`,
  ),
  updateRefWithdrawal: db.prepare(`
    UPDATE ref_withdrawals
    SET status = @status,
        tx_hash = COALESCE(@tx_hash, tx_hash),
        reject_reason = COALESCE(@reject_reason, reject_reason),
        completed_at = CASE WHEN @status IN ('completed','rejected') THEN datetime('now') ELSE completed_at END
    WHERE id = @id
  `),

  // Settings
  getSetting: db.prepare(`SELECT value FROM settings WHERE key = ?`),
  setSetting: db.prepare(`
    INSERT INTO settings (key, value) VALUES (@key, @value)
    ON CONFLICT(key) DO UPDATE SET value = @value
  `),
  getAllSettings: db.prepare(`SELECT * FROM settings`),
};

export const orders = {
  create(o: {
    id: string;
    uid: number;
    kind: string;
    amount_usd: number;
    amount_crypto: number;
    network: string;
    wallet: string;
    expires_at: string;
  }) {
    stmts.insertOrder.run(o);
  },
  get(id: string): OrderRow | undefined {
    return stmts.getOrder.get(id) as OrderRow | undefined;
  },
  getByUid(uid: number): OrderRow[] {
    return stmts.getOrdersByUid.all(uid) as OrderRow[];
  },
  getPending(network: string): OrderRow[] {
    return stmts.getPending.all(network) as OrderRow[];
  },
  getAllPending(): OrderRow[] {
    return stmts.getAllPending.all() as OrderRow[];
  },
  getAll(): OrderRow[] {
    return stmts.getAllOrders.all() as OrderRow[];
  },
  markPaid(id: string, txHash: string) {
    stmts.markPaid.run({ id, tx_hash: txHash });
  },
  markCompleted(id: string) {
    stmts.markCompleted.run({ id });
  },
  expire(id: string) {
    stmts.updateStatus.run({ id, status: "expired" });
  },
  expireOld() {
    return stmts.expireOld.run();
  },
  updateStatus(id: string, status: string) {
    stmts.updateStatus.run({ id, status });
  },
  delete(id: string) {
    stmts.deleteOrder.run(id);
  },
};

export const transactions = {
  insert(tx: {
    tx_hash: string;
    network: string;
    from_addr: string;
    to_addr: string;
    amount: number;
    token: string | null;
    block: number | null;
    ts: string;
    order_id: string | null;
  }) {
    stmts.insertTx.run(tx);
  },
  exists(hash: string): boolean {
    return !!stmts.getTxByHash.get(hash);
  },
};

export interface UserRow {
  uid: number;
  username: string;
  first_name: string;
  last_name: string;
  balance: number;
  ref_balance: number;
  ref_earned: number;
  ref_count: number;
  referred_by: number | null;
  created_at: string;
}

export const users = {
  upsert(u: { uid: number; username: string; first_name: string; last_name: string }) {
    stmts.upsertUser.run(u);
  },
  get(uid: number): UserRow | undefined {
    return stmts.getUser.get(uid) as UserRow | undefined;
  },
  getAll(): UserRow[] {
    return stmts.getAllUsers.all() as UserRow[];
  },
  credit(uid: number, amount: number) {
    stmts.creditBalance.run({ uid, amount });
    return stmts.getUser.get(uid) as UserRow | undefined;
  },
  creditRef(uid: number, amount: number) {
    stmts.creditRefBalance.run({ uid, amount });
  },
  spendRef(uid: number, amount: number): boolean {
    const result = stmts.spendRefBalance.run({ uid, amount });
    return result.changes > 0;
  },
  incrementRefCount(uid: number) {
    stmts.incrementRefCount.run({ uid });
  },
};

export interface RefWithdrawalRow {
  id: string;
  uid: number;
  amount: number;
  network: string;
  address: string;
  status: string;
  tx_hash: string | null;
  reject_reason: string | null;
  created_at: string;
  completed_at: string | null;
}

export const refWithdrawals = {
  create(w: { id: string; uid: number; amount: number; network: string; address: string }) {
    stmts.insertRefWithdrawal.run(w);
  },
  getByUid(uid: number): RefWithdrawalRow[] {
    return stmts.getRefWithdrawalsByUid.all(uid) as RefWithdrawalRow[];
  },
  getAll(): RefWithdrawalRow[] {
    return stmts.getAllRefWithdrawals.all() as RefWithdrawalRow[];
  },
  update(id: string, data: { status: string; tx_hash?: string; reject_reason?: string }) {
    stmts.updateRefWithdrawal.run({
      id,
      status: data.status,
      tx_hash: data.tx_hash ?? null,
      reject_reason: data.reject_reason ?? null,
    });
  },
};

export const settings = {
  get(key: string): string | undefined {
    const row = stmts.getSetting.get(key) as { value: string } | undefined;
    return row?.value;
  },
  set(key: string, value: string) {
    stmts.setSetting.run({ key, value });
  },
  getAll(): Record<string, string> {
    const rows = stmts.getAllSettings.all() as { key: string; value: string }[];
    const map: Record<string, string> = {};
    for (const r of rows) map[r.key] = r.value;
    return map;
  },
};

export default db;
