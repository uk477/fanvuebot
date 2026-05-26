import { ENV } from "../env.js";
import { matchTransaction, type IncomingTx } from "./matcher.js";

const BASE = "https://blockstream.info/api";

interface BtcTx {
  txid: string;
  status: { confirmed: boolean; block_time?: number; block_height?: number };
  vout: { scriptpubkey_address?: string; value: number }[];
  vin: { prevout?: { scriptpubkey_address?: string } }[];
}

const seenTxids = new Set<string>();
let latestBlockHeight = 0;

async function fetchBlockHeight(): Promise<number> {
  try {
    const res = await fetch(`${BASE}/blocks/tip/height`, {
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) return latestBlockHeight;
    const h = Number(await res.text());
    if (h > 0) latestBlockHeight = h;
    return latestBlockHeight;
  } catch {
    return latestBlockHeight;
  }
}

export async function checkBitcoin(): Promise<void> {
  const addr = ENV.addr.btc;
  if (!addr) return;

  try {
    const [txRes] = await Promise.all([
      fetch(`${BASE}/address/${addr}/txs`, {
        signal: AbortSignal.timeout(10000),
      }),
      fetchBlockHeight(),
    ]);
    if (!txRes.ok) return;

    const txs = (await txRes.json()) as BtcTx[];

    for (const tx of txs) {
      if (seenTxids.has(tx.txid)) continue;

      // Only process confirmed transactions
      if (!tx.status.confirmed || !tx.status.block_height) continue;

      seenTxids.add(tx.txid);

      if (seenTxids.size > 500) {
        const first = seenTxids.values().next().value;
        if (first !== undefined) seenTxids.delete(first);
      }

      let totalReceived = 0;
      for (const out of tx.vout) {
        if (
          out.scriptpubkey_address &&
          out.scriptpubkey_address.toLowerCase() === addr.toLowerCase()
        ) {
          totalReceived += out.value;
        }
      }

      if (totalReceived <= 0) continue;

      const amountBtc = totalReceived / 1e8;
      const sender =
        tx.vin[0]?.prevout?.scriptpubkey_address ?? "unknown";

      const confirmations =
        latestBlockHeight > 0 && tx.status.block_height
          ? latestBlockHeight - tx.status.block_height + 1
          : 0;

      const incoming: IncomingTx = {
        tx_hash: tx.txid,
        network: "btc",
        from_addr: sender,
        to_addr: addr,
        amount: amountBtc,
        token: "BTC",
        block: tx.status.block_height ?? null,
        ts: new Date(
          (tx.status.block_time ?? Date.now() / 1000) * 1000,
        ).toISOString(),
        confirmations,
      };

      matchTransaction(incoming);
    }
  } catch (e) {
    console.error("[bitcoin] check error:", e);
  }
}
