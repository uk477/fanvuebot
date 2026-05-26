import { Router, type Request, type Response } from "express";
import rateLimit from "express-rate-limit";
import { verifyInitData, isAdmin, notifyAdmin, notifyUser } from "../telegram.js";

const router = Router();

const notifyLimiter = rateLimit({
  windowMs: 60_000,
  max: 10,
  message: { error: "Too many notifications" },
});

router.post("/api/notify", notifyLimiter, (req: Request, res: Response) => {
  const initData =
    (req.headers["x-telegram-init-data"] as string) || req.body?.initData || "";

  const user = verifyInitData(initData);
  if (!user) {
    res.status(401).json({ error: "Unauthorized" });
    return;
  }

  const { text, chatId } = req.body as { text?: string; chatId?: number };

  if (!text || typeof text !== "string" || text.length > 4096) {
    res.status(400).json({ error: "Missing or invalid text" });
    return;
  }

  // Only admins can send to arbitrary chat IDs
  if (chatId && chatId !== Number(user.id)) {
    if (!isAdmin(user.id)) {
      res.status(403).json({ error: "Only admins can send to other users" });
      return;
    }
    notifyUser(chatId, text);
  } else {
    notifyAdmin(text);
  }

  res.json({ ok: true });
});

export default router;
