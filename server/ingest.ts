import { createGunzip } from 'node:zlib';
import { Readable } from 'node:stream';
import { createInterface } from 'node:readline';
import {
  booleanIntField,
  db,
  endpointHostname,
  endpointId,
  jsonText,
  numberField,
  stringField,
  type JsonRecord,
} from './db.js';

export type IngestStats = {
  accepted: number;
  packages: number;
  findings: number;
  summaries: number;
  skippedBlank: number;
  errors: Array<{ line: number; message: string }>;
  runIds: string[];
};

const insertRaw = db.prepare(`
  INSERT OR IGNORE INTO inventory_records_raw (
    record_type, record_id, run_id, endpoint_id, profile, schema_version, scanner_version, payload_json
  ) VALUES (
    @record_type, @record_id, @run_id, @endpoint_id, @profile, @schema_version, @scanner_version, @payload_json
  )
`);

const insertRun = db.prepare(`
  INSERT OR REPLACE INTO inventory_runs (
    endpoint_id, endpoint_hostname, profile, run_id, scan_time, end_time, status,
    package_records_emitted, package_records_suppressed, findings_emitted, diagnostics_count,
    http_batches_attempted, http_batches_succeeded, http_batches_failed, http_last_status,
    timed_out, roots_json, schema_version, scanner_version, payload_json
  ) VALUES (
    @endpoint_id, @endpoint_hostname, @profile, @run_id, @scan_time, @end_time, @status,
    @package_records_emitted, @package_records_suppressed, @findings_emitted, @diagnostics_count,
    @http_batches_attempted, @http_batches_succeeded, @http_batches_failed, @http_last_status,
    @timed_out, @roots_json, @schema_version, @scanner_version, @payload_json
  )
`);

const insertPackage = db.prepare(`
  INSERT OR IGNORE INTO packages (
    endpoint_id, profile, run_id, record_id, ecosystem, package_name, normalized_name, version,
    project_path, root_kind, package_manager, source_type, source_file, confidence,
    has_lifecycle_scripts, payload_json
  ) VALUES (
    @endpoint_id, @profile, @run_id, @record_id, @ecosystem, @package_name, @normalized_name, @version,
    @project_path, @root_kind, @package_manager, @source_type, @source_file, @confidence,
    @has_lifecycle_scripts, @payload_json
  )
`);

const insertFinding = db.prepare(`
  INSERT OR IGNORE INTO findings (
    endpoint_id, profile, run_id, record_id, severity, finding_type, catalog_id, catalog_name,
    ecosystem, package_name, normalized_name, version, project_path, source_file, confidence,
    evidence, payload_json
  ) VALUES (
    @endpoint_id, @profile, @run_id, @record_id, @severity, @finding_type, @catalog_id, @catalog_name,
    @ecosystem, @package_name, @normalized_name, @version, @project_path, @source_file, @confidence,
    @evidence, @payload_json
  )
`);

const insertRecord = db.transaction((record: JsonRecord) => {
  const recordType = stringField(record, 'record_type');
  const runId = stringField(record, 'run_id');
  if (!recordType) throw new Error('missing record_type');
  if (!runId) throw new Error('missing run_id');

  const payloadJson = jsonText(record);
  const base = {
    record_type: recordType,
    record_id: stringField(record, 'record_id'),
    run_id: runId,
    endpoint_id: endpointId(record),
    profile: stringField(record, 'profile'),
    schema_version: stringField(record, 'schema_version'),
    scanner_version: stringField(record, 'scanner_version'),
    payload_json: payloadJson,
  };

  insertRaw.run(base);

  if (recordType === 'scan_summary') {
    insertRun.run({
      ...base,
      endpoint_hostname: endpointHostname(record),
      scan_time: stringField(record, 'scan_time'),
      end_time: stringField(record, 'end_time'),
      status: stringField(record, 'status') ?? 'unknown',
      package_records_emitted: numberField(record, 'package_records_emitted'),
      package_records_suppressed: numberField(record, 'package_records_suppressed'),
      findings_emitted: numberField(record, 'findings_emitted'),
      diagnostics_count: numberField(record, 'diagnostics_count'),
      http_batches_attempted: numberField(record, 'http_batches_attempted'),
      http_batches_succeeded: numberField(record, 'http_batches_succeeded'),
      http_batches_failed: numberField(record, 'http_batches_failed'),
      http_last_status: numberField(record, 'http_last_status'),
      timed_out: booleanIntField(record, 'timed_out'),
      roots_json: Array.isArray(record.roots) ? jsonText(record.roots) : null,
    });
  }

  if (recordType === 'package') {
    insertPackage.run({
      ...base,
      ecosystem: stringField(record, 'ecosystem'),
      package_name: stringField(record, 'package_name'),
      normalized_name: stringField(record, 'normalized_name'),
      version: stringField(record, 'version'),
      project_path: stringField(record, 'project_path'),
      root_kind: stringField(record, 'root_kind'),
      package_manager: stringField(record, 'package_manager'),
      source_type: stringField(record, 'source_type'),
      source_file: stringField(record, 'source_file'),
      confidence: stringField(record, 'confidence'),
      has_lifecycle_scripts: booleanIntField(record, 'has_lifecycle_scripts'),
    });
  }

  if (recordType === 'finding') {
    insertFinding.run({
      ...base,
      severity: stringField(record, 'severity'),
      finding_type: stringField(record, 'finding_type'),
      catalog_id: stringField(record, 'catalog_id'),
      catalog_name: stringField(record, 'catalog_name'),
      ecosystem: stringField(record, 'ecosystem'),
      package_name: stringField(record, 'package_name'),
      normalized_name: stringField(record, 'normalized_name'),
      version: stringField(record, 'version'),
      project_path: stringField(record, 'project_path'),
      source_file: stringField(record, 'source_file'),
      confidence: stringField(record, 'confidence'),
      evidence: stringField(record, 'evidence'),
    });
  }
});

export async function ingestNdjson(stream: Readable, options?: { gzip?: boolean }): Promise<IngestStats> {
  const input = options?.gzip ? stream.pipe(createGunzip()) : stream;
  const rl = createInterface({ input, crlfDelay: Infinity });
  const stats: IngestStats = {
    accepted: 0,
    packages: 0,
    findings: 0,
    summaries: 0,
    skippedBlank: 0,
    errors: [],
    runIds: [],
  };
  const runIds = new Set<string>();

  let lineNumber = 0;
  for await (const line of rl) {
    lineNumber += 1;
    const trimmed = line.trim();
    if (!trimmed) {
      stats.skippedBlank += 1;
      continue;
    }

    try {
      const parsed = JSON.parse(trimmed) as unknown;
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        throw new Error('line is not a JSON object');
      }

      const record = parsed as JsonRecord;
      insertRecord(record);
      stats.accepted += 1;

      const recordType = stringField(record, 'record_type');
      if (recordType === 'package') stats.packages += 1;
      if (recordType === 'finding') stats.findings += 1;
      if (recordType === 'scan_summary') stats.summaries += 1;

      const runId = stringField(record, 'run_id');
      if (runId) runIds.add(runId);
    } catch (error) {
      stats.errors.push({
        line: lineNumber,
        message: error instanceof Error ? error.message : 'unknown import error',
      });
      if (stats.errors.length >= 20) break;
    }
  }

  stats.runIds = [...runIds];
  return stats;
}
