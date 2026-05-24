import Database from 'better-sqlite3';
import { mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';

const dbPath = process.env.BUMBLEBEE_DB_PATH ?? join(process.cwd(), 'data', 'bumblebee.sqlite');
mkdirSync(dirname(dbPath), { recursive: true });

export const db = new Database(dbPath);
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

db.exec(`
  CREATE TABLE IF NOT EXISTS inventory_records_raw (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    ingest_ts TEXT NOT NULL DEFAULT (datetime('now')),
    record_type TEXT NOT NULL,
    record_id TEXT,
    run_id TEXT NOT NULL,
    endpoint_id TEXT NOT NULL,
    profile TEXT,
    schema_version TEXT,
    scanner_version TEXT,
    payload_json TEXT NOT NULL,
    UNIQUE(endpoint_id, run_id, record_id) ON CONFLICT IGNORE
  );

  CREATE INDEX IF NOT EXISTS idx_raw_run ON inventory_records_raw(endpoint_id, profile, run_id);
  CREATE INDEX IF NOT EXISTS idx_raw_type ON inventory_records_raw(record_type);

  CREATE TABLE IF NOT EXISTS inventory_runs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    ingest_ts TEXT NOT NULL DEFAULT (datetime('now')),
    endpoint_id TEXT NOT NULL,
    endpoint_hostname TEXT,
    profile TEXT NOT NULL,
    run_id TEXT NOT NULL,
    scan_time TEXT,
    end_time TEXT,
    status TEXT NOT NULL,
    package_records_emitted INTEGER,
    package_records_suppressed INTEGER,
    findings_emitted INTEGER,
    diagnostics_count INTEGER,
    http_batches_attempted INTEGER,
    http_batches_succeeded INTEGER,
    http_batches_failed INTEGER,
    http_last_status INTEGER,
    timed_out INTEGER,
    roots_json TEXT,
    schema_version TEXT,
    scanner_version TEXT,
    payload_json TEXT NOT NULL,
    UNIQUE(endpoint_id, profile, run_id) ON CONFLICT REPLACE
  );

  CREATE INDEX IF NOT EXISTS idx_runs_recent ON inventory_runs(end_time DESC, scan_time DESC);
  CREATE INDEX IF NOT EXISTS idx_runs_status ON inventory_runs(status);

  CREATE TABLE IF NOT EXISTS packages (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    endpoint_id TEXT NOT NULL,
    profile TEXT,
    run_id TEXT NOT NULL,
    record_id TEXT,
    ecosystem TEXT,
    package_name TEXT,
    normalized_name TEXT,
    version TEXT,
    project_path TEXT,
    root_kind TEXT,
    package_manager TEXT,
    source_type TEXT,
    source_file TEXT,
    confidence TEXT,
    has_lifecycle_scripts INTEGER,
    payload_json TEXT NOT NULL,
    UNIQUE(endpoint_id, run_id, record_id) ON CONFLICT IGNORE
  );

  CREATE INDEX IF NOT EXISTS idx_packages_run ON packages(endpoint_id, profile, run_id);
  CREATE INDEX IF NOT EXISTS idx_packages_name ON packages(normalized_name, package_name);
  CREATE INDEX IF NOT EXISTS idx_packages_ecosystem ON packages(ecosystem);

  CREATE TABLE IF NOT EXISTS findings (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    endpoint_id TEXT NOT NULL,
    profile TEXT,
    run_id TEXT NOT NULL,
    record_id TEXT,
    severity TEXT,
    finding_type TEXT,
    catalog_id TEXT,
    catalog_name TEXT,
    ecosystem TEXT,
    package_name TEXT,
    normalized_name TEXT,
    version TEXT,
    project_path TEXT,
    source_file TEXT,
    confidence TEXT,
    evidence TEXT,
    payload_json TEXT NOT NULL,
    UNIQUE(endpoint_id, run_id, record_id) ON CONFLICT IGNORE
  );

  CREATE INDEX IF NOT EXISTS idx_findings_run ON findings(endpoint_id, profile, run_id);
  CREATE INDEX IF NOT EXISTS idx_findings_severity ON findings(severity);
`);

export type JsonRecord = Record<string, unknown>;

export function stringField(record: JsonRecord, key: string): string | null {
  const value = record[key];
  return typeof value === 'string' ? value : null;
}

export function numberField(record: JsonRecord, key: string): number | null {
  const value = record[key];
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

export function booleanIntField(record: JsonRecord, key: string): number | null {
  const value = record[key];
  return typeof value === 'boolean' ? (value ? 1 : 0) : null;
}

export function endpointId(record: JsonRecord): string {
  const endpoint = record.endpoint;
  if (!endpoint || typeof endpoint !== 'object') {
    return 'unknown-endpoint';
  }

  const values = endpoint as JsonRecord;
  const deviceId = stringField(values, 'device_id');
  if (deviceId) return deviceId;

  const hostname = stringField(values, 'hostname') ?? 'unknown-host';
  const username = stringField(values, 'username') ?? 'unknown-user';
  const uid = stringField(values, 'uid') ?? 'unknown-uid';
  return `${hostname}:${username}:${uid}`;
}

export function endpointHostname(record: JsonRecord): string | null {
  const endpoint = record.endpoint;
  if (!endpoint || typeof endpoint !== 'object') return null;
  return stringField(endpoint as JsonRecord, 'hostname');
}

export function jsonText(value: unknown): string {
  return JSON.stringify(value);
}
