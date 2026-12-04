<template>
  <span class="brand">
    <svg viewBox="0 0 64 64" width="30" height="30" aria-hidden="true">
      <rect width="64" height="64" rx="16" fill="var(--surface-2)" />
      <path d="M22 28v-6a10 10 0 0 1 20 0v6" fill="none" stroke="var(--accent)" stroke-width="5" stroke-linecap="round" />
      <rect x="14" y="28" width="36" height="26" rx="7" fill="var(--accent)" />
      <circle cx="32" cy="39" r="4" fill="var(--surface-2)" />
      <rect x="30" y="40" width="4" height="8" rx="2" fill="var(--surface-2)" />
    </svg>
    <span>Lockroom</span>
  </span>
</template>

<style scoped>
.brand {
  display: inline-flex;
  align-items: center;
  gap: 10px;
  font-weight: 800;
  font-size: 1.08rem;
  letter-spacing: -0.02em;
}
</style>
