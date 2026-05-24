import type { FindingRow, IngestStats, PackageRow, RawRecordRow, RunRow } from './types';

async function getJson<T>(path: string): Promise<T> {
  const response = await fetch(path);
  if (!response.ok) throw new Error(await response.text());
  return response.json() as Promise<T>;
}

export async function fetchRuns(): Promise<RunRow[]> {
  const data = await getJson<{ runs: RunRow[] }>('/api/runs');
  return data.runs;
}

export async function fetchRun(id: number): Promise<RunRow> {
  const data = await getJson<{ run: RunRow }>(`/api/runs/${id}`);
  return data.run;
}

export async function fetchFindings(runId: number): Promise<FindingRow[]> {
  const data = await getJson<{ findings: FindingRow[] }>(`/api/runs/${runId}/findings`);
  return data.findings;
}

export async function fetchPackages(
  runId: number,
  params: { q?: string; ecosystem?: string; confidence?: string; limit?: number; offset?: number }
): Promise<{ packages: PackageRow[]; count: number; limit: number; offset: number }> {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== '') search.set(key, String(value));
  }
  return getJson(`/api/runs/${runId}/packages?${search.toString()}`);
}

export async function fetchRaw(runId: number): Promise<RawRecordRow[]> {
  const data = await getJson<{ records: RawRecordRow[] }>(`/api/runs/${runId}/raw`);
  return data.records;
}

export async function uploadNdjson(file: File): Promise<IngestStats> {
  const response = await fetch('/api/ingest', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-ndjson',
    },
    body: file,
  });

  const data = (await response.json()) as IngestStats;
  if (!response.ok) {
    const firstError = data.errors?.[0];
    throw new Error(firstError ? `Line ${firstError.line}: ${firstError.message}` : 'Import failed');
  }
  return data;
}
