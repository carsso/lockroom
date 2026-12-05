<script setup lang="ts">
import { ref } from "vue";
import { t } from "../i18n";
import { toastError } from "../toast";

/** Picks a PNG, JPEG, GIF or WebP file and hands it over as a data: URL. "" means no image. */
const model = defineModel<string>({ required: true });
defineProps<{ labelledby: string; round?: boolean; placeholder?: string | null }>();

const TYPES = ["image/png", "image/jpeg", "image/gif", "image/webp"];
const MAX_BYTES = 4 * 1024 * 1024;
const input = ref<HTMLInputElement | null>(null);

function pick(e: Event) {
  const el = e.target as HTMLInputElement;
  const file = el.files?.[0];
  el.value = "";
  if (!file) return;
  if (!TYPES.includes(file.type)) return toastError(new Error(t.value.guild.botAvatarType));
  if (file.size > MAX_BYTES) return toastError(new Error(t.value.guild.botAvatarTooBig));
  const reader = new FileReader();
  reader.onload = () => (model.value = String(reader.result));
  reader.onerror = () => toastError(reader.error);
  reader.readAsDataURL(file);
}
</script>

<template>
  <div class="image-pick" role="group" :aria-labelledby="labelledby">
    <img v-if="model || placeholder" :src="model || placeholder!" alt="" class="image-thumb" :class="{ round, placeholder: !model }" />
    <input ref="input" type="file" hidden :accept="TYPES.join(',')" @change="pick" />
    <button type="button" class="btn btn-sm" @click="input?.click()">{{ model ? t.panel.imageReplace : t.panel.imageChoose }}</button>
    <button v-if="model" type="button" class="btn btn-sm btn-ghost" @click="model = ''">{{ t.panel.imageRemove }}</button>
  </div>
</template>

<style scoped>
.image-pick {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
}
.image-thumb {
  height: 56px;
  max-width: 160px;
  border-radius: var(--radius-sm);
  object-fit: cover;
  flex: none;
}
.image-thumb.round {
  width: 56px;
  border-radius: 50%;
}
.image-thumb.placeholder {
  opacity: 0.45;
}
</style>
