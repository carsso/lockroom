<script setup lang="ts">
import { ref } from "vue";
import { api, type GuildDetail } from "../api";
import { t } from "../i18n";
import { toast, toastError } from "../toast";

/** Reloads the server's channels and roles in place, so a half-filled form keeps its values. */
const props = defineProps<{ d: GuildDetail }>();
const busy = ref(false);

async function refresh() {
  if (busy.value) return;
  busy.value = true;
  try {
    const fresh = await api<GuildDetail>(`/guilds/${props.d.guild.id}?refresh=1`);
    Object.assign(props.d, { channels: fresh.channels, roles: fresh.roles, bot: fresh.bot });
    toast(t.value.common.listsRefreshed);
  } catch (err) {
    toastError(err);
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <button type="button" class="btn btn-icon refresh" :class="{ spinning: busy }" :disabled="busy" :title="t.common.refreshLists" :aria-label="t.common.refreshLists" @click="refresh">
    <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true">
      <path fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" d="M20 11a8 8 0 1 0-2.3 5.7M20 4v7h-7" />
    </svg>
  </button>
</template>

<style scoped>
.refresh {
  flex: none;
  min-height: 40px;
  width: 40px;
}
.spinning svg {
  animation: spin 0.8s linear infinite;
}
@keyframes spin {
  to {
    transform: rotate(360deg);
  }
}
@media (prefers-reduced-motion: reduce) {
  .spinning svg {
    animation: none;
  }
}
</style>
