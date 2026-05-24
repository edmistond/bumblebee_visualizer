export type RunRow = {
  id: number;
  endpoint_id: string;
  endpoint_hostname: string | null;
  profile: string;
  run_id: string;
  scan_time: string | null;
  end_time: string | null;
  status: string;
  package_records_emitted: number | null;
  package_records_suppressed: number | null;
  findings_emitted: number | null;
  diagnostics_count: number | null;
  scanner_version: string | null;
  schema_version: string | null;
  finding_count: number;
  package_count: number;
  payload_json?: string;
};

export type FindingRow = {
  id: number;
  severity: string | null;
  finding_type: string | null;
  catalog_id: string | null;
  catalog_name: string | null;
  ecosystem: string | null;
  package_name: string | null;
  normalized_name: string | null;
  version: string | null;
  project_path: string | null;
  source_file: string | null;
  confidence: string | null;
  evidence: string | null;
  payload_json: string;
};

export type PackageRow = {
  id: number;
  ecosystem: string | null;
  package_name: string | null;
  normalized_name: string | null;
  version: string | null;
  project_path: string | null;
  root_kind: string | null;
  package_manager: string | null;
  source_type: string | null;
  source_file: string | null;
  confidence: string | null;
  has_lifecycle_scripts: number | null;
  payload_json: string;
};

export type RawRecordRow = {
  id: number;
  record_type: string;
  record_id: string | null;
  payload_json: string;
};

export type IngestStats = {
  accepted: number;
  packages: number;
  findings: number;
  summaries: number;
  skippedBlank: number;
  errors: Array<{ line: number; message: string }>;
  runIds: string[];
};
