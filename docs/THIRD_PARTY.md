# Third-party code, data and services

Every library, dataset, vendored file and external service TaskFiber uses, with its licence. Add a row when you add a
dependency. No code is copied from other hackathon projects.

## Software (npm, from package.json)

| Name | Version | Licence | Used for |
| --- | --- | --- | --- |
| fnn (nervosnetwork/fiber) | v0.10.1 | MIT | The platform's Fiber node (a binary, run separately). Locally, `scripts/local-nodes.mjs` downloads the release for the computer from GitHub and checks its SHA-256; it is not in the repository |
| @nervosnetwork/fiber-js | 0.10.1 | MIT | The browser Fiber node (WASM), through the vendored CKBolt library |
| @ckb-ccc/core | 1.23.0 | MIT | Addresses, balances and the grant wallet's transfers |
| next | 16.4.6 | MIT | Web app and API |
| react, react-dom | 19.2.0 | MIT | UI |
| better-sqlite3 | 11.10.0 | MIT | Database |
| zod | 3.25.76 | MIT | Request validation; the vendored fnn RPC schemas |
| @nestjs/common, reflect-metadata, rxjs | 11.2.7, 0.2.2, 7.8.2 | MIT, Apache-2.0, Apache-2.0 | Imported by the vendored CKBolt RPC client (error status codes) |
| ws | 8.22.0 | MIT | Imported by the vendored CKBolt RPC client |
| @noble/hashes | 2.4.0 | MIT | Browser node key handling (vendored CKBolt code) |
| tailwindcss, @tailwindcss/postcss, tw-animate-css | 4.3.3, 4.3.3, 1.3.3 | MIT | Styles |
| @radix-ui/* (dialog, progress, slot, tabs), class-variance-authority, clsx, tailwind-merge, lucide-react | see package.json | MIT (lucide: ISC) | UI primitives and icons |
| Audiowide, Geist, Geist Mono (Google Fonts, through next/font) | — | SIL Open Font License 1.1 | Display, body and mono type; downloaded at build time and served by the app |
| Saira, weight 500, digits 0–9 only (`app/fonts/saira-digits.woff2`, subset by the Google Fonts API; Copyright 2020 The Saira Project Authors) | — | SIL Open Font License 1.1, no reserved font name (`app/fonts/Saira-OFL.txt`) | The digits of display type, because Audiowide's slashed zero reads as "⊘" (2026-12-02) |
| sonner | 2.0.8 | MIT | Toasts |
| qrcode | 1.5.4 | MIT | Invoice QR codes, drawn locally |
| Ollama, gemma3:4b, qwen3.5:2b (not installed by npm, not shipped) | 0.40.21 | MIT (Ollama); Gemma Terms of Use (gemma3); Apache-2.0 (qwen3.5) | Only the AI worker test scripts (`scripts/e2e/ai-worker*.mjs`) call them, on the tester's machine |
| vitest, tsx, typescript, playwright-core | dev | MIT, MIT, Apache-2.0, Apache-2.0 | Tests and scripts; playwright-core drives the system Chrome in the browser tests |

## Vendored code from TEX Labs's own product (allowed by the organiser, 2026-11-30)

| Source | Licence | What | Rule |
| --- | --- | --- | --- |
| CKBolt (ckbolt-hub at 5875e08, ckbolt-web at 8c73b47), TEX Labs | Business Source License 1.1, licensor TEX Labs (the same owner). Additional Use Grant: test networks only | fnn JSON-RPC client and adapter (25 files); browser Fiber node library and React hooks (40 files) | Byte for byte under `vendor/ckbolt/`, no patches. `scripts/vendor-ckbolt.mjs check` proves it. See vendor/ckbolt/SOURCE.md. |

Fiberfly's code was not copied. Its reserve-grant idea (testnet CKB so a browser node can accept a channel) was
reimplemented in `server/services/nodes.ts` and `server/engine/jobs.ts`.

## Brand assets

| Source | Licence | What |
| --- | --- | --- |
| The CKB token mark: nervosnetwork/ckb-explorer-frontend, `public/images/tokens/ckb_token.svg` (https://github.com/nervosnetwork/ckb-explorer-frontend) | MIT, Copyright (c) 2019-2025 Nervos Foundation. The Nervos media kit (https://www.nervos.org/media-kit): "The Nervos symbol and token may be used alone in small spaces in digital UI ... Please don't edit, change, distort, recolor, or reconfigure it." | Shown next to every CKB amount (`components/app/ckb-mark.tsx`): its two polygons unmodified and black, on a light disc so it shows on the dark UI. Copy of the file: `public/brand/ckb_token.svg`. |

## UI template

| Source | Licence | What |
| --- | --- | --- |
| The team's "modern-landing-page" template (`modern-landing-page.zip`, made with v0.app; in use since 2026-12-01) | TEX Labs' | The look: a 3D scene behind every page, Audiowide capitals, the red neon glow, pill buttons, the purple. No file was copied: its `app/page.tsx` is one hero screen, and TaskFiber's tokens, kit and pages were written to match it. Its stock images are not used. |
| The template's background, a Spline scene ("motion trails"), used for reference only | — | Embedded from Spline from 2026-12-01 to 2026-12-02, then replaced: the "Built with Spline" badge had to go, and the embed showed only in Chromium. TaskFiber's background (`components/scene/trails.ts`) and hero knot (`components/landing/knot.ts`) are its own WebGL code, written after the look of the scene; nothing of Spline's is downloaded, copied or loaded. |
| The team's earlier "SIGNAL" template (`interface.zip`, made with v0.app), until 2026-12-01 | TEX Labs'; shadcn/ui components are MIT | `components/ui/*` (shadcn primitives) and `lib/utils.ts` remain. Its split-flap, scramble and noise components were removed with the restyle. |

## Data

| Dataset | Licence | Used as |
| --- | --- | --- |
| Pairwise sample (`scripts/build-samples.mjs` → `data/samples/pairwise.json`) | TaskFiber's own: written for the demo | 42 gold and 70 real items |
| Reviews sample (`data/samples/reviews.json`) | TaskFiber's own: 100 short product reviews written for the demo; the "model" suggestions on it are hand-written too | 40 gold and 60 real items |
| Oxford-IIIT Pet Dataset, O. M. Parkhi, A. Vedaldi, A. Zisserman, C. V. Jawahar, https://www.robots.ox.ac.uk/~vgg/data/pets/ | CC BY-SA 4.0 (image copyright remains with the original owners) | 100 images (cat, dog), resized to 384 px |
| Caltech-101, L. Fei-Fei, R. Fergus, P. Perona, https://data.caltech.edu/records/mzrjq-6wc02 | CC BY 4.0 | 50 images (other), resized to 384 px |

`data/samples/pets-SOURCES.md` maps every image to its source file. It stays server-side, because source names reveal
the labels.

## External services

| Service | Used for |
| --- | --- |
| https://testnet.ckbapp.dev/ (public CKB testnet RPC with indexer) | fnn's chain backend; balances; grant transactions |
| https://faucet-api.nervos.org | Testnet CKB for the grant wallet (at most 300,000 CKB per address per month) |
| Fiber testnet bootnodes (54.179.226.154, 16.163.7.105) | Peer discovery (fnn's default testnet config) |
| Google Fonts, through next/font at build time | Audiowide, Geist, Geist Mono (self-hosted in the build) |
