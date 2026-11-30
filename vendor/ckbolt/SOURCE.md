# Vendored CKBolt code

These files were copied from CKBolt (TEX Labs) so that TaskFiber can reuse its Fiber plumbing without changing CKBolt.
- **Permission.** The organiser confirmed on 2026-11-30 that TaskFiber may reuse CKBolt's code and infrastructure,
  provided TaskFiber is presented as a separate project (docs/ARCHITECTURE.md, "Reuse from CKBolt").
- **Licence.** CKBolt is licensed under the Business Source License 1.1. Its text is in `LICENSE` in this folder. The
  Additional Use Grant covers test networks only.
- **Ownership.** TEX Labs owns both projects.
- **No headers added.** CKBolt's source files carry no licence headers, so none are added here. The files stay
  byte-identical.

## Rules

- **Byte for byte, at their original paths.** `hub/` mirrors ckbolt-hub and `web/` mirrors ckbolt-web. Each file is read
  from the repository's committed HEAD with `git show`, never from a working copy.
- **Never edited by hand.** There are no patches. TaskFiber adapts to this code in its own files, for example
  `server/payments/fiber-payments.ts`.
- **Entries and the files they import.** `entries.json` lists what we asked for. `node scripts/vendor-ckbolt.mjs sync`
  copies those files and every file they import, and writes `manifest.json`, which lists every file with its source
  commit and SHA-256.
- **Checked.** `node scripts/vendor-ckbolt.mjs check`, part of `npm run check`, proves that the folder equals the
  manifest. When the CKBolt repositories sit next to this one, it also proves that each file equals the recorded commit.
- **Import aliases.** TaskFiber resolves the web files' `@/…` imports to `vendor/ckbolt/web/…`. TaskFiber's own code
  imports with `~/…`.

## What is used for what

| Module | Paths | Used by |
| --- | --- | --- |
| fnn JSON-RPC client, wire schemas (zod), mappers, error types, `FiberRpcAdapter`, and the constants, utils, ports and domain types they import | `hub/src/infrastructure/fiber/`, `hub/src/common/`, `hub/src/application/ports/`, `hub/src/domain/` | `server/payments/fiber-payments.ts` |
| Browser Fiber node: fiber-js loader and adapter, node controller, keys and keystore, storage, isolation check, single-tab lock, config, channel accept, peer dialing, CKB RPC reader, address encoding, withdraw (channel close) | `web/lib/wallets/fiber-browser/` and what it imports from `web/lib/` | `components/node/*` |
| React hooks: node key, node controller, polling | `web/components/app/fiber-node/use-*.ts` | `components/node/*` |

## Updating

1. `node scripts/vendor-ckbolt.mjs diff` shows which vendored files changed upstream since the recorded commits.
2. Commit the change in CKBolt, then run `node scripts/vendor-ckbolt.mjs sync`.
3. Run `npm run check`, then commit `vendor/ckbolt/` with the new commits in `manifest.json`.
