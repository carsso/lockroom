<script setup lang="ts">
import { ref } from "vue";
import { avatarUrl, logout, session } from "./api";
import { toasts } from "./toast";
import Brand from "./components/Brand.vue";
import LangSwitch from "./components/LangSwitch.vue";
import { t } from "./i18n";

const menu = ref(false);
</script>

<template>
  <header v-if="session.me" class="topbar">
    <div class="container topbar-inner">
      <RouterLink to="/" class="brand-link" :aria-label="t.nav.home"><Brand /></RouterLink>
      <nav class="row">
        <RouterLink v-if="session.me.owner" to="/admin" class="btn btn-ghost btn-sm">{{ t.nav.overview }}</RouterLink>
        <LangSwitch />
        <div class="user">
          <button class="user-btn" @click="menu = !menu" :aria-expanded="menu">
            <img :src="avatarUrl(session.me.user)" alt="" width="28" height="28" />
            <span>{{ session.me.user.username }}</span>
          </button>
          <div v-if="menu" class="user-menu card" @click="menu = false">
            <RouterLink to="/me" class="btn btn-ghost btn-sm">{{ t.nav.myData }}</RouterLink>
            <button class="btn btn-ghost btn-sm" @click="logout">{{ t.nav.logout }}</button>
          </div>
        </div>
      </nav>
    </div>
  </header>

  <main>
    <RouterView v-slot="{ Component, route }">
      <Transition name="page" mode="out-in">
        <component :is="Component" :key="route.path" />
      </Transition>
    </RouterView>
  </main>

  <footer class="site-footer">
    <div class="container">
      <RouterLink to="/legal" class="faint">{{ t.legal.link }}</RouterLink>
      <span class="faint" aria-hidden="true"> · </span>
      <RouterLink to="/terms" class="faint">{{ t.terms.link }}</RouterLink>
      <span class="faint" aria-hidden="true"> · </span>
      <a href="https://github.com/carsso/lockroom" target="_blank" rel="noopener" class="faint">{{ t.nav.source }}</a>
    </div>
  </footer>

  <div class="toasts" aria-live="polite">
    <TransitionGroup name="toast">
      <div v-for="item in toasts" :key="item.id" class="toast card" :class="item.kind">
        <span>{{ item.kind === "success" ? "✓" : "!" }}</span>{{ item.text }}
        <a v-if="item.link" :href="item.link.url" target="_blank" rel="noopener" class="toast-link">{{ item.link.label }}</a>
      </div>
    </TransitionGroup>
  </div>
</template>

<style scoped>
.toast-link {
  margin-left: 8px;
  font-weight: 650;
  white-space: nowrap;
}
.topbar {
  position: sticky;
  top: 0;
  z-index: 20;
  backdrop-filter: blur(14px);
  background: color-mix(in srgb, var(--bg) 78%, transparent);
  border-bottom: 1px solid var(--border);
}
.topbar-inner {
  display: flex;
  align-items: center;
  justify-content: space-between;
  height: 62px;
}
.brand-link {
  text-decoration: none;
}
.user {
  position: relative;
}
.user-btn {
  display: flex;
  align-items: center;
  gap: 9px;
  padding: 4px 12px 4px 4px;
  border-radius: 999px;
  border: 1px solid var(--border);
  background: var(--surface);
  color: var(--text);
  font: inherit;
  font-weight: 600;
  cursor: pointer;
}
.user-btn img {
  border-radius: 50%;
}
.user-menu {
  position: absolute;
  right: 0;
  top: calc(100% + 8px);
  padding: 6px;
  min-width: 170px;
}
.user-menu .btn {
  width: 100%;
  justify-content: flex-start;
}
main {
  padding-bottom: 80px;
}
.site-footer {
  border-top: 1px solid var(--border);
  padding-block: 18px;
  font-size: 0.85rem;
  text-align: center;
}
.site-footer a {
  text-decoration: none;
}
.site-footer a:hover {
  text-decoration: underline;
}
.toasts {
  position: fixed;
  right: 16px;
  bottom: 16px;
  display: grid;
  gap: 8px;
  z-index: 50;
}
.toast {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 11px 16px;
  font-weight: 550;
  max-width: min(420px, calc(100vw - 32px));
}
.toast span {
  display: grid;
  place-items: center;
  flex: none;
  width: 22px;
  height: 22px;
  border-radius: 50%;
  font-size: 0.8rem;
  font-weight: 800;
}
.toast.success span {
  background: var(--success-soft);
  color: var(--success);
}
.toast.error span {
  background: var(--danger-soft);
  color: var(--danger);
}
.toast-enter-from,
.toast-leave-to {
  opacity: 0;
  transform: translateY(8px);
}
.toast-enter-active,
.toast-leave-active {
  transition: all 0.2s ease;
}
.page-enter-from {
  opacity: 0;
  transform: translateY(6px);
}
.page-leave-to {
  opacity: 0;
}
.page-enter-active,
.page-leave-active {
  transition: opacity 0.16s ease, transform 0.2s ease;
}
</style>
