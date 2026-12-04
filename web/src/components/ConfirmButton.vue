<script setup lang="ts">
import { onBeforeUnmount, ref } from "vue";
import { t } from "../i18n";

const props = defineProps<{ label: string; confirm?: string; busy?: boolean; danger?: boolean }>();
const emit = defineEmits<{ confirm: [] }>();
const armed = ref(false);
let timer: ReturnType<typeof setTimeout> | undefined;

function click() {
  if (props.busy) return;
  if (!armed.value) {
    armed.value = true;
    timer = setTimeout(() => (armed.value = false), 3500);
    return;
  }
  clearTimeout(timer);
  armed.value = false;
  emit("confirm");
}
onBeforeUnmount(() => clearTimeout(timer));
</script>

<template>
  <button type="button" class="btn btn-sm" :class="danger ? 'btn-danger' : ''" :disabled="busy" @click="click">
    {{ busy ? "…" : armed ? (confirm ?? t.common.confirm) : label }}
  </button>
</template>
