<script setup lang="ts">
import { computed } from "vue";
import type { Role } from "../api";
import { t } from "../i18n";

const props = defineProps<{ role?: Role; fallback?: string }>();
const color = computed(() => (props.role?.color ? `#${props.role.color.toString(16).padStart(6, "0")}` : "var(--muted)"));
</script>

<template>
  <span class="chip" :style="{ '--c': color }"><i />{{ role ? role.name : (fallback ?? t.common.deletedRole) }}</span>
</template>

<style scoped>
.chip {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 2px 9px 2px 7px;
  border-radius: 999px;
  border: 1px solid color-mix(in srgb, var(--c) 40%, var(--border));
  font-size: 0.8rem;
  font-weight: 600;
  white-space: nowrap;
  max-width: 100%;
  overflow: hidden;
  text-overflow: ellipsis;
}
i {
  width: 9px;
  height: 9px;
  border-radius: 50%;
  background: var(--c);
  flex: none;
}
</style>
