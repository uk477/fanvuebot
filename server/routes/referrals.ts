import { Router, type Request, type Response } from "express";
import crypto from "node:crypto";
import rateLimit from "express-rate-limit";
import { verifyInitData } from "../telegram.js";
import { users, refWithdrawals, settings } from "../db.js";
import { notifyAdmin } from "../telegram.js";

const router = Router();

const VALID_NETWORKS = new Set([
  "trc20", "erc20", "bep20", "eth", "sol", "btc", "usdc_eth", "usdc_sol", "ton",
]);

const withdrawLimiter = rateLimit({
  windowMs: 120_000,
  max: 3,
  message: { error: "Too many withdrawal requests" },
});

// ── POST /api/ref/withdraw — create withdrawal request ──────────────

router.post(
  "/api/ref/withdraw",
  withdrawLimiter,
  (req: Request, res: Response) => {
    const initData = (req.headers["x-telegram-init-data"] as string) || "";
    const tgUser = verifyInitData(initData);
    if (!tgUser) {
      res.status(401).json({ error: "Unauthorized" });
      return;
    }

    const { amount, network, address } = req.body as {
      amount: unknown;
      network: unknown;
      address: unknown;
    };

    const amt = Number(amount);
    if (!Number.isFinite(amt) || amt < 10 || amt > 100000) {
      res.status(400).json({ error: "Invalid amount (min $10)" });
      return;
    }

    if (typeof network !== "string" || !VALID_NETWORKS.has(network)) {
      res.status(400).json({ error: "Invalid network" });
      return;
    }

    // Check if this network is allowed for withdrawals
    const allowedNets =
      settings.get("ref_withdraw_networks") ||
      "trc20,erc20,bep20,sol,eth,usdc_sol,ton";
    const allowed = new Set(allowedNets.split(",").map((s) => s.trim()));
    if (!allowed.has(network)) {
      res.status(400).json({ error: "This network is not available for withdrawals" });
      return;
    }

    if (typeof address !== "string" || address.length < 10 || address.length > 200) {
      res.status(400).json({ error: "Invalid address" });
      return;
    }

    // Check user balance
    const user = users.get(tgUser.id);
    if (!user || user.ref_balance < amt) {
      res.status(400).json({ error: "Insufficient referral balance" });
      return;
    }

    // Deduct and create withdrawal
    const spent = users.spendRef(tgUser.id, amt);
    if (!spent) {
      res.status(400).json({ error: "Insufficient referral balance" });
      return;
    }

    const id = `RW-${Date.now().toString(36).toUpperCase()}-${crypto.randomBytes(2).toString("hex").toUpperCase()}`;
    refWithdrawals.create({
      id,
      uid: tgUser.id,
      amount: amt,
      network,
      address: address.trim(),
    });

    notifyAdmin(
      `💸 <b>Referral withdrawal</b>\n` +
        `ID: <code>${id}</code>\n` +
        `User: ${tgUser.username ? "@" + tgUser.username : tgUser.first_name} (${tgUser.id})\n` +
        `Amount: $${amt.toFixed(2)}\n` +
        `Network: ${network.toUpperCase()}\n` +
        `Address: <code>${address.trim()}</code>`,
    );

    res.json({ id, status: "pending" });
  },
);

// ── GET /api/ref/withdrawals — user's withdrawal history ────────────

router.get("/api/ref/withdrawals", (req: Request, res: Response) => {
  const initData = (req.headers["x-telegram-init-data"] as string) || "";
  const user = verifyInitData(initData);
  if (!user) {
    res.status(401).json({ error: "Unauthorized" });
    return;
  }
  res.json(refWithdrawals.getByUid(user.id));
});

// ── GET /api/ref/settings — withdrawal networks for clients ─────────

router.get("/api/ref/settings", (_req: Request, res: Response) => {
  const nets =
    settings.get("ref_withdraw_networks") ||
    "trc20,erc20,bep20,sol,eth,usdc_sol,ton";
  res.json({ withdraw_networks: nets.split(",").map((s) => s.trim()) });
});

export default router;
