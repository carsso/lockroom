<script setup lang="ts">
import { computed, onMounted, ref } from "vue";
import { api, guildIcon, initials, relative } from "../api";
import { lang, t } from "../i18n";
import { toastError } from "../toast";

interface Overview {
  totals: { guilds: number; buttons: number; panels: number; unlocks: number; unlocks_24h: number; fails_24h: number };
  daily: { day: string; unlocks: number; fails: number }[];
  guilds: { id: string; name: string; icon: string | null; buttons: number; unlocks: number; last_activity: string | null }[];
}

const data = ref<Overview | null>(null);
onMounted(async () => {
  try {
    data.value = await api<Overview>("/admin/overview");
  } catch (err) {
    toastError(err);
  }
});

const peak = computed(() => Math.max(1, ...(data.value?.daily ?? []).map((d) => d.unlocks + d.fails)));
const dayLabel = (s: string) => new Date(`${s}T12:00:00`).toLocaleDateString(lang.value, { day: "numeric", month: "short" });
</script>

<template>
  <div class="container page">
    <header>
      <h1>{{ t.admin.title }}</h1>
      <p class="muted">{{ t.admin.intro }}</p>
    </header>

    <div v-if="!data" class="skeleton" style="height: 300px" />
    <template v-else>
      <div class="tiles">
        <div class="tile card"><span class="muted">{{ t.admin.servers }}</span><strong>{{ data.totals.guilds }}</strong></div>
        <div class="tile card"><span class="muted">{{ t.admin.buttons }}</span><strong>{{ data.totals.buttons }}</strong><span class="faint">{{ t.admin.panels(data.totals.panels) }}</span></div>
        <div class="tile card"><span class="muted">{{ t.admin.granted }}</span><strong>{{ data.totals.unlocks }}</strong><span class="ok">{{ t.admin.in24h(data.totals.unlocks_24h) }}</span></div>
        <div class="tile card"><span class="muted">{{ t.admin.fails24h }}</span><strong>{{ data.totals.fails_24h }}</strong></div>
      </div>

      <section class="card chart-card">
        <div class="row">
          <h2>{{ t.admin.last30 }}</h2>
          <div class="spacer" />
          <span class="legend"><i class="l-unlock" />{{ t.admin.legendGranted }}</span>
          <span class="legend"><i class="l-fail" />{{ t.admin.legendFails }}</span>
        </div>
        <div class="chart" role="img" :aria-label="t.admin.chartLabel">
          <div v-for="d in data.daily" :key="d.day" class="bar" :title="t.admin.barTitle(dayLabel(d.day), d.unlocks, d.fails)">
            <span class="fail" :style="{ height: `${(d.fails / peak) * 100}%` }" />
            <span class="unlock" :style="{ height: `${(d.unlocks / peak) * 100}%` }" />
          </div>
        </div>
        <div class="axis faint">
          <span>{{ dayLabel(data.daily[0]!.day) }}</span><span>{{ t.admin.today }}</span>
        </div>
      </section>

      <section class="card table-card">
        <table>
          <thead>
            <tr><th>{{ t.admin.server }}</th><th class="num">{{ t.admin.buttons }}</th><th class="num">{{ t.admin.granted }}</th><th>{{ t.admin.lastActivity }}</th></tr>
          </thead>
          <tbody>
            <tr v-for="g in data.guilds" :key="g.id">
              <td>
                <RouterLink :to="`/guilds/${g.id}`" class="guild">
                  <img v-if="guildIcon(g, 64)" :src="guildIcon(g, 64)!" alt="" />
                  <span v-else class="fallback">{{ initials(g.name) }}</span>
                  {{ g.name }}
                </RouterLink>
              </td>
              <td class="num">{{ g.buttons }}</td>
              <td class="num">{{ g.unlocks }}</td>
              <td class="muted">{{ relative(g.last_activity) }}</td>
            </tr>
          </tbody>
        </table>
      </section>
    </template>
  </div>
</template>

<style scoped>
.page {
  padding-top: 40px;
  display: grid;
  gap: 22px;
}
header {
  display: grid;
  gap: 6px;
}
.tiles {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(200px, 1fr));
  gap: 14px;
}
.tile {
  padding: 18px 20px;
  display: grid;
  gap: 2px;
}
.tile strong {
  font-size: 2rem;
  font-weight: 780;
  letter-spacing: -0.03em;
  font-variant-numeric: tabular-nums;
}
.ok {
  color: var(--success);
  font-weight: 600;
  font-size: 0.88rem;
}
.chart-card {
  padding: 20px 22px;
  display: grid;
  gap: 14px;
}
.legend {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 0.85rem;
  color: var(--muted);
}
.legend i {
  width: 10px;
  height: 10px;
  border-radius: 3px;
}
.l-unlock {
  background: var(--accent);
}
.l-fail {
  background: var(--danger);
  opacity: 0.6;
}
.chart {
  display: grid;
  grid-template-columns: repeat(30, 1fr);
  align-items: end;
  gap: 4px;
  height: 160px;
}
.bar {
  height: 100%;
  display: flex;
  flex-direction: column;
  justify-content: flex-end;
  gap: 2px;
  border-radius: 4px;
}
.bar:hover {
  background: var(--surface-2);
}
.bar span {
  display: block;
  border-radius: 3px;
  min-height: 0;
}
.unlock {
  background: var(--accent);
}
.fail {
  background: var(--danger);
  opacity: 0.6;
}
.axis {
  display: flex;
  justify-content: space-between;
  font-size: 0.8rem;
}
.table-card {
  overflow-x: auto;
}
table {
  width: 100%;
  border-collapse: collapse;
}
th,
td {
  padding: 12px 18px;
  text-align: left;
  border-bottom: 1px solid var(--border);
}
th {
  font-size: 0.78rem;
  text-transform: uppercase;
  letter-spacing: 0.06em;
  color: var(--faint);
}
tr:last-child td {
  border-bottom: 0;
}
.num {
  text-align: right;
  font-variant-numeric: tabular-nums;
}
.guild {
  display: flex;
  align-items: center;
  gap: 10px;
  font-weight: 600;
  text-decoration: none;
}
.guild img,
.fallback {
  width: 32px;
  height: 32px;
  border-radius: 10px;
}
.fallback {
  display: grid;
  place-items: center;
  background: var(--surface-3);
  font-size: 0.75rem;
  font-weight: 750;
  color: var(--muted);
}
</style>
