<script setup lang="ts">
import { LANGS, lang, setLang, t } from "../i18n";
</script>

<template>
  <div class="lang" role="group" :aria-label="t.nav.language">
    <button v-for="l in LANGS" :key="l" type="button" :class="{ on: lang === l }" :aria-pressed="lang === l" @click="setLang(l)">
      {{ l.toUpperCase() }}
    </button>
  </div>
</template>

<style scoped>
.lang {
  display: inline-flex;
  gap: 2px;
  padding: 3px;
  border-radius: 999px;
  border: 1px solid var(--border);
  background: var(--surface);
}
button {
  min-width: 36px;
  min-height: 28px;
  padding: 0 8px;
  border: 0;
  border-radius: 999px;
  background: transparent;
  color: var(--muted);
  font: inherit;
  font-size: 0.78rem;
  font-weight: 700;
  letter-spacing: 0.04em;
  cursor: pointer;
}
button.on {
  background: var(--surface-3);
  color: var(--text);
}
</style>
