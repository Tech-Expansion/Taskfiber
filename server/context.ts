import "reflect-metadata";
import { randomBytes } from "node:crypto";
import { CccChain, type ChainPort } from "./chain/chain";
import { FakeChain } from "./chain/fake-chain";
import { openDb, type Db } from "./db/db";
import { readEnv, type Env } from "./env";
import { FakePayments } from "./payments/fake-payments";
import { FiberPayments } from "./payments/fiber-payments";
import type { PaymentsPort } from "./payments/port";

/** Everything a service or an engine job needs, passed explicitly so tests can build their own. */
export interface AppContext {
  db: Db;
  payments: PaymentsPort;
  chain: ChainPort;
  env: Env;
  /** ms since the epoch. */
  now: () => number;
  /** Uniform in [0, 1): audit sampling, batch order, qualification picks. */
  random: () => number;
}

export function createContext(env: Env = readEnv()): AppContext {
  const fake = env.paymentsDriver === "fake";
  return {
    db: openDb(env.databasePath),
    payments: fake ? new FakePayments() : new FiberPayments(env.fiberRpcUrl, "testnet"),
    chain: fake ? new FakeChain() : new CccChain(env.ckbRpcUrl, env.grantWalletKey),
    env,
    now: Date.now,
    random: cryptoRandom,
  };
}

/** A uniform float in [0, 1) from the system's CSPRNG (audit sampling must not be predictable to workers). */
export function cryptoRandom(): number {
  return randomBytes(6).readUIntBE(0, 6) / 2 ** 48;
}

const KEY = Symbol.for("taskfiber.app");
type Holder = { [KEY]?: AppContext };

/** The process's context, created on first use. Kept on globalThis so Next.js dev reloads reuse one database handle. */
export function getApp(): AppContext {
  const holder = globalThis as Holder;
  holder[KEY] ??= createContext();
  return holder[KEY];
}
