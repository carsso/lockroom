<script setup lang="ts">
import { ref } from "vue";
import { api } from "../api";
import { downloadJson } from "../download";
import { t } from "../i18n";
import { toast, toastError } from "../toast";
import ConfirmButton from "./ConfirmButton.vue";

// Vue casts a missing boolean prop to false, so the default must be explicit.
/** Export and erasure of everything Lockroom keeps for a server. */
const props = withDefaults(defineProps<{ guildId: string; botPresent: boolean; canErase?: boolean }>(), { canErase: true });
const emit = defineEmits<{ erased: [] }>();
const busy = ref("");

async function download() {
  busy.value = "export";
  try {
    downloadJson(`lockroom-server-${props.guildId}.json`, await api(`/guilds/${props.guildId}/export`));
  } catch (err) {
    toastError(err);
  } finally {
    busy.value = "";
  }
}

async function erase() {
  busy.value = "erase";
  try {
    await api(`/guilds/${props.guildId}/data`, { method: "DELETE" });
    toast(t.value.guildData.erased);
    emit("erased");
  } catch (err) {
    toastError(err);
  } finally {
    busy.value = "";
  }
}
</script>

<template>
  <div class="guild-data">
    <div class="row-action">
      <div>
        <strong>{{ t.guildData.downloadTitle }}</strong>
        <p class="help">{{ t.guildData.downloadHelp }}</p>
      </div>
      <button type="button" class="btn btn-sm" :disabled="!!busy" @click="download">{{ busy === "export" ? "…" : t.guildData.download }}</button>
    </div>
    <div class="row-action">
      <div>
        <strong>{{ t.guildData.eraseTitle }}</strong>
        <p class="help">{{ botPresent ? t.guildData.eraseHelp : t.guildData.eraseHelpLeft }}</p>
        <p v-if="!canErase" class="help">{{ t.guildData.adminOnly }}</p>
      </div>
      <ConfirmButton v-if="canErase" :label="t.guildData.erase" :busy="busy === 'erase'" danger @confirm="erase" />
    </div>
  </div>
</template>

<style scoped>
.guild-data {
  display: grid;
  gap: 14px;
}
.row-action {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
}
.row-action .help {
  margin: 2px 0 0;
}
@media (max-width: 560px) {
  .row-action {
    flex-direction: column;
    align-items: flex-start;
  }
}
</style>
