<script setup lang="ts">
import { AlertTriangle, CheckCircle2, Database, FileJson, PackageSearch, RefreshCw, Upload } from '@lucide/vue';
import { computed, onMounted, ref, watch } from 'vue';
import { fetchFindings, fetchPackages, fetchRaw, fetchRun, fetchRuns, uploadNdjson } from './api';
import type { FindingRow, IngestStats, PackageRow, RawRecordRow, RunRow } from './types';

const runs = ref<RunRow[]>([]);
const selectedRunId = ref<number | null>(null);
const selectedRun = ref<RunRow | null>(null);
const findings = ref<FindingRow[]>([]);
const packages = ref<PackageRow[]>([]);
const rawRecords = ref<RawRecordRow[]>([]);
const packageCount = ref(0);
const packageOffset = ref(0);
const packageLimit = 250;

const loadingRuns = ref(false);
const loadingDetails = ref(false);
const importBusy = ref(false);
const error = ref<string | null>(null);
const importStats = ref<IngestStats | null>(null);
const activeTab = ref<'packages' | 'raw'>('packages');
const packageSearch = ref('');
const ecosystemFilter = ref('');
const confidenceFilter = ref('');
const selectedPayload = ref<string | null>(null);

const ecosystems = computed(() => {
  const values = new Set(packages.value.map((item) => item.ecosystem).filter(Boolean) as string[]);
  return [...values].sort();
});

const confidenceValues = computed(() => {
  const values = new Set(packages.value.map((item) => item.confidence).filter(Boolean) as string[]);
  return [...values].sort();
});

const hasRuns = computed(() => runs.value.length > 0);
const totalPages = computed(() => Math.max(1, Math.ceil(packageCount.value / packageLimit)));
const currentPage = computed(() => Math.floor(packageOffset.value / packageLimit) + 1);

function formatDate(value: string | null | undefined): string {
  if (!value) return 'Unknown';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat(undefined, {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(date);
}

function shortId(value: string | null | undefined): string {
  if (!value) return 'unknown';
  return value.length > 12 ? `${value.slice(0, 12)}...` : value;
}

function severityClass(severity: string | null): string {
  if (severity === 'critical') return 'bg-red-100 text-red-800 border-red-200';
  if (severity === 'high') return 'bg-orange-100 text-orange-800 border-orange-200';
  if (severity === 'medium') return 'bg-amber-100 text-amber-800 border-amber-200';
  if (severity === 'low') return 'bg-sky-100 text-sky-800 border-sky-200';
  return 'bg-zinc-100 text-zinc-700 border-zinc-200';
}

function statusClass(status: string): string {
  if (status === 'complete') return 'bg-emerald-100 text-emerald-800 border-emerald-200';
  if (status === 'partial') return 'bg-amber-100 text-amber-800 border-amber-200';
  if (status === 'error') return 'bg-red-100 text-red-800 border-red-200';
  return 'bg-zinc-100 text-zinc-700 border-zinc-200';
}

async function loadRuns() {
  loadingRuns.value = true;
  error.value = null;
  try {
    runs.value = await fetchRuns();
    if (!selectedRunId.value && runs.value[0]) {
      selectedRunId.value = runs.value[0].id;
    }
  } catch (err) {
    error.value = err instanceof Error ? err.message : 'Could not load runs';
  } finally {
    loadingRuns.value = false;
  }
}

async function loadPackages(offset = packageOffset.value) {
  if (!selectedRunId.value) return;
  const result = await fetchPackages(selectedRunId.value, {
    q: packageSearch.value,
    ecosystem: ecosystemFilter.value,
    confidence: confidenceFilter.value,
    limit: packageLimit,
    offset,
  });
  packages.value = result.packages;
  packageCount.value = result.count;
  packageOffset.value = result.offset;
}

async function loadDetails() {
  if (!selectedRunId.value) return;
  loadingDetails.value = true;
  error.value = null;
  selectedPayload.value = null;
  try {
    const [run, findingRows, rawRows] = await Promise.all([
      fetchRun(selectedRunId.value),
      fetchFindings(selectedRunId.value),
      fetchRaw(selectedRunId.value),
    ]);
    selectedRun.value = run;
    findings.value = findingRows;
    rawRecords.value = rawRows;
    await loadPackages(0);
  } catch (err) {
    error.value = err instanceof Error ? err.message : 'Could not load run details';
  } finally {
    loadingDetails.value = false;
  }
}

async function onFileChange(event: Event) {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];
  if (!file) return;

  importBusy.value = true;
  importStats.value = null;
  error.value = null;
  try {
    importStats.value = await uploadNdjson(file);
    await loadRuns();
  } catch (err) {
    error.value = err instanceof Error ? err.message : 'Import failed';
  } finally {
    importBusy.value = false;
    input.value = '';
  }
}

function selectRun(run: RunRow) {
  selectedRunId.value = run.id;
}

function showPayload(payload: string) {
  selectedPayload.value = JSON.stringify(JSON.parse(payload), null, 2);
}

function closePayload() {
  selectedPayload.value = null;
}

let filterTimer: number | undefined;
watch([packageSearch, ecosystemFilter, confidenceFilter], () => {
  window.clearTimeout(filterTimer);
  filterTimer = window.setTimeout(() => {
    void loadPackages(0);
  }, 200);
});

watch(selectedRunId, () => {
  packageSearch.value = '';
  ecosystemFilter.value = '';
  confidenceFilter.value = '';
  activeTab.value = 'packages';
  void loadDetails();
});

onMounted(() => {
  void loadRuns();
});
</script>

<template>
  <main class="min-h-screen bg-[#f7f7f4]">
    <header class="border-b border-zinc-200 bg-white">
      <div class="mx-auto flex max-w-[92rem] flex-col gap-4 px-3 py-5 sm:px-4 lg:flex-row lg:items-center lg:justify-between">
        <div>
          <h1 class="text-2xl font-semibold tracking-normal text-zinc-950">Bumblebee Visualizer</h1>
          <p class="mt-1 text-sm text-zinc-600">Run-first inventory review for Bumblebee NDJSON output.</p>
        </div>
        <div class="flex flex-wrap items-center gap-2">
          <button
            class="inline-flex h-10 items-center gap-2 rounded-md border border-zinc-300 bg-white px-3 text-sm font-medium text-zinc-800 hover:bg-zinc-50"
            type="button"
            @click="loadRuns"
          >
            <RefreshCw class="h-4 w-4" />
            Refresh
          </button>
          <label
            class="inline-flex h-10 cursor-pointer items-center gap-2 rounded-md bg-zinc-950 px-3 text-sm font-medium text-white hover:bg-zinc-800"
          >
            <Upload class="h-4 w-4" />
            Import NDJSON
            <input class="sr-only" type="file" accept=".ndjson,.jsonl,application/x-ndjson,text/plain" @change="onFileChange" />
          </label>
        </div>
      </div>
    </header>

    <div class="mx-auto grid max-w-[92rem] gap-3 px-3 py-4 sm:px-4 lg:grid-cols-[360px_1fr]">
      <aside class="min-w-0 border border-zinc-200 bg-white">
        <div class="flex items-center justify-between border-b border-zinc-200 px-4 py-3">
          <div class="flex items-center gap-2">
            <Database class="h-4 w-4 text-zinc-600" />
            <h2 class="text-sm font-semibold text-zinc-950">Runs</h2>
          </div>
          <span class="text-xs text-zinc-500">{{ runs.length }} total</span>
        </div>

        <div v-if="loadingRuns" class="px-4 py-8 text-sm text-zinc-500">Loading runs...</div>
        <div v-else-if="!hasRuns" class="px-4 py-8 text-sm text-zinc-500">
          Import a Bumblebee NDJSON file to populate the run list.
        </div>
        <div v-else class="max-h-[calc(100vh-170px)] overflow-auto">
          <button
            v-for="run in runs"
            :key="run.id"
            type="button"
            class="block w-full border-b border-zinc-100 px-4 py-3 text-left hover:bg-zinc-50"
            :class="selectedRunId === run.id ? 'bg-zinc-100' : 'bg-white'"
            @click="selectRun(run)"
          >
            <div class="flex items-center justify-between gap-3">
              <div class="min-w-0">
                <div class="truncate text-sm font-medium text-zinc-950">
                  {{ run.endpoint_hostname || run.endpoint_id }}
                </div>
                <div class="mt-1 truncate text-xs text-zinc-500">
                  {{ run.profile }} · {{ shortId(run.run_id) }}
                </div>
              </div>
              <span class="shrink-0 rounded border px-2 py-0.5 text-xs font-medium" :class="statusClass(run.status)">
                {{ run.status }}
              </span>
            </div>
            <div class="mt-2 flex items-center justify-between text-xs text-zinc-500">
              <span>{{ formatDate(run.end_time || run.scan_time) }}</span>
              <span>{{ run.finding_count }} findings · {{ run.package_count }} packages</span>
            </div>
          </button>
        </div>
      </aside>

      <section class="min-w-0">
        <div v-if="error" class="mb-4 border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
          {{ error }}
        </div>
        <div v-if="importBusy" class="mb-4 border border-zinc-200 bg-white px-4 py-3 text-sm text-zinc-600">
          Importing NDJSON...
        </div>
        <div v-if="importStats" class="mb-4 border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
          Imported {{ importStats.accepted }} records across {{ importStats.runIds.length }} run(s).
        </div>

        <div v-if="!selectedRun" class="border border-zinc-200 bg-white px-6 py-12 text-center">
          <FileJson class="mx-auto h-8 w-8 text-zinc-400" />
          <p class="mt-3 text-sm text-zinc-500">Select a run to inspect its findings and packages.</p>
        </div>

        <div v-else class="space-y-4">
          <div class="border border-zinc-200 bg-white">
            <div class="border-b border-zinc-200 px-4 py-3">
              <div class="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
                <div class="min-w-0">
                  <h2 class="truncate text-lg font-semibold text-zinc-950">
                    {{ selectedRun.endpoint_hostname || selectedRun.endpoint_id }}
                  </h2>
                  <p class="mt-1 text-sm text-zinc-500">
                    {{ selectedRun.profile }} · {{ selectedRun.run_id }}
                  </p>
                </div>
                <span class="w-fit rounded border px-2 py-1 text-xs font-medium" :class="statusClass(selectedRun.status)">
                  {{ selectedRun.status }}
                </span>
              </div>
            </div>
            <dl class="grid gap-px bg-zinc-200 sm:grid-cols-2 xl:grid-cols-4">
              <div class="bg-white px-4 py-3">
                <dt class="text-xs text-zinc-500">Completed</dt>
                <dd class="mt-1 text-sm font-medium text-zinc-950">{{ formatDate(selectedRun.end_time || selectedRun.scan_time) }}</dd>
              </div>
              <div class="bg-white px-4 py-3">
                <dt class="text-xs text-zinc-500">Packages</dt>
                <dd class="mt-1 text-sm font-medium text-zinc-950">{{ selectedRun.package_count }}</dd>
              </div>
              <div class="bg-white px-4 py-3">
                <dt class="text-xs text-zinc-500">Findings</dt>
                <dd class="mt-1 text-sm font-medium text-zinc-950">{{ selectedRun.finding_count }}</dd>
              </div>
              <div class="bg-white px-4 py-3">
                <dt class="text-xs text-zinc-500">Scanner</dt>
                <dd class="mt-1 text-sm font-medium text-zinc-950">{{ selectedRun.scanner_version || 'unknown' }}</dd>
              </div>
            </dl>
          </div>

          <section class="border border-zinc-200 bg-white">
            <div class="flex items-center justify-between border-b border-zinc-200 px-4 py-3">
              <div class="flex items-center gap-2">
                <AlertTriangle class="h-4 w-4 text-zinc-600" />
                <h3 class="text-sm font-semibold text-zinc-950">Findings</h3>
              </div>
              <span class="text-xs text-zinc-500">{{ findings.length }} total</span>
            </div>
            <div v-if="loadingDetails" class="px-4 py-6 text-sm text-zinc-500">Loading details...</div>
            <div v-else-if="findings.length === 0" class="flex items-center gap-2 px-4 py-6 text-sm text-zinc-500">
              <CheckCircle2 class="h-4 w-4 text-emerald-600" />
              No exposure findings were reported for this run.
            </div>
            <div v-else class="overflow-auto">
              <table class="min-w-full border-separate border-spacing-0 text-sm">
                <thead class="bg-zinc-50 text-left text-xs uppercase text-zinc-500">
                  <tr>
                    <th class="border-b border-zinc-200 px-3 py-2 font-medium">Severity</th>
                    <th class="border-b border-zinc-200 px-3 py-2 font-medium">Package</th>
                    <th class="border-b border-zinc-200 px-3 py-2 font-medium">Catalog</th>
                    <th class="border-b border-zinc-200 px-3 py-2 font-medium">Evidence</th>
                    <th class="border-b border-zinc-200 px-3 py-2 font-medium">Source</th>
                    <th class="border-b border-zinc-200 px-3 py-2 font-medium"></th>
                  </tr>
                </thead>
                <tbody>
                  <tr v-for="finding in findings" :key="finding.id" class="align-top">
                    <td class="border-b border-zinc-100 px-3 py-2">
                      <span class="rounded border px-2 py-0.5 text-xs font-medium" :class="severityClass(finding.severity)">
                        {{ finding.severity || 'unknown' }}
                      </span>
                    </td>
                    <td class="border-b border-zinc-100 px-3 py-2">
                      <div class="font-medium text-zinc-950">{{ finding.normalized_name || finding.package_name }}</div>
                      <div class="text-xs text-zinc-500">{{ finding.ecosystem }} · {{ finding.version }}</div>
                    </td>
                    <td class="max-w-[220px] border-b border-zinc-100 px-3 py-2 text-zinc-700">
                      <div class="truncate">{{ finding.catalog_name || finding.catalog_id }}</div>
                      <div class="truncate text-xs text-zinc-500">{{ finding.catalog_id }}</div>
                    </td>
                    <td class="max-w-[260px] border-b border-zinc-100 px-3 py-2 text-zinc-700">
                      <div class="line-clamp-2">{{ finding.evidence }}</div>
                    </td>
                    <td class="max-w-[260px] border-b border-zinc-100 px-3 py-2 text-xs text-zinc-500">
                      <div class="truncate">{{ finding.project_path }}</div>
                      <div class="truncate">{{ finding.source_file }}</div>
                    </td>
                    <td class="border-b border-zinc-100 px-3 py-2 text-right">
                      <button class="text-xs font-medium text-zinc-700 underline-offset-2 hover:underline" @click="showPayload(finding.payload_json)">
                        JSON
                      </button>
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          </section>

          <section class="border border-zinc-200 bg-white">
            <div class="flex flex-col gap-3 border-b border-zinc-200 px-4 py-3 xl:flex-row xl:items-center xl:justify-between">
              <div class="flex items-center gap-2">
                <PackageSearch class="h-4 w-4 text-zinc-600" />
                <h3 class="text-sm font-semibold text-zinc-950">Inventory</h3>
              </div>
              <div class="flex flex-wrap items-center gap-2">
                <button
                  class="h-9 rounded-md border px-3 text-sm font-medium"
                  :class="activeTab === 'packages' ? 'border-zinc-950 bg-zinc-950 text-white' : 'border-zinc-300 bg-white text-zinc-700'"
                  @click="activeTab = 'packages'"
                >
                  Packages
                </button>
                <button
                  class="h-9 rounded-md border px-3 text-sm font-medium"
                  :class="activeTab === 'raw' ? 'border-zinc-950 bg-zinc-950 text-white' : 'border-zinc-300 bg-white text-zinc-700'"
                  @click="activeTab = 'raw'"
                >
                  Raw
                </button>
              </div>
            </div>

            <div v-if="activeTab === 'packages'">
              <div class="grid gap-2 border-b border-zinc-200 px-4 py-3 md:grid-cols-[1fr_180px_180px]">
                <input
                  v-model="packageSearch"
                  class="h-10 rounded-md border border-zinc-300 px-3 text-sm outline-none focus:border-zinc-700"
                  placeholder="Search packages, versions, paths"
                />
                <select v-model="ecosystemFilter" class="h-10 rounded-md border border-zinc-300 px-3 text-sm">
                  <option value="">All ecosystems</option>
                  <option v-for="ecosystem in ecosystems" :key="ecosystem" :value="ecosystem">{{ ecosystem }}</option>
                </select>
                <select v-model="confidenceFilter" class="h-10 rounded-md border border-zinc-300 px-3 text-sm">
                  <option value="">All confidence</option>
                  <option v-for="confidence in confidenceValues" :key="confidence" :value="confidence">{{ confidence }}</option>
                </select>
              </div>
              <div class="overflow-auto">
                <table class="min-w-full border-separate border-spacing-0 text-sm">
                  <thead class="bg-zinc-50 text-left text-xs uppercase text-zinc-500">
                    <tr>
                      <th class="border-b border-zinc-200 px-3 py-2 font-medium">Package</th>
                      <th class="border-b border-zinc-200 px-3 py-2 font-medium">Ecosystem</th>
                      <th class="border-b border-zinc-200 px-3 py-2 font-medium">Manager</th>
                      <th class="border-b border-zinc-200 px-3 py-2 font-medium">Confidence</th>
                      <th class="border-b border-zinc-200 px-3 py-2 font-medium">Source</th>
                      <th class="border-b border-zinc-200 px-3 py-2 font-medium"></th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr v-for="pkg in packages" :key="pkg.id" class="align-top">
                      <td class="border-b border-zinc-100 px-3 py-2">
                        <div class="font-medium text-zinc-950">{{ pkg.normalized_name || pkg.package_name }}</div>
                        <div class="text-xs text-zinc-500">{{ pkg.version || 'unknown version' }}</div>
                        <div v-if="pkg.has_lifecycle_scripts" class="mt-1 text-xs font-medium text-amber-700">lifecycle scripts</div>
                      </td>
                      <td class="border-b border-zinc-100 px-3 py-2 text-zinc-700">{{ pkg.ecosystem || 'unknown' }}</td>
                      <td class="border-b border-zinc-100 px-3 py-2 text-zinc-700">{{ pkg.package_manager || pkg.source_type || 'unknown' }}</td>
                      <td class="border-b border-zinc-100 px-3 py-2 text-zinc-700">{{ pkg.confidence || 'unknown' }}</td>
                      <td class="max-w-[360px] border-b border-zinc-100 px-3 py-2 text-xs text-zinc-500">
                        <div class="truncate">{{ pkg.project_path }}</div>
                        <div class="truncate">{{ pkg.source_file }}</div>
                      </td>
                      <td class="border-b border-zinc-100 px-3 py-2 text-right">
                        <button class="text-xs font-medium text-zinc-700 underline-offset-2 hover:underline" @click="showPayload(pkg.payload_json)">
                          JSON
                        </button>
                      </td>
                    </tr>
                    <tr v-if="packages.length === 0">
                      <td class="px-3 py-6 text-sm text-zinc-500" colspan="6">No packages match the current filters.</td>
                    </tr>
                  </tbody>
                </table>
              </div>
              <div class="flex items-center justify-between border-t border-zinc-200 px-4 py-3 text-sm text-zinc-600">
                <span>Page {{ currentPage }} of {{ totalPages }} · {{ packageCount }} packages</span>
                <div class="flex gap-2">
                  <button
                    class="h-9 rounded-md border border-zinc-300 px-3 disabled:opacity-40"
                    :disabled="packageOffset === 0"
                    @click="loadPackages(Math.max(0, packageOffset - packageLimit))"
                  >
                    Previous
                  </button>
                  <button
                    class="h-9 rounded-md border border-zinc-300 px-3 disabled:opacity-40"
                    :disabled="packageOffset + packageLimit >= packageCount"
                    @click="loadPackages(packageOffset + packageLimit)"
                  >
                    Next
                  </button>
                </div>
              </div>
            </div>

            <div v-else class="overflow-auto">
              <table class="min-w-full border-separate border-spacing-0 text-sm">
                <thead class="bg-zinc-50 text-left text-xs uppercase text-zinc-500">
                  <tr>
                    <th class="border-b border-zinc-200 px-3 py-2 font-medium">Type</th>
                    <th class="border-b border-zinc-200 px-3 py-2 font-medium">Record ID</th>
                    <th class="border-b border-zinc-200 px-3 py-2 font-medium"></th>
                  </tr>
                </thead>
                <tbody>
                  <tr v-for="record in rawRecords" :key="record.id">
                    <td class="border-b border-zinc-100 px-3 py-2">{{ record.record_type }}</td>
                    <td class="border-b border-zinc-100 px-3 py-2 text-xs text-zinc-500">{{ record.record_id }}</td>
                    <td class="border-b border-zinc-100 px-3 py-2 text-right">
                      <button class="text-xs font-medium text-zinc-700 underline-offset-2 hover:underline" @click="showPayload(record.payload_json)">
                        JSON
                      </button>
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          </section>
        </div>
      </section>
    </div>

    <div v-if="selectedPayload" class="fixed inset-0 z-50 bg-black/30 p-4" @click.self="closePayload">
      <div class="ml-auto flex h-full max-w-3xl flex-col border border-zinc-300 bg-white shadow-xl">
        <div class="flex items-center justify-between border-b border-zinc-200 px-4 py-3">
          <h3 class="text-sm font-semibold text-zinc-950">Record JSON</h3>
          <button class="rounded-md border border-zinc-300 px-3 py-1 text-sm" @click="closePayload">Close</button>
        </div>
        <pre class="min-h-0 flex-1 overflow-auto p-4 text-xs leading-relaxed text-zinc-800">{{ selectedPayload }}</pre>
      </div>
    </div>
  </main>
</template>
