# S5: throughput of small payouts

**Result: 50/50 sequential payouts succeeded, p50 137 ms.** Throughput is not a constraint for per-batch payouts.
Run on 2026-11-30 over the S1 direct channel (platform → worker), with each payout a fresh worker invoice. Output:
`result-c1.json` (sequential) and `result-c10.json` (10 concurrent).

| Run | Payments | Success | Failure rate | Pay latency, send → Success (ms) | Wall clock | Rate |
| --- | --- | --- | --- | --- | --- | --- |
| Sequential, 1 CKB each | 50 | 50 | 0 % | min 113, p50 137, p90 150, p99 153, max 153 | 6.9 s | 7.2/s |
| Concurrency 10, 0.5 CKB each | 100 | 100 | 0 % | min 115, p50 126, p90 143, p99 147, max 147 | 1.4 s | 73/s |

Creating an invoice took 4 to 6 ms on average. Fees were 0, since the channel is direct.

**Limits of this test:**
- Both nodes were on one machine over loopback, the best case. A browser node over WSS across the internet adds
  network round trips.
- A channel allows at most 125 in-flight TLCs by default (`max_tlc_number_in_flight`).
- At about one payout per worker every few minutes, a single platform node has a lot of headroom.
