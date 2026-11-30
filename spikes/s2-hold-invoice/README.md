# S2: hold invoice lifecycle

**Result: both paths work.** Run on 2026-11-30 over the S1 channel. The platform paid; the worker held the invoice.
Full output: `result.json`, `run.log`.

## Steps

The worker creates a preimage P and a hash H = sha256(P). It calls `new_invoice { amount: 2 CKB, payment_hash: H,
hash_algorithm: "sha256", expiry: 900 s, final_expiry_delta: 180 min }`. A `payment_hash` without a preimage makes it
a hold invoice. The platform pays with `send_payment`.

| Step | Settle path | Cancel path |
| --- | --- | --- |
| `send_payment` → invoice `Received` (TLC held) | 214 ms | 220 ms |
| Payer status while held | `Inflight` | `Inflight` |
| After holding 60 s | still `Received`, TLC still in `pending_tlcs` | still `Received` |
| Finish | `settle_invoice { payment_hash, payment_preimage }` | `cancel_invoice { payment_hash }` |
| Finish → payer's final status | 212 ms: `Success`, `payment_preimage` = P | 218 ms: `Failed`, `InvoiceCancelled` |
| Invoice final status | `Paid` | `Cancelled` |

Also checked:
- `final_expiry_delta` of 159 min is refused: "final_expiry_delta must be greater than or equal to 9600000"
  (160 min). The README's "16 hours" is wrong.
- `cancel_invoice` works on a `Received` invoice, although the README says only `Open`.

## How long a hold can last

| | Value |
| --- | --- |
| TLC expiry the payer chose for `final_expiry_delta` = 180 min | **5.8 days** (run 1) and **9.8 days** (run 2). The payer adds a random `k × 4 h`, capped by its `tlc_expiry_limit` (default 14 days) |
| The receiver fails a held TLC when | `expiry < now + 2/3 × commitment delay + 60 s`: 161 min for the default 1-epoch (4 h) delay. Source: fiber-node.md section 7.1, from fnn's code |
| Guaranteed safe hold | `final_expiry_delta − 161 min`. With the 160 min minimum delta, that is about **0**. Anything longer is luck unless the invoice asks for a larger delta |
| Upper bound | `final_expiry_delta` ≤ 14 days and the payer's `tlc_expiry_limit` ≤ 14 days, so **about 14 days minus 161 min** |
| Practical rule | To hold for H hours, set `final_expiry_delta = H + 161 min + margin`. Every held TLC also uses one of the channel's 125 in-flight TLC slots and locks liquidity on every hop |

**For TaskFiber:** the core flow does not need holds. Batch payouts are plain invoice payments, and the preimage is
the receipt. Holds are an option for per-tranche requester escrow (see S4), only for projects shorter than a few days.
