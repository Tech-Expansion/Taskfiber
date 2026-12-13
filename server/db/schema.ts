/**
 * SQLite schema, as ordered migrations. A migration never changes once committed: add a new one instead.
 * Amounts are shannons stored as TEXT (bigint-safe); times are ms since the epoch (INTEGER).
 * See docs/ARCHITECTURE.md, "Data model".
 */
export const MIGRATIONS: readonly string[] = [
  /* 1: initial schema */ `
CREATE TABLE accounts (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  is_bot INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);

CREATE TABLE sessions (
  token_hash TEXT PRIMARY KEY,
  account_id TEXT NOT NULL REFERENCES accounts(id),
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);

-- The Fiber node an account is paid on and pays from: a browser node, or an fnn node the account runs (external).
CREATE TABLE nodes (
  account_id TEXT PRIMARY KEY REFERENCES accounts(id),
  node_id TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('browser', 'external')),
  funding_lock TEXT,
  address TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX nodes_node_id ON nodes(node_id);

-- Testnet CKB sent to a node so it can put its reserve into the platform's channel.
CREATE TABLE grants (
  id TEXT PRIMARY KEY,
  account_id TEXT NOT NULL REFERENCES accounts(id),
  node_id TEXT NOT NULL,
  purpose TEXT NOT NULL CHECK (purpose IN ('worker', 'requester')),
  ref TEXT NOT NULL,
  address TEXT NOT NULL,
  amount TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('queued', 'sent', 'confirmed', 'failed')),
  tx_hash TEXT,
  error TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  UNIQUE (node_id, purpose, ref)
);

-- Channels the platform opens to a node, which the node accepts with its own contribution.
CREATE TABLE channel_opens (
  id TEXT PRIMARY KEY,
  account_id TEXT NOT NULL REFERENCES accounts(id),
  node_id TEXT NOT NULL,
  purpose TEXT NOT NULL CHECK (purpose IN ('worker', 'requester')),
  ref TEXT NOT NULL,
  platform_amount TEXT NOT NULL,
  peer_amount TEXT NOT NULL,
  temporary_channel_id TEXT,
  channel_id TEXT,
  status TEXT NOT NULL CHECK (status IN ('requested', 'ready', 'failed')),
  error TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX channel_opens_node ON channel_opens(node_id, status);

CREATE TABLE projects (
  id TEXT PRIMARY KEY,
  requester_id TEXT NOT NULL REFERENCES accounts(id),
  title TEXT NOT NULL,
  task_type TEXT NOT NULL CHECK (task_type IN ('pairwise', 'image')),
  label_set TEXT NOT NULL,
  instructions TEXT NOT NULL,
  price TEXT NOT NULL,
  settings TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('funding', 'active', 'closing', 'closed')),
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  closed_at INTEGER
);

CREATE TABLE items (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES projects(id),
  seq INTEGER NOT NULL,
  payload TEXT NOT NULL,
  is_gold INTEGER NOT NULL,
  gold_answer TEXT,
  state TEXT NOT NULL CHECK (state IN ('open', 'final', 'needs_review')),
  next_slot TEXT,
  labels_needed INTEGER NOT NULL,
  audited INTEGER,
  final_label TEXT,
  agreement TEXT,
  confidence REAL,
  finalized_at INTEGER,
  UNIQUE (project_id, seq)
);
CREATE INDEX items_queue ON items(project_id, is_gold, state);

CREATE TABLE worker_projects (
  account_id TEXT NOT NULL REFERENCES accounts(id),
  project_id TEXT NOT NULL REFERENCES projects(id),
  status TEXT NOT NULL CHECK (status IN ('qualifying', 'failed', 'active', 'blocked')),
  accuracy REAL,
  tier TEXT,
  joined_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (account_id, project_id)
);

CREATE TABLE qualifications (
  id TEXT PRIMARY KEY,
  account_id TEXT NOT NULL REFERENCES accounts(id),
  project_id TEXT NOT NULL REFERENCES projects(id),
  item_ids TEXT NOT NULL,
  answers TEXT,
  correct INTEGER,
  passed INTEGER,
  started_at INTEGER NOT NULL,
  submitted_at INTEGER,
  UNIQUE (account_id, project_id)
);

-- Every item ever shown to a worker (qualification or batch): no item reaches the same worker twice.
CREATE TABLE exposures (
  account_id TEXT NOT NULL,
  item_id TEXT NOT NULL,
  project_id TEXT NOT NULL,
  at INTEGER NOT NULL,
  PRIMARY KEY (account_id, item_id)
);

-- The rolling window: gold answers (qualification and batches) and audit misses, oldest first by id.
CREATE TABLE trust_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  account_id TEXT NOT NULL,
  project_id TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('qualification', 'gold', 'audit_miss')),
  correct INTEGER NOT NULL,
  ref TEXT,
  created_at INTEGER NOT NULL
);
CREATE INDEX trust_events_worker ON trust_events(account_id, project_id, id);

CREATE TABLE batches (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES projects(id),
  account_id TEXT NOT NULL REFERENCES accounts(id),
  status TEXT NOT NULL CHECK (status IN ('open', 'passed', 'failed', 'expired')),
  reserved TEXT NOT NULL,
  issued_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  submitted_at INTEGER,
  failure TEXT,
  gold_correct INTEGER,
  gold_total INTEGER,
  accuracy REAL,
  tier TEXT,
  flags TEXT
);
CREATE UNIQUE INDEX batches_one_open ON batches(project_id, account_id) WHERE status = 'open';
CREATE INDEX batches_status ON batches(status, expires_at);

CREATE TABLE batch_items (
  batch_id TEXT NOT NULL REFERENCES batches(id),
  item_id TEXT NOT NULL REFERENCES items(id),
  position INTEGER NOT NULL,
  is_gold INTEGER NOT NULL,
  slot TEXT NOT NULL,
  PRIMARY KEY (batch_id, item_id)
);
CREATE INDEX batch_items_item ON batch_items(item_id);

CREATE TABLE labels (
  id TEXT PRIMARY KEY,
  item_id TEXT NOT NULL REFERENCES items(id),
  batch_id TEXT NOT NULL REFERENCES batches(id),
  account_id TEXT NOT NULL REFERENCES accounts(id),
  value TEXT NOT NULL,
  extra TEXT,
  ms_spent INTEGER,
  valid INTEGER NOT NULL,
  tier TEXT,
  weight REAL,
  created_at INTEGER NOT NULL,
  UNIQUE (item_id, account_id)
);
CREATE INDEX labels_item ON labels(item_id, valid, created_at);

-- Outgoing Fiber payments: a payout per passed batch, or a refund of a project's unspent budget.
CREATE TABLE transfers (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL CHECK (kind IN ('payout', 'refund')),
  project_id TEXT NOT NULL REFERENCES projects(id),
  account_id TEXT NOT NULL REFERENCES accounts(id),
  batch_id TEXT UNIQUE REFERENCES batches(id),
  amount TEXT NOT NULL,
  fee TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('awaiting_invoice', 'ready', 'sending', 'paid', 'failed')),
  invoice TEXT,
  invoice_expires_at INTEGER,
  payment_hash TEXT UNIQUE,
  preimage TEXT,
  routing_fee TEXT,
  attempts INTEGER NOT NULL DEFAULT 0,
  next_attempt_at INTEGER,
  last_error TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  paid_at INTEGER
);
CREATE INDEX transfers_status ON transfers(status, next_attempt_at);
CREATE INDEX transfers_account ON transfers(account_id, status);

-- Invoices of the platform node that a requester pays to fund a project.
CREATE TABLE fundings (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES projects(id),
  amount TEXT NOT NULL,
  invoice TEXT NOT NULL,
  payment_hash TEXT NOT NULL UNIQUE,
  status TEXT NOT NULL CHECK (status IN ('open', 'paid', 'expired')),
  expires_at INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  paid_at INTEGER
);

-- The project escrow. UNIQUE (kind, ref) makes every write idempotent.
CREATE TABLE ledger (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  project_id TEXT NOT NULL REFERENCES projects(id),
  kind TEXT NOT NULL CHECK (kind IN ('funding', 'reserve', 'release', 'reward', 'fee', 'refund')),
  amount TEXT NOT NULL,
  ref TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  UNIQUE (kind, ref)
);
CREATE INDEX ledger_project ON ledger(project_id);

-- Structured activity log: what the engine and the API did, for the admin view and the dashboards.
CREATE TABLE events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  at INTEGER NOT NULL,
  level TEXT NOT NULL,
  kind TEXT NOT NULL,
  project_id TEXT,
  account_id TEXT,
  ref TEXT,
  data TEXT
);
CREATE INDEX events_project ON events(project_id, id);
`,
  // 2026-12-02: what a requester tells workers beyond title and instructions (server/domain/details.ts). NULL on older
  // projects, read as defaults.
  `ALTER TABLE projects ADD COLUMN details TEXT;`,
  // 2026-12-04: the text classification task type. SQLite cannot change a CHECK constraint, so the table is rebuilt the
  // documented way (foreign keys are off around the migration transaction: db.ts).
  `
CREATE TABLE projects_new (
  id TEXT PRIMARY KEY,
  requester_id TEXT NOT NULL REFERENCES accounts(id),
  title TEXT NOT NULL,
  task_type TEXT NOT NULL CHECK (task_type IN ('pairwise', 'image', 'text')),
  label_set TEXT NOT NULL,
  instructions TEXT NOT NULL,
  price TEXT NOT NULL,
  settings TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('funding', 'active', 'closing', 'closed')),
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  closed_at INTEGER,
  details TEXT
);
INSERT INTO projects_new (id, requester_id, title, task_type, label_set, instructions, price, settings, status, created_at, updated_at, closed_at, details)
  SELECT id, requester_id, title, task_type, label_set, instructions, price, settings, status, created_at, updated_at, closed_at, details FROM projects;
DROP TABLE projects;
ALTER TABLE projects_new RENAME TO projects;
`,
  // 2026-12-04: a model's guess per item (real items: the requester's; check items: the server's, half of them wrong).
  `ALTER TABLE items ADD COLUMN suggestion TEXT;`,
  // 2026-12-04: API keys (server/services/api-keys.ts). Only the SHA-256 of a key is stored.
  `
CREATE TABLE api_keys (
  id TEXT PRIMARY KEY,
  account_id TEXT NOT NULL REFERENCES accounts(id),
  name TEXT NOT NULL,
  prefix TEXT NOT NULL,
  token_hash TEXT NOT NULL UNIQUE,
  created_at INTEGER NOT NULL,
  last_used_at INTEGER,
  revoked_at INTEGER
);
CREATE INDEX api_keys_account ON api_keys(account_id);
`,
  // 2026-12-04: webhooks (server/services/webhooks.ts). One endpoint per account; deliveries are made from the events
  // log after a cursor, deduplicated by `dedupe`.
  `
CREATE TABLE webhooks (
  account_id TEXT PRIMARY KEY REFERENCES accounts(id),
  url TEXT NOT NULL,
  secret TEXT NOT NULL,
  since_event_id INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE TABLE webhook_deliveries (
  id TEXT PRIMARY KEY,
  account_id TEXT NOT NULL REFERENCES accounts(id),
  dedupe TEXT NOT NULL UNIQUE,
  type TEXT NOT NULL,
  project_id TEXT,
  payload TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('pending', 'delivered', 'failed')),
  attempts INTEGER NOT NULL DEFAULT 0,
  next_attempt_at INTEGER NOT NULL,
  last_status INTEGER,
  last_error TEXT,
  created_at INTEGER NOT NULL,
  delivered_at INTEGER
);
CREATE INDEX webhook_deliveries_due ON webhook_deliveries(status, next_attempt_at);
CREATE INDEX webhook_deliveries_account ON webhook_deliveries(account_id);
CREATE TABLE webhook_cursor (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  last_event_id INTEGER NOT NULL
);
`,
  // 2026-12-12: the events a webhook picked (a JSON array), for workers and AI agents (work.available). NULL: the default
  // set, every event about the account's own projects and payments.
  `ALTER TABLE webhooks ADD COLUMN events TEXT;`,
  // 2026-12-12: worker channels TaskFiber closed as idle, or found closed by the node (server/engine/idle-channels.ts).
  `
ALTER TABLE channel_opens ADD COLUMN closed_at INTEGER;
ALTER TABLE channel_opens ADD COLUMN close_reason TEXT;
`,
  // 2026-12-13: the currency a project is priced and paid in, CKB or RUSD (server/domain/assets.ts), and the currency of
  // each channel the platform opens (a worker gets one per currency).
  `
ALTER TABLE projects ADD COLUMN currency TEXT NOT NULL DEFAULT 'CKB' CHECK (currency IN ('CKB', 'RUSD'));
ALTER TABLE channel_opens ADD COLUMN currency TEXT NOT NULL DEFAULT 'CKB' CHECK (currency IN ('CKB', 'RUSD'));
`,
];
