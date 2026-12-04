<script setup lang="ts">
import { ref } from "vue";
import type { GuildDetail } from "../api";
import { t } from "../i18n";
import StatsBlock from "./StatsBlock.vue";

defineProps<{ path: string; d: GuildDetail; kind: "guild" | "panel" | "button" }>();

// Collapsed by default; stats load on first open and stay mounted after.
const opened = ref(false);
const block = ref<InstanceType<typeof StatsBlock> | null>(null);
defineExpose({ reload: () => block.value?.reload() });
const onToggle = (e: Event) => (e.target as HTMLDetailsElement).open && (opened.value = true);
</script>

<template>
  <details class="card stats-card" @toggle="onToggle">
    <summary>
      <h2>{{ t.stats.title }}</h2>
      <svg class="caret" viewBox="0 0 12 12" width="14" height="14" aria-hidden="true"><path d="M2.5 4.5 6 8l3.5-3.5" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" /></svg>
    </summary>
    <StatsBlock v-if="opened" ref="block" class="body" :path="path" :d="d" :kind="kind" />
  </details>
</template>

<style scoped>
.stats-card {
  padding: 0;
}
summary {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 18px 22px;
  cursor: pointer;
  list-style: none;
  border-radius: var(--radius);
}
summary::-webkit-details-marker {
  display: none;
}
summary:hover h2 {
  color: var(--accent);
}
summary:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: 2px;
}
h2 {
  margin: 0;
  font-size: 1.1rem;
}
.caret {
  flex: none;
  color: var(--muted);
  transition: transform 0.15s;
}
details[open] .caret {
  transform: rotate(180deg);
}
.body {
  padding: 0 22px 22px;
}
</style>
