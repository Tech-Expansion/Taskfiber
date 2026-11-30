// PREP-WEEK SPIKE S5 (2026-11-30). Not product code.
//
// Throughput over the S1 channel: N payouts platform -> worker, each a fresh worker invoice
// (new_invoice, random preimage) paid with send_payment and polled with get_payment every 100 ms.
//   node s5-throughput/run.mjs [count=50] [amountCkb=1] [concurrency=1]

import { writeFileSync } from "node:fs";
import { ckb, hex, logLine, rpc } from "../lib/rpc.mjs";
import { payAndWait } from "../lib/fnn.mjs";

const count = Number(process.argv[2] ?? 50);
const amountCkb = Number(process.argv[3] ?? 1);
const concurrency = Number(process.argv[4] ?? 1);

async function one(i) {
  const t0 = performance.now();
  const inv = await rpc("worker", "new_invoice", { amount: hex(ckb(amountCkb)), currency: "Fibt", description: `S5 #${i}`, expiry: hex(600) });
  const invoiceMs = Math.round(performance.now() - t0);
  try {
    const r = await payAndWait("platform", inv.invoice_address, { timeoutMs: 120_000 });
    return { i, invoiceMs, ...r, totalMs: Math.round(performance.now() - t0) };
  } catch (e) {
    return { i, invoiceMs, status: "send_error", error: e.message, totalMs: Math.round(performance.now() - t0) };
  }
}

const results = [];
const tStart = performance.now();
let next = 0;
await Promise.all(
  Array.from({ length: concurrency }, async () => {
    while (next < count) {
      const r = await one(next++);
      results.push(r);
      if (r.status !== "Success" || r.i % 10 === 0) logLine(`#${r.i}`, r.status, `${r.ms ?? "-"} ms`, r.error ?? "");
    }
  }),
);
const wallMs = Math.round(performance.now() - tStart);

const ok = results.filter((r) => r.status === "Success");
const lat = ok.map((r) => r.ms).sort((a, b) => a - b);
const pct = (p) => lat[Math.min(lat.length - 1, Math.floor((p / 100) * lat.length))];
const summary = {
  spike: "S5",
  date: new Date().toISOString(),
  count,
  amountCkb,
  concurrency,
  success: ok.length,
  failed: results.length - ok.length,
  failureRate: `${(((results.length - ok.length) / results.length) * 100).toFixed(1)}%`,
  payLatencyMs: lat.length ? { min: lat[0], p50: pct(50), p90: pct(90), p99: pct(99), max: lat[lat.length - 1] } : null,
  meanInvoiceMs: Math.round(results.reduce((s, r) => s + r.invoiceMs, 0) / results.length),
  wallClockSeconds: (wallMs / 1000).toFixed(1),
  paymentsPerSecond: (results.length / (wallMs / 1000)).toFixed(2),
  feesShannons: ok.reduce((s, r) => s + BigInt(r.fee ?? 0), 0n).toString(),
  failures: results.filter((r) => r.status !== "Success").map(({ i, status, error }) => ({ i, status, error })),
};
writeFileSync(new URL(`./result-c${concurrency}.json`, import.meta.url), JSON.stringify({ summary, results: results.sort((a, b) => a.i - b.i) }, null, 2));
console.log(JSON.stringify(summary, null, 2));
