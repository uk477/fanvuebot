import { Router, type Request, type Response } from "express";
import { verifyInitData, isAdmin } from "../telegram.js";
import { orders, users, refWithdrawals, settings } from "../db.js";
import { ENV } from "../env.js";

const router = Router();

function requireAdmin(req: Request, res: Response): number | null {
  const initData = (req.headers["x-telegram-init-data"] as string) || "";
  const user = verifyInitData(initData);
  if (!user) {
    res.status(401).json({ error: "Unauthorized" });
    return null;
  }
  if (!isAdmin(user.id)) {
    res.status(403).json({ error: "Forbidden" });
    return null;
  }
  return user.id;
}

// ── Admin orders ─────────────────────────────────────────────────────

router.get("/api/admin/orders", (req: Request, res: Response) => {
  if (!requireAdmin(req, res)) return;
  orders.expireOld();
  res.json(orders.getAll());
});

router.patch("/api/admin/order/:id", (req: Request, res: Response) => {
  if (!requireAdmin(req, res)) return;
  const { status, tx_hash } = req.body as { status?: string; tx_hash?: string };
  const id = req.params.id as string;
  const order = orders.get(id);
  if (!order) {
    res.status(404).json({ error: "Order not found" });
    return;
  }

  const validStatuses = ["pending", "paid", "completed", "failed", "expired"];
  if (status && !validStatuses.includes(status)) {
    res.status(400).json({ error: "Invalid status" });
    return;
  }

  if (status) orders.updateStatus(id, status);
  if (status === "paid" && tx_hash) {
    orders.markPaid(id, tx_hash);
  }
  if (status === "completed" && order.status === "paid") {
    orders.markCompleted(id);
  }

  res.json(orders.get(id));
});

router.delete("/api/admin/order/:id", (req: Request, res: Response) => {
  if (!requireAdmin(req, res)) return;
  const id = req.params.id as string;
  orders.delete(id);
  res.json({ ok: true });
});

// ── Admin users ──────────────────────────────────────────────────────

router.get("/api/admin/users", (req: Request, res: Response) => {
  if (!requireAdmin(req, res)) return;
  res.json(users.getAll());
});

router.post("/api/admin/user/:uid/balance", (req: Request, res: Response) => {
  if (!requireAdmin(req, res)) return;
  const uid = Number(req.params.uid);
  const { amount } = req.body as { amount: number };

  if (
    !Number.isInteger(uid) ||
    uid <= 0 ||
    !Number.isFinite(amount) ||
    amount <= 0 ||
    amount > 100000
  ) {
    res.status(400).json({ error: "Invalid parameters" });
    return;
  }

  const row = users.credit(uid, amount);
  res.json(row ?? { error: "User not found" });
});

// ── Admin ref withdrawals ────────────────────────────────────────────

router.get("/api/admin/ref-withdrawals", (req: Request, res: Response) => {
  if (!requireAdmin(req, res)) return;
  res.json(refWithdrawals.getAll());
});

router.patch(
  "/api/admin/ref-withdrawal/:id",
  (req: Request, res: Response) => {
    if (!requireAdmin(req, res)) return;
    const id = req.params.id as string;
    const { status, tx_hash, reject_reason } = req.body as {
      status: string;
      tx_hash?: string;
      reject_reason?: string;
    };

    if (!["completed", "rejected"].includes(status)) {
      res.status(400).json({ error: "Invalid status" });
      return;
    }

    refWithdrawals.update(id, { status, tx_hash, reject_reason });
    res.json({ ok: true });
  },
);

// ── Admin settings (wallet addresses, ref withdrawal coins, etc.) ───

router.get("/api/admin/settings", (req: Request, res: Response) => {
  if (!requireAdmin(req, res)) return;

  const allSettings = settings.getAll();
  const addresses: Record<string, string> = {};
  const networks = [
    "trc20", "erc20", "bep20", "eth", "sol", "btc", "usdc_eth", "usdc_sol", "ton",
  ];

  for (const net of networks) {
    addresses[net] = allSettings[`addr_${net}`] || ENV.addr[net] || "";
  }

  res.json({
    addresses,
    ref_withdraw_networks:
      allSettings.ref_withdraw_networks || "trc20,erc20,bep20,sol,eth,usdc_sol,ton",
    maintenance: allSettings.maintenance === "true",
  });
});

router.post("/api/admin/settings", (req: Request, res: Response) => {
  if (!requireAdmin(req, res)) return;
  const body = req.body as Record<string, unknown>;

  // Update wallet addresses
  if (body.addresses && typeof body.addresses === "object") {
    const addrs = body.addresses as Record<string, string>;
    for (const [net, addr] of Object.entries(addrs)) {
      if (typeof addr !== "string" || addr.length > 200) continue;
      settings.set(`addr_${net}`, addr);
      // Also update the runtime ENV so the poller uses new addresses
      ENV.setAddr(net, addr);
    }
  }

  // Update allowed referral withdrawal networks
  if (typeof body.ref_withdraw_networks === "string") {
    const val = body.ref_withdraw_networks as string;
    if (val.length <= 500) {
      settings.set("ref_withdraw_networks", val);
    }
  }

  // Maintenance mode
  if (typeof body.maintenance === "boolean") {
    settings.set("maintenance", String(body.maintenance));
  }

  res.json({ ok: true });
});

// ── Admin logs ───────────────────────────────────────────────────────

router.get("/api/admin/logs", (req: Request, res: Response) => {
  if (!requireAdmin(req, res)) return;
  const allOrders = orders.getAll();
  const logs = allOrders.map((o) => ({
    id: o.id,
    ts: o.created_at,
    uid: o.uid,
    kind: o.kind,
    amount: o.amount_usd,
    network: o.network,
    status: o.status,
    tx_hash: o.tx_hash,
  }));
  res.json(logs);
});

export default router;
