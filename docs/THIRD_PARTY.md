# Third-party code, data and services

Every library, dataset, vendored file and external service TaskFiber uses, with its licence. Add a row when you add a
dependency. No code is copied from other hackathon projects.

## Software

| Name | Version | Licence | Where used | Notes |
| --- | --- | --- | --- | --- |
| fnn (nervosnetwork/fiber) | v0.10.1 | MIT (since v0.10.0) | Spikes: three local nodes. Product: the platform node | Official release binary, SHA-256 checked against the release digest |
| @ckb-ccc/core | 1.23.0 | MIT | Spikes only: address encoding and the spike wallet's transfers | Loaded from ckbolt-web's node_modules for the spike; the product will declare its own dependency |

## Vendored code from TEX Labs products (planned; pending the organiser's answer on "repurposed")

| Source | Licence | What | Rule |
| --- | --- | --- | --- |
| CKBolt (ckbolt-hub, ckbolt-web), TEX Labs | Business Source License 1.1, licensor TEX Labs (the same owner) | fnn JSON-RPC client, browser Fiber node, inbound channel rules, withdraw flow, devnet, fnn Docker image | Byte-for-byte under `vendor/` with the source commit and SHA-256, following Fiberfly's `vendor-ckbolt` pattern. Changes only as listed patches |
| Fiberfly, TEX Labs | Same owner (licence file to confirm) | Reserve grant sender pattern | Same rule |

## Data

None yet. Planned for the demo:
- a public pairwise-preference dataset;
- a public image-classification dataset.

Both licences are to be checked before use.

## External services

| Service | Used for |
| --- | --- |
| https://testnet.ckbapp.dev/ (public CKB testnet RPC with indexer) | fnn's chain backend; balance queries |
| https://faucet-api.nervos.org | Testnet CKB claims (100,000 CKB per claim, at most 300,000 CKB per address per month) |
| Fiber testnet bootnodes (54.179.226.154, 16.163.7.105) | Peer discovery (fnn's default testnet config) |
