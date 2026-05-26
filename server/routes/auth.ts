import { Router, type Request, type Response } from "express";
import rateLimit from "express-rate-limit";
import { verifyInitData, isAdmin } from "../telegram.js";
import { users } from "../db.js";

const router = Router();

const authLimiter = rateLimit({
  windowMs: 60_000,
  max: 30,
  message: { error: "Too many auth requests" },
});

router.post("/api/auth", authLimiter, (req: Request, res: Response) => {
  const initData =
    (req.headers["x-telegram-init-data"] as string) ||
    req.body?.initData ||
    "";

  const user = verifyInitData(initData);
  if (!user) {
    res.status(401).json({ error: "Invalid Telegram initData" });
    return;
  }

  // Upsert user in DB
  users.upsert({
    uid: user.id,
    username: user.username ?? "",
    first_name: user.first_name ?? "",
    last_name: user.last_name ?? "",
  });

  const dbUser = users.get(user.id);

  res.json({
    uid: user.id,
    first_name: user.first_name,
    last_name: user.last_name ?? "",
    username: user.username ?? "",
    photo_url: user.photo_url ?? "",
    language_code: user.language_code ?? "en",
    isAdmin: isAdmin(user.id),
    balance: dbUser?.balance ?? 0,
    ref_balance: dbUser?.ref_balance ?? 0,
    ref_earned: dbUser?.ref_earned ?? 0,
    ref_count: dbUser?.ref_count ?? 0,
  });
});

export default router;
