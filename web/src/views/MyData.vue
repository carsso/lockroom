<script setup lang="ts">
import { computed, onMounted, ref } from "vue";
import { useRouter } from "vue-router";
import ConfirmButton from "../components/ConfirmButton.vue";
import { api, avatarUrl, relative, session, type Event } from "../api";
import { downloadJson } from "../download";
import { lang, t } from "../i18n";
import { toast, toastError } from "../toast";

interface MyData {
  exported_at: string;
  user: { id: string; username: string; avatar: string | null };
  sessions: { expires_at: string; guilds_fetched_at: string; guilds: unknown[] }[];
  events: { kind: Event["kind"]; created_at: string; guild: string; button: string }[];
}

const router = useRouter();
const data = ref<MyData | null>(null);
const erasing = ref(false);

onMounted(async () => {
  try {
    data.value = await api<MyData>("/me/data");
  } catch (err) {
    toastError(err);
  }
});

const date = (d: string) => new Date(d).toLocaleString(lang.value, { dateStyle: "medium", timeStyle: "short" });
const servers = computed(() => data.value?.sessions[0]?.guilds.length ?? 0);

function download() {
  if (data.value) downloadJson(`lockroom-data-${data.value.user.id}.json`, data.value);
}

async function erase() {
  erasing.value = true;
  try {
    await api("/me/data", { method: "DELETE" });
    session.me = null;
    toast(t.value.myData.erased);
    await router.replace("/login");
  } catch (err) {
    toastError(err);
    erasing.value = false;
  }
}
</script>

<template>
  <div class="container page">
    <header class="head">
      <h1>{{ t.myData.title }}</h1>
      <p class="muted">{{ t.myData.intro }}</p>
    </header>

    <div v-if="!data" class="skeleton" style="height: 220px" />

    <template v-else>
      <section class="card">
        <div class="profile">
          <img :src="avatarUrl(data.user)" alt="" width="56" height="56" />
          <div>
            <strong>{{ data.user.username }}</strong>
            <p class="faint small">{{ t.myData.discordId }} <span class="mono">{{ data.user.id }}</span></p>
            <p class="muted small">{{ t.myData.session(servers, data.sessions[0] ? date(data.sessions[0].expires_at) : "") }}</p>
          </div>
        </div>
        <p class="help">{{ t.myData.sessionHelp }}</p>
      </section>

      <section class="card">
        <h2>{{ t.myData.failures }}</h2>
        <p class="help">{{ t.myData.failuresHelp }}</p>
        <p v-if="!data.events.length" class="muted small">{{ t.myData.none }}</p>
        <ol v-else class="list">
          <li v-for="(e, i) in data.events" :key="i">
            <span>{{ t.button.events[e.kind] }} <span class="faint">· {{ e.guild }} · {{ e.button }}</span></span>
            <time class="faint" :datetime="e.created_at" :title="date(e.created_at)">{{ relative(e.created_at) }}</time>
          </li>
        </ol>
      </section>

      <section class="card actions">
        <div class="row-action">
          <div>
            <strong>{{ t.myData.downloadTitle }}</strong>
            <p class="help">{{ t.myData.downloadHelp }}</p>
          </div>
          <button type="button" class="btn btn-sm" @click="download">{{ t.myData.download }}</button>
        </div>
        <div class="row-action">
          <div>
            <strong>{{ t.myData.eraseTitle }}</strong>
            <p class="help">{{ t.myData.eraseHelp }}</p>
          </div>
          <ConfirmButton :label="t.myData.erase" :busy="erasing" danger @confirm="erase" />
        </div>
      </section>

      <p class="faint small">
        {{ t.myData.footer }} <RouterLink to="/legal">{{ t.legal.link }}</RouterLink>
      </p>
    </template>
  </div>
</template>

<style scoped>
.page {
  padding-top: 40px;
  display: grid;
  gap: 18px;
  max-width: 820px;
}
.head {
  display: grid;
  gap: 6px;
}
.card {
  padding: 20px 22px;
  display: grid;
  gap: 8px;
}
h2 {
  font-size: 1.1rem;
}
.profile {
  display: grid;
  grid-template-columns: auto 1fr;
  align-items: center;
  gap: 16px;
}
.profile img {
  border-radius: 50%;
}
.profile p {
  margin: 2px 0 0;
}
.small {
  font-size: 0.85rem;
}
.list {
  list-style: none;
  margin: 4px 0 0;
  padding: 0;
  max-height: 340px;
  overflow: auto;
}
.list li {
  display: grid;
  grid-template-columns: 1fr auto;
  align-items: center;
  gap: 10px;
  padding: 7px 0;
  border-bottom: 1px solid var(--border);
  font-size: 0.9rem;
}
.actions {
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
