# Bumblebee Visualizer

A local web UI for inspecting [Bumblebee](https://github.com/perplexityai/bumblebee) NDJSON inventory output.

The app is run-first: the main page lists `scan_summary` records, then each run opens into findings, packages, and raw record JSON. File import and direct Bumblebee HTTP ingestion are both implemented.

## Requirements

- Node.js with npm 11.10.0 or newer
- `sfw` for npm commands
  - This is the free Socket Firewall to mitigate against supply-chain attacks. Please [see their documentation](https://docs.socket.dev/docs/socket-firewall-free) for more details.
- Bumblebee, if you want to generate fresh inventory data

This repo includes an `.npmrc` with `min-release-age=7`, so dependency installs intentionally avoid packages released in the last seven days.

## Install

```sh
sfw npm install
```

## Run In Development

```sh
sfw npm run dev
```

This starts:

- Frontend: `http://localhost:5173/`
- API: `http://127.0.0.1:3001/`

The Vite dev server proxies `/api` requests to the API server.

## Build And Run

```sh
sfw npm run build
sfw npm start
```

The production server listens on `http://127.0.0.1:3001/` by default and serves both the API and the built frontend.

Set a different port with:

```sh
PORT=8080 sfw npm start
```

## Database

SQLite data is stored at:

```text
data/bumblebee.sqlite
```

Override that path with:

```sh
BUMBLEBEE_DB_PATH=/path/to/bumblebee.sqlite sfw npm run dev
```

The database and WAL files are ignored by version control.

## Import An Existing NDJSON File

Start the app, open `http://localhost:5173/`, then use **Import NDJSON**.

The importer streams the file line by line, so it does not need to load the whole file into memory. Each JSON line is stored raw, and the app also indexes key fields for runs, findings, and packages.

You can generate a file with Bumblebee like:

```sh
bumblebee scan --profile baseline > inventory.ndjson
```

Or:

```sh
bumblebee scan \
  --profile project \
  --root "$HOME/code" \
  --root "$HOME/Developer" \
  > inventory.ndjson
```

## Push Directly From Bumblebee

The direct HTTP collector is already implemented at:

```text
POST /api/ingest
Content-Type: application/x-ndjson
```

In development, point Bumblebee at the API server:

```sh
bumblebee scan \
  --profile baseline \
  --output http \
  --http-url http://127.0.0.1:3001/api/ingest \
  --http-allow-insecure
```

For project scans:

```sh
bumblebee scan \
  --profile project \
  --root "$HOME/code" \
  --output http \
  --http-url http://127.0.0.1:3001/api/ingest \
  --http-allow-insecure
```

The endpoint accepts plain NDJSON and gzip-compressed NDJSON. It treats parse errors as a failed batch and returns non-2xx, matching Bumblebee's all-or-nothing HTTP batch model.

## Current Scope

Implemented:

- Run list based on `record_type = "scan_summary"`
- Run detail view
- Findings-first review
- Package table with search, ecosystem filter, confidence filter, and pagination
- Raw JSON drilldown
- File import through the UI
- Bumblebee-compatible HTTP ingestion
- SQLite persistence

Not implemented yet:

- Bearer token or HMAC verification for the collector
- Cross-run package drift comparison
- Current-state promotion views across latest complete baseline/project runs
- Multi-user access controls

For now, run the collector on localhost or behind a trusted tunnel/proxy only.

## Useful Checks

```sh
sfw npm run typecheck
sfw npm run build
sfw npm audit
```
