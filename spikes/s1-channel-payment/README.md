# S1: two testnet nodes, a channel, a payment

**Result: works.** Run on 2026-11-30, fnn v0.10.1, CKB testnet. The full output is in `result.json` and `run.log`.

## Steps

1. The spike wallet sent the platform node 3,000 CKB and the worker node 101 CKB.
2. The platform connected to the worker with `connect_peer`, using the multiaddr with `/p2p/<peer id>`; fnn prints
   the peer id in its log at start.
3. The platform opened a private channel with `open_channel { pubkey, funding_amount: 1000 CKB, public: false }`.
4. The worker created a 1 CKB invoice with `new_invoice`. The platform paid it with `send_payment` and polled
   `get_payment`.

## Numbers

| What | Value |
| --- | --- |
| Open → `ChannelReady` | **87 s**. States: NegotiatingFunding (2 s) → CollaboratingFundingTx → AwaitingTxSignatures (8 s) → AwaitingChannelReady (83 s) → ChannelReady. The requester → platform channel in S4 took 53 s |
| Balances after the open | platform local 900, remote 0. Each side's 100 CKB is its reserve |
| First payment, 1 CKB | **135 ms** until `Success`, fee 0 (direct channel); worker invoice `Paid` |
| Worker on-chain | 171 before the open, 70.99999702 after: 100 CKB went into the channel, plus a fee of about 0.000003 CKB |

## The reserve-grant finding

On its first try the worker had **101 CKB**. fnn auto-accepted the channel, but funding failed:

```
ERROR fnn::fiber::network: Failed to fund channel (attempt 1/5): Failed to build CKB tx: balance capacity error:
`capacity not enough: `can not create change cell, left capacity=0.99999863``
```

The channel ended `Closed` with `FUNDING_ABORTED` ("Received TxAbort from peer … Funding failed"). Topping up 70 CKB
afterwards did not revive it. A new `open_channel` with the worker at 171 CKB succeeded.

**Rule:** the grant must be at least the auto-accept contribution (100 CKB on v0.10.1) plus a 61 CKB change cell
plus about 1 CKB fee room, so about **162 CKB**. A node can lower its contribution in config, down to the 99 CKB
reserve (Fiberfly does this). The platform should check the worker's on-chain balance before opening a channel.
