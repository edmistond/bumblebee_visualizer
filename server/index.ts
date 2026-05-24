import Fastify, { type FastifyReply } from 'fastify';
import { createReadStream, existsSync, statSync } from 'node:fs';
import { extname, join, resolve } from 'node:path';
import { Readable } from 'node:stream';
import { db } from './db.js';
import { ingestNdjson } from './ingest.js';

const app = Fastify({ logger: true });
const port = Number(process.env.PORT ?? 3001);
const distPath = resolve(process.cwd(), 'dist');

for (const contentType of ['application/x-ndjson', 'text/plain', 'application/octet-stream']) {
  app.addContentTypeParser(contentType, (_request, payload, done) => {
    done(null, payload);
  });
}

app.get('/api/health', async () => ({ ok: true }));

app.post('/api/ingest', async (request, reply) => {
  const body = request.body;
  const stream = body instanceof Readable ? body : request.raw;
  const gzip = request.headers['content-encoding'] === 'gzip';
  const stats = await ingestNdjson(stream, { gzip });

  if (stats.errors.length > 0) {
    return reply.code(400).send(stats);
  }

  return reply.code(202).send(stats);
});

app.get('/api/runs', async () => {
  const rows = db
    .prepare(
      `
      SELECT
        r.id,
        r.endpoint_id,
        r.endpoint_hostname,
        r.profile,
        r.run_id,
        r.scan_time,
        r.end_time,
        r.status,
        r.package_records_emitted,
        r.package_records_suppressed,
        r.findings_emitted,
        r.diagnostics_count,
        r.scanner_version,
        r.schema_version,
        COALESCE(f.finding_count, 0) AS finding_count,
        COALESCE(p.package_count, 0) AS package_count
      FROM inventory_runs r
      LEFT JOIN (
        SELECT endpoint_id, profile, run_id, COUNT(*) AS finding_count
        FROM findings
        GROUP BY endpoint_id, profile, run_id
      ) f USING(endpoint_id, profile, run_id)
      LEFT JOIN (
        SELECT endpoint_id, profile, run_id, COUNT(*) AS package_count
        FROM packages
        GROUP BY endpoint_id, profile, run_id
      ) p USING(endpoint_id, profile, run_id)
      ORDER BY
        CASE WHEN COALESCE(f.finding_count, 0) > 0 THEN 0 ELSE 1 END,
        CASE WHEN r.status != 'complete' THEN 0 ELSE 1 END,
        COALESCE(r.end_time, r.scan_time, r.ingest_ts) DESC
      `
    )
    .all();

  return { runs: rows };
});

app.get('/api/runs/:id', async (request, reply) => {
  const id = Number((request.params as { id: string }).id);
  const run = db.prepare('SELECT * FROM inventory_runs WHERE id = ?').get(id);
  if (!run) return reply.code(404).send({ error: 'run not found' });
  return { run };
});

app.get('/api/runs/:id/findings', async (request, reply) => {
  const id = Number((request.params as { id: string }).id);
  const run = db.prepare('SELECT endpoint_id, profile, run_id FROM inventory_runs WHERE id = ?').get(id) as
    | { endpoint_id: string; profile: string; run_id: string }
    | undefined;
  if (!run) return reply.code(404).send({ error: 'run not found' });

  const rows = db
    .prepare(
      `
      SELECT *
      FROM findings
      WHERE endpoint_id = @endpoint_id AND profile = @profile AND run_id = @run_id
      ORDER BY
        CASE severity
          WHEN 'critical' THEN 0
          WHEN 'high' THEN 1
          WHEN 'medium' THEN 2
          WHEN 'low' THEN 3
          ELSE 4
        END,
        ecosystem,
        normalized_name
      `
    )
    .all(run);

  return { findings: rows };
});

app.get('/api/runs/:id/packages', async (request, reply) => {
  const id = Number((request.params as { id: string }).id);
  const query = request.query as { q?: string; ecosystem?: string; confidence?: string; limit?: string; offset?: string };
  const run = db.prepare('SELECT endpoint_id, profile, run_id FROM inventory_runs WHERE id = ?').get(id) as
    | { endpoint_id: string; profile: string; run_id: string }
    | undefined;
  if (!run) return reply.code(404).send({ error: 'run not found' });

  const filters = ['endpoint_id = @endpoint_id', 'profile = @profile', 'run_id = @run_id'];
  const params: Record<string, string | number> = { ...run };

  if (query.q) {
    filters.push(
      '(normalized_name LIKE @q OR package_name LIKE @q OR version LIKE @q OR source_file LIKE @q OR project_path LIKE @q)'
    );
    params.q = `%${query.q}%`;
  }
  if (query.ecosystem) {
    filters.push('ecosystem = @ecosystem');
    params.ecosystem = query.ecosystem;
  }
  if (query.confidence) {
    filters.push('confidence = @confidence');
    params.confidence = query.confidence;
  }

  const limit = Math.min(Number(query.limit ?? 250), 1000);
  const offset = Math.max(Number(query.offset ?? 0), 0);
  params.limit = limit;
  params.offset = offset;

  const where = filters.join(' AND ');
  const rows = db
    .prepare(
      `
      SELECT *
      FROM packages
      WHERE ${where}
      ORDER BY ecosystem, normalized_name, version, source_file
      LIMIT @limit OFFSET @offset
      `
    )
    .all(params);

  const count = db.prepare(`SELECT COUNT(*) AS count FROM packages WHERE ${where}`).get(params) as { count: number };
  return { packages: rows, count: count.count, limit, offset };
});

app.get('/api/runs/:id/raw', async (request, reply) => {
  const id = Number((request.params as { id: string }).id);
  const run = db.prepare('SELECT endpoint_id, profile, run_id FROM inventory_runs WHERE id = ?').get(id) as
    | { endpoint_id: string; profile: string; run_id: string }
    | undefined;
  if (!run) return reply.code(404).send({ error: 'run not found' });

  const rows = db
    .prepare(
      `
      SELECT id, record_type, record_id, payload_json
      FROM inventory_records_raw
      WHERE endpoint_id = @endpoint_id AND profile = @profile AND run_id = @run_id
      ORDER BY id
      LIMIT 500
      `
    )
    .all(run);

  return { records: rows };
});

const contentTypes: Record<string, string> = {
  '.css': 'text/css; charset=utf-8',
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
};

function sendStatic(reply: FastifyReply, requestedPath: string) {
  const relativePath = requestedPath.replace(/^\/+/, '') || 'index.html';
  const resolved = resolve(distPath, relativePath);
  if (!resolved.startsWith(distPath)) {
    return reply.code(404).send({ error: 'not found' });
  }

  const target = existsSync(resolved) && statSync(resolved).isFile() ? resolved : join(distPath, 'index.html');
  if (!existsSync(target)) {
    return reply.code(404).send({ error: 'not found' });
  }

  reply.type(contentTypes[extname(target)] ?? 'application/octet-stream');
  return reply.send(createReadStream(target));
}

if (existsSync(distPath)) {
  app.setNotFoundHandler((request, reply) => {
    if (request.method !== 'GET' || request.url.startsWith('/api/')) {
      return reply.code(404).send({ error: 'not found' });
    }

    return sendStatic(reply, request.url.split('?')[0] ?? '/');
  });
}

await app.listen({ port, host: '127.0.0.1' });
