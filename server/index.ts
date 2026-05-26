import express from "express";
import path from "node:path";
import { fileURLToPath } from "node:url";
import cors from "cors";
import helmet from "helmet";
import rateLimit from "express-rate-limit";
import { ENV } from "./env.js";
import authRouter from "./routes/auth.js";
import ordersRouter from "./routes/orders.js";
import notifyRouter from "./routes/notify.js";
import adminRouter from "./routes/admin.js";
import refRouter from "./routes/referrals.js";
import { startPoller } from "./blockchain/poller.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DIST = path.resolve(__dirname, "..", "..", "dist");

const app = express();

// ── Security middleware ──────────────────────────────────────────────
app.use(
  helmet({
    contentSecurityPolicy: false,
    crossOriginEmbedderPolicy: false,
  }),
);

app.use(
  cors({
    origin: ENV.corsOrigin || true,
    methods: ["GET", "POST", "PATCH", "DELETE"],
    allowedHeaders: [
      "Content-Type",
      "X-Telegram-Init-Data",
      "X-Request-Id",
      "X-Request-Ts",
    ],
  }),
);

// Global rate limiter: 120 req / minute per IP
app.use(
  rateLimit({
    windowMs: 60_000,
    max: 120,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: "Too many requests" },
  }),
);

app.use(express.json({ limit: "256kb" }));

// ── API routes ──────────────────────────────────────────────────────
app.use(authRouter);
app.use(ordersRouter);
app.use(notifyRouter);
app.use(adminRouter);
app.use(refRouter);

// ── Health check ────────────────────────────────────────────────────
app.get("/api/health", (_req, res) => {
  res.json({ ok: true, uptime: process.uptime() });
});

// ── Serve static SPA from dist/ ─────────────────────────────────────
app.use(
  express.static(DIST, {
    maxAge: "1y",
    immutable: true,
    setHeaders(res, filePath) {
      if (filePath.endsWith(".html")) {
        res.setHeader("Cache-Control", "no-cache, no-store, must-revalidate");
      }
    },
  }),
);

app.get("/{*splat}", (_req, res) => {
  res.setHeader("Cache-Control", "no-cache, no-store, must-revalidate");
  res.sendFile(path.join(DIST, "index.html"));
});

// ── Start ───────────────────────────────────────────────────────────
app.listen(ENV.port, () => {
  console.log(`\n  Server running on http://localhost:${ENV.port}`);
  console.log(`  Serving SPA from ${DIST}`);
  console.log(`  Admin hashes: ${ENV.adminHashes.length} configured`);
  console.log(`  Rate limiting: 120 req/min global`);

  const configuredNetworks = Object.entries(ENV.addr)
    .filter(([, v]) => !!v)
    .map(([k]) => k);
  console.log(
    `  Wallets configured: ${configuredNetworks.join(", ") || "none"}`,
  );
  console.log();

  startPoller();
});
