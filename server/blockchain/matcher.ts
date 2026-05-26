import { orders, transactions, users, type OrderRow } from "../db.js";
import { notifyAdmin, notifyUser } from "../telegram.js";

export interface IncomingTx {
  tx_hash: string;
  network: string;
  from_addr: string;
  to_addr: string;
  amount: number;
  token: string | null;
  block: number | null;
  ts: string;
  confirmations?: number;
}

const STABLECOINS = new Set(["trc20", "erc20", "bep20", "usdc_eth", "usdc_sol"]);

const BTC_MIN_CONFIRMATIONS = 1;

function amountMatches(order: OrderRow, txAmount: number): boolean {
  if (STABLECOINS.has(order.network)) {
    return Math.abs(txAmount - order.amount_usd) < 0.01;
  }
  const expected = order.amount_crypto;
  if (expected <= 0) return false;
  const tolerance = expected * 0.005;
  return Math.abs(txAmount - expected) < tolerance;
}

export function matchTransaction(tx: IncomingTx): OrderRow | null {
  if (transactions.exists(tx.tx_hash)) return null;

  // BTC requires at least 1 confirmation
  if (
    tx.network === "btc" &&
    (tx.confirmations === undefined || tx.confirmations < BTC_MIN_CONFIRMATIONS)
  ) {
    return null;
  }

  const pending = orders.getPending(tx.network);
  if (pending.length === 0) {
    transactions.insert({ ...tx, order_id: null });
    return null;
  }

  // Find ALL matching orders (not just first)
  const matches = pending.filter((o) => amountMatches(o, tx.amount));

  if (matches.length === 0) {
    transactions.insert({ ...tx, order_id: null });
    return null;
  }

  // If multiple orders match, flag for manual review instead of auto-matching
  if (matches.length > 1) {
    transactions.insert({ ...tx, order_id: null });
    console.warn(
      `[matcher] AMBIGUOUS: tx ${tx.tx_hash} matches ${matches.length} orders: ` +
        matches.map((o) => o.id).join(", "),
    );
    notifyAdmin(
      `⚠️ <b>Ambiguous payment</b>\n` +
        `TX: <code>${tx.tx_hash}</code>\n` +
        `Amount: ${tx.amount} ${tx.network}\n` +
        `Matches ${matches.length} orders:\n` +
        matches.map((o) => `  • <code>${o.id}</code> ($${o.amount_usd})`).join("\n") +
        `\n\nPlease manually assign this payment.`,
    );
    return null;
  }

  const order = matches[0];
  orders.markPaid(order.id, tx.tx_hash);
  transactions.insert({ ...tx, order_id: order.id });

  console.log(
    `[matcher] MATCHED tx ${tx.tx_hash} -> order ${order.id} | ` +
      `${tx.amount} ${tx.network} | uid=${order.uid}`,
  );

  // Auto-complete after short delay (gives time for any edge cases)
  setTimeout(() => {
    const fresh = orders.get(order.id);
        if (fresh && fresh.status === "paid") {
          orders.markCompleted(order.id);

          // Credit user balance for deposits
          if (fresh.kind === "deposit") {
            users.credit(fresh.uid, fresh.amount_usd);
            console.log(
              `[matcher] CREDITED $${fresh.amount_usd} to uid=${fresh.uid}`,
            );
          }

          console.log(`[matcher] COMPLETED order ${order.id}`);

      notifyAdmin(
        `✅ <b>Payment confirmed</b>\n` +
          `Order: <code>${order.id}</code>\n` +
          `Amount: $${order.amount_usd}\n` +
          `Network: ${order.network}\n` +
          `TX: <code>${tx.tx_hash}</code>\n` +
          `UID: ${order.uid}`,
      );

      notifyUser(
        order.uid,
        `✅ Your deposit of $${order.amount_usd} has been confirmed!\n` +
          `Order: ${order.id}`,
      );
    }
  }, 5000);

  return order;
}
