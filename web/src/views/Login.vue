<script setup lang="ts">
import { computed } from "vue";
import { useRoute } from "vue-router";
import Brand from "../components/Brand.vue";
import DiscordMessage from "../components/DiscordMessage.vue";
import LangSwitch from "../components/LangSwitch.vue";
import { lang, t } from "../i18n";

const route = useRoute();
const loginUrl = computed(() => `/auth/login?next=${encodeURIComponent((route.query.next as string) || "/")}`);
const failed = computed(() => route.query.login === "failed");

const DEMO_STYLE = [
  { emoji: "🛠️", style: 1 },
  { emoji: "🤝", style: 1 },
  { emoji: "🧪", style: 3 },
];
const demo = computed(() => t.value.login.demo.map((d, i) => ({ ...d, ...DEMO_STYLE[i], enabled: true })));
</script>

<template>
  <div class="login container">
    <section class="pitch">
      <div class="brand-row"><Brand /><LangSwitch /></div>
      <span class="pill pill-accent">{{ t.login.kind }}</span>
      <h1>{{ t.login.headline }}</h1>
      <p class="lead muted">{{ t.login.lead }}</p>
      <p v-if="failed" class="notice notice-danger">{{ t.login.failed }}</p>
      <a :href="loginUrl" class="btn btn-discord login-btn">
        <svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M20.32 4.37a19.8 19.8 0 0 0-4.89-1.52.07.07 0 0 0-.08.04c-.21.38-.44.87-.61 1.25a18.27 18.27 0 0 0-5.49 0 12.6 12.6 0 0 0-.62-1.25.08.08 0 0 0-.08-.04 19.74 19.74 0 0 0-4.89 1.52.07.07 0 0 0-.03.03C.53 9.05-.32 13.58.1 18.06a.08.08 0 0 0 .03.06 19.9 19.9 0 0 0 5.99 3.03.08.08 0 0 0 .08-.03c.46-.63.87-1.3 1.23-1.99a.08.08 0 0 0-.04-.1 13.1 13.1 0 0 1-1.87-.9.08.08 0 0 1 0-.12l.37-.29a.07.07 0 0 1 .08-.01c3.93 1.79 8.18 1.79 12.06 0a.07.07 0 0 1 .08 0l.37.3a.08.08 0 0 1 0 .12c-.6.35-1.22.65-1.87.9a.08.08 0 0 0-.04.1c.36.7.78 1.36 1.22 1.99a.08.08 0 0 0 .09.03 19.84 19.84 0 0 0 6-3.03.08.08 0 0 0 .03-.06c.5-5.18-.84-9.67-3.55-13.66a.06.06 0 0 0-.03-.03ZM8.02 15.33c-1.18 0-2.16-1.08-2.16-2.42 0-1.33.96-2.42 2.16-2.42 1.21 0 2.18 1.1 2.16 2.42 0 1.34-.96 2.42-2.16 2.42Zm7.97 0c-1.18 0-2.15-1.08-2.15-2.42 0-1.33.95-2.42 2.15-2.42 1.21 0 2.18 1.1 2.16 2.42 0 1.34-.95 2.42-2.16 2.42Z"/></svg>
        {{ t.login.button }}
      </a>
      <p class="faint small">
        {{ t.login.privacy }} {{ t.login.accept }} <RouterLink to="/terms">{{ t.terms.link.toLowerCase() }}</RouterLink>.
      </p>
    </section>
    <section class="showcase" aria-hidden="true">
      <div class="glow" />
      <DiscordMessage :title="t.login.demoTitle" :description="t.login.demoText" :color="0x5865f2" :buttons="demo" :lang="lang" />
    </section>
  </div>
</template>

<style scoped>
.login {
  min-height: 100vh;
  display: grid;
  grid-template-columns: 1fr 1.05fr;
  align-items: center;
  gap: 56px;
  padding-block: 48px;
}
.brand-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  width: 100%;
}
.pitch {
  display: grid;
  gap: 22px;
  justify-items: start;
  max-width: 520px;
}
h1 {
  font-size: clamp(2rem, 4.4vw, 3.1rem);
  line-height: 1.05;
  letter-spacing: -0.03em;
}
.lead {
  font-size: 1.08rem;
  max-width: 46ch;
}
.login-btn {
  min-height: 48px;
  padding: 0 22px;
  font-size: 1rem;
  border-radius: 12px;
}
.small {
  font-size: 0.85rem;
}
.showcase {
  position: relative;
}
.glow {
  position: absolute;
  inset: -40px;
  background: radial-gradient(closest-side, var(--accent-soft), transparent);
  filter: blur(20px);
  z-index: -1;
}
.showcase :deep(.dc) {
  transform: rotate(-1.2deg);
  box-shadow: 0 30px 60px -30px rgba(0, 0, 0, 0.7);
}
@media (max-width: 860px) {
  .login {
    grid-template-columns: 1fr;
    gap: 36px;
  }
  .showcase :deep(.dc) {
    transform: none;
  }
}
</style>
