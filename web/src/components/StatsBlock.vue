<script setup lang="ts">
import { computed, ref, watch } from "vue";
import { api, relative, type GuildDetail } from "../api";
import { roleOf } from "../guild";
import { lang, t } from "../i18n";
import { toastError } from "../toast";
import RoleChip from "./RoleChip.vue";

interface Stats {
  members: number;
  assigned_7d: number;
  assigned_30d: number;
  assigned_all: number;
  removed_30d: number;
  fails_24h: number;
  fails_7d: number;
  lockouts_7d: number;
  last_assigned: string | null;
}
interface Day {
  day: string;
  assigned: number;
  fails: number;
}
interface ButtonRow {
  id: string;
  panel_id: string;
  label: string;
  enabled: boolean;
  members: number;
  assigned_30d: number;
  fails_7d: number;
}
interface CodeRow {
  id: string;
  name: string | null;
  role_id: string;
  members: number;
  assigned_30d: number;
  last_assigned: string | null;
}

const props = defineProps<{ path: string; d: GuildDetail; kind: "guild" | "panel" | "button" }>();

const data = ref<{ stats: Stats; daily: Day[]; buttons?: ButtonRow[]; codes?: CodeRow[] } | null>(null);

async function load() {
  try {
    data.value = await api(props.path);
  } catch (err) {
    toastError(err);
  }
}
watch(() => props.path, load, { immediate: true });
defineExpose({ reload: load });

const s = computed(() => data.value?.stats);
const dayLabel = (day: string) => new Date(`${day}T12:00:00`).toLocaleDateString(lang.value, { day: "numeric", month: "short" });

const charts = computed(() => {
  const days = data.value?.daily ?? [];
  const series = [
    { key: "assigned" as const, title: t.value.stats.chartAssigned, cls: "assigned" },
    { key: "fails" as const, title: t.value.stats.chartFails, cls: "fails" },
  ];
  return series.map((x) => {
    const values = days.map((d) => d[x.key]);
    return { ...x, values, total: values.reduce((a, b) => a + b, 0), peak: Math.max(1, ...values) };
  });
});
const hover = ref<{ chart: string; i: number } | null>(null);

const rows = computed(() => {
  const list = [...(data.value?.buttons ?? [])];
  return props.kind === "guild" ? list.sort((a, b) => b.assigned_30d - a.assigned_30d || b.members - a.members) : list;
});
const panelTitle = (id: string) => props.d.panels.find((p) => p.id === id)?.title ?? "";
</script>

<template>
  <div class="stats">
    <div v-if="!s" class="skeleton" style="height: 120px" />
    <template v-else>
      <div class="tiles">
        <div class="tile">
          <span class="tile-label">{{ t.stats.members }}</span>
          <strong class="tile-value">{{ s.members }}</strong>
          <span class="tile-sub">{{ t.stats.lastAssigned(relative(s.last_assigned)) }}</span>
        </div>
        <div class="tile">
          <span class="tile-label">{{ t.stats.assigned30 }}</span>
          <strong class="tile-value">{{ s.assigned_30d }}</strong>
          <span class="tile-sub">{{ t.stats.assignedSub(s.assigned_7d, s.assigned_all) }}</span>
        </div>
        <div class="tile">
          <span class="tile-label">{{ t.stats.fails7 }}</span>
          <strong class="tile-value">{{ s.fails_7d }}</strong>
          <span class="tile-sub">{{ t.stats.failsSub(s.fails_24h) }}</span>
        </div>
        <div class="tile">
          <span class="tile-label">{{ t.stats.lockouts7 }}</span>
          <strong class="tile-value">{{ s.lockouts_7d }}</strong>
          <span class="tile-sub">{{ t.stats.removedSub(s.removed_30d) }}</span>
        </div>
      </div>

      <div class="charts">
        <figure v-for="c in charts" :key="c.key" class="chart-box">
          <figcaption>
            <span>{{ c.title }}</span>
            <span class="faint">{{ t.stats.total30(c.total) }}</span>
          </figcaption>
          <div class="chart" role="img" :aria-label="`${c.title}: ${t.stats.total30(c.total)}`" @pointerleave="hover = null">
            <div
              v-for="(v, i) in c.values"
              :key="i"
              class="col"
              @pointerenter="hover = { chart: c.key, i }"
            >
              <span class="bar" :class="[c.cls, { zero: !v }]" :style="{ height: v ? `${(v / c.peak) * 100}%` : undefined }" />
              <span v-if="hover?.chart === c.key && hover.i === i" class="tip" :class="{ left: i > c.values.length - 6, right: i < 5 }">
                {{ dayLabel(data!.daily[i]!.day) }} · <strong>{{ v }}</strong>
              </span>
            </div>
          </div>
          <div class="axis">
            <span>{{ data!.daily.length ? dayLabel(data!.daily[0]!.day) : "" }}</span><span>{{ t.admin.today }}</span>
          </div>
        </figure>
      </div>

      <div v-if="kind !== 'button' && rows.length" class="table-wrap">
        <table>
          <thead>
            <tr>
              <th>{{ t.stats.colButton }}</th>
              <th class="num">{{ t.stats.colMembers }}</th>
              <th class="num">{{ t.stats.colAssigned }}</th>
              <th class="num">{{ t.stats.colFails }}</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="r in rows" :key="r.id">
              <td>
                <span class="strong">{{ r.label }}</span>
                <span v-if="!r.enabled" class="faint"> · {{ t.stats.disabled }}</span>
                <span v-if="kind === 'guild'" class="faint small"> · {{ panelTitle(r.panel_id) }}</span>
              </td>
              <td class="num">{{ r.members }}</td>
              <td class="num">{{ r.assigned_30d }}</td>
              <td class="num">{{ r.fails_7d }}</td>
            </tr>
          </tbody>
        </table>
      </div>

      <div v-if="kind === 'button' && data!.codes?.length" class="table-wrap">
        <table>
          <thead>
            <tr>
              <th>{{ t.stats.colCode }}</th>
              <th>{{ t.stats.colRole }}</th>
              <th class="num">{{ t.stats.colMembers }}</th>
              <th class="num">{{ t.stats.colAssigned }}</th>
              <th class="num">{{ t.stats.colLast }}</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="(r, n) in data!.codes" :key="r.id">
              <td class="strong">{{ r.name || t.code.title(n + 1) }}</td>
              <td><RoleChip :role="roleOf(d, r.role_id)" /></td>
              <td class="num">{{ r.members }}</td>
              <td class="num">{{ r.assigned_30d }}</td>
              <td class="num faint">{{ relative(r.last_assigned) }}</td>
            </tr>
          </tbody>
        </table>
      </div>
    </template>
  </div>
</template>

<style scoped>
.stats {
  display: grid;
  gap: 16px;
}
.tiles {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(150px, 1fr));
  gap: 10px;
}
.tile {
  display: grid;
  gap: 2px;
  padding: 12px 14px;
  border-radius: var(--radius-sm);
  border: 1px solid var(--border);
  background: var(--surface-2);
}
.tile-label {
  font-size: 0.8rem;
  font-weight: 650;
  color: var(--muted);
}
.tile-value {
  font-size: 1.6rem;
  line-height: 1.2;
  font-variant-numeric: tabular-nums;
}
.tile-sub {
  font-size: 0.8rem;
  color: var(--faint);
}
.charts {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(260px, 1fr));
  gap: 12px;
}
.chart-box {
  margin: 0;
  padding: 12px 14px 10px;
  border-radius: var(--radius-sm);
  border: 1px solid var(--border);
  display: grid;
  gap: 10px;
}
figcaption {
  display: flex;
  justify-content: space-between;
  gap: 8px;
  font-size: 0.85rem;
  font-weight: 650;
}
.chart {
  display: grid;
  grid-template-columns: repeat(30, 1fr);
  align-items: end;
  gap: 2px;
  height: 90px;
  border-bottom: 1px solid var(--border);
}
.col {
  position: relative;
  height: 100%;
  display: flex;
  align-items: flex-end;
}
.col:hover {
  background: color-mix(in srgb, var(--surface-2) 70%, transparent);
  border-radius: 4px 4px 0 0;
}
.bar {
  width: 100%;
  min-height: 2px;
  border-radius: 4px 4px 0 0;
}
.bar.assigned {
  background: var(--accent);
}
.bar.fails {
  background: var(--danger);
}
.bar.zero {
  height: 2px;
  background: var(--border);
}
.tip {
  position: absolute;
  bottom: calc(100% + 6px);
  left: 50%;
  transform: translateX(-50%);
  z-index: 5;
  padding: 4px 8px;
  border-radius: 6px;
  background: var(--surface-3);
  border: 1px solid var(--border);
  font-size: 0.78rem;
  white-space: nowrap;
  pointer-events: none;
}
.tip.left {
  left: auto;
  right: 0;
  transform: none;
}
.tip.right {
  left: 0;
  transform: none;
}
.axis {
  display: flex;
  justify-content: space-between;
  font-size: 0.75rem;
  color: var(--faint);
}
.table-wrap {
  overflow-x: auto;
}
table {
  width: 100%;
  border-collapse: collapse;
  font-size: 0.9rem;
}
th {
  text-align: left;
  font-size: 0.75rem;
  font-weight: 700;
  letter-spacing: 0.04em;
  text-transform: uppercase;
  color: var(--faint);
  padding: 6px 8px;
  border-bottom: 1px solid var(--border);
}
td {
  padding: 8px;
  border-bottom: 1px solid var(--border);
}
tr:last-child td {
  border-bottom: 0;
}
.num {
  text-align: right;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}
.strong {
  font-weight: 650;
}
.small {
  font-size: 0.82rem;
}
</style>
