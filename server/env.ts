/**
 * Server settings from the environment (.env.example lists them). Read once per process. Amounts in whole CKB here are
 * converted to shannons where they are used.
 */
export interface Env {
  databasePath: string;
  paymentsDriver: "fiber" | "fake";
  /** The platform fnn's JSON-RPC (private: 127.0.0.1 or the Docker network). */
  fiberRpcUrl: string;
  /** Multiaddrs browser nodes dial to reach the platform node: /ip4/…/tcp/…/ws/p2p/… or /dns4/…/tcp/443/wss/p2p/…. */
  platformDialAddrs: string[];
  /** CKB JSON-RPC with indexer, for balances and grants. */
  ckbRpcUrl: string;
  grantWalletKey: string | undefined;
  workerGrantCkb: number;
  workerContributionCkb: number;
  workerChannelCkb: number;
  /** RUSD the platform puts into a worker's RUSD channel (at least 10, so the worker's node accepts it by itself). */
  workerChannelRusd: number;
  /** CKB granted to a browser node for its side's reserve in an RUSD channel (about 180) plus the change cell and fee. */
  rusdReserveGrantCkb: number;
  /** A worker channel with no payout and no batch for this many days is closed (server/engine/idle-channels.ts); 0: never. */
  workerChannelIdleDays: number;
  requesterChannelCkb: number;
  /** A requester's grant is the budget plus this (reserve, change cell, fees). */
  requesterGrantExtraCkb: number;
  requesterGrantMaxCkb: number;
  grantDailyCapCkb: number;
  payoutTlcExpiryLimitMinutes: number;
  adminToken: string | undefined;
  engineEnabled: boolean;
  engineIntervalMs: number;
  /** Local tests only: lets webhooks use http:// and private addresses (server/net/safe-post.ts). Never set in production. */
  webhooksAllowPrivate: boolean;
}

const num = (raw: string | undefined, fallback: number): number => {
  const n = Number(raw);
  return raw !== undefined && raw.trim() !== "" && Number.isFinite(n) ? n : fallback;
};

const list = (raw: string | undefined): string[] =>
  (raw ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);

export function readEnv(e: Record<string, string | undefined> = process.env): Env {
  return {
    databasePath: e.DATABASE_PATH || "data/taskfiber.db",
    paymentsDriver: e.PAYMENTS_DRIVER === "fake" ? "fake" : "fiber",
    fiberRpcUrl: e.FIBER_RPC_URL || "http://127.0.0.1:8327",
    platformDialAddrs: list(e.PLATFORM_DIAL_ADDRS),
    ckbRpcUrl: e.CKB_RPC_URL || "https://testnet.ckbapp.dev/",
    grantWalletKey: e.GRANT_WALLET_PRIVATE_KEY || undefined,
    workerGrantCkb: num(e.WORKER_GRANT_CKB, 170),
    workerContributionCkb: num(e.WORKER_CONTRIBUTION_CKB, 100),
    workerChannelCkb: num(e.WORKER_CHANNEL_CKB, 500),
    workerChannelRusd: num(e.WORKER_CHANNEL_RUSD, 100),
    rusdReserveGrantCkb: num(e.RUSD_RESERVE_GRANT_CKB, 250),
    workerChannelIdleDays: num(e.WORKER_CHANNEL_IDLE_DAYS, 3),
    requesterChannelCkb: num(e.REQUESTER_CHANNEL_CKB, 150),
    requesterGrantExtraCkb: num(e.REQUESTER_GRANT_EXTRA_CKB, 175),
    requesterGrantMaxCkb: num(e.REQUESTER_GRANT_MAX_CKB, 5_000),
    grantDailyCapCkb: num(e.GRANT_DAILY_CAP_CKB, 50_000),
    payoutTlcExpiryLimitMinutes: num(e.PAYOUT_TLC_EXPIRY_LIMIT_MINUTES, 420),
    adminToken: e.ADMIN_TOKEN || undefined,
    engineEnabled: e.ENGINE_ENABLED !== "false",
    engineIntervalMs: num(e.ENGINE_INTERVAL_MS, 2_000),
    webhooksAllowPrivate: e.WEBHOOKS_ALLOW_PRIVATE === "1",
  };
}
