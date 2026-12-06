<script setup lang="ts">
import { computed } from "vue";
import { emojiDisplay } from "../emoji";

/** A button's emoji as Discord draws it, or 🔘 when it has none. */
const props = defineProps<{ value: string | null | undefined }>();
const shown = computed(() => emojiDisplay(props.value));
</script>

<template>
  <img v-if="shown?.url" :src="shown.url" alt="" class="button-emoji-img" />
  <template v-else>{{ shown?.char ?? "🔘" }}</template>
</template>

<style scoped>
.button-emoji-img {
  width: 1.3em;
  height: 1.3em;
  object-fit: contain;
  vertical-align: middle;
}
</style>
