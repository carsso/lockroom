<script setup lang="ts">
// The server tags the page on a DEV instance.
const dev = document.documentElement.dataset.env === "dev";
</script>

<template>
  <span class="brand" :class="{ dev }">
    <svg viewBox="0 0 64 64" width="30" height="30" aria-hidden="true">
      <rect width="64" height="64" rx="16" fill="var(--surface-2)" />
      <path d="M22 28v-6a10 10 0 0 1 20 0v6" fill="none" stroke="var(--lock)" stroke-width="5" stroke-linecap="round" />
      <rect x="14" y="28" width="36" height="26" rx="7" fill="var(--lock)" />
      <text v-if="dev" x="32" y="45.5" text-anchor="middle" font-weight="800" font-size="12" fill="var(--surface-2)">DEV</text>
      <template v-else>
        <circle cx="32" cy="39" r="4" fill="var(--surface-2)" />
        <rect x="30" y="40" width="4" height="8" rx="2" fill="var(--surface-2)" />
      </template>
    </svg>
    <span>Lockroom<template v-if="dev"> DEV</template></span>
  </span>
</template>

<style scoped>
.brand {
  --lock: var(--accent);
  display: inline-flex;
  align-items: center;
  gap: 10px;
  font-weight: 800;
  font-size: 1.08rem;
  letter-spacing: -0.02em;
}
.brand.dev {
  --lock: #4ea8ff;
}
</style>
