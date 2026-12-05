<script setup lang="ts">
import { computed, onMounted, ref } from "vue";
import { api, guildIcon, initials, session, type GuildSummary } from "../api";
import { t } from "../i18n";
import { reloadOnReturn } from "../invite";
import GuildData from "../components/GuildData.vue";
import { toastError } from "../toast";

const data = ref<{ mine: GuildSummary[]; others: GuildSummary[] } | null>(null);

async function load(refresh = false) {
  try {
    data.value = await api(refresh ? "/guilds?refresh=1" : "/guilds");
  } catch (err) {
    toastError(err);
  }
}
onMounted(() => load());
const invited = reloadOnReturn(() => load(true));
const left = computed(() => data.value?.mine.filter((g) => g.leftData) ?? []);
</script>

<template>
  <div class="container page">
    <header class="head">
      <h1>{{ t.home.hello(session.me?.user.username ?? "") }}</h1>
      <p class="muted">{{ t.home.intro }}</p>
    </header>

    <div v-if="!data" class="grid">
      <div v-for="i in 6" :key="i" class="skeleton" style="height: 92px" />
    </div>

    <template v-else>
      <p v-if="!data.mine.length" class="notice">{{ t.home.none }}</p>
      <div class="grid">
        <component
          :is="g.botPresent ? 'RouterLink' : 'a'"
          v-for="g in data.mine"
          :key="g.id"
          v-bind="g.botPresent ? { to: `/guilds/${g.id}` } : { href: `/auth/invite?guild_id=${g.id}`, target: '_blank', rel: 'noopener' }"
          @click="g.botPresent || invited()"
          class="guild card"
          :class="{ absent: !g.botPresent }"
        >
          <img v-if="guildIcon(g)" :src="guildIcon(g)!" alt="" class="icon" />
          <span v-else class="icon fallback">{{ initials(g.name) }}</span>
          <span class="meta">
            <strong>{{ g.name }}</strong>
            <span v-if="g.botPresent" class="muted">{{ t.home.buttonCount(g.buttons) }}</span>
            <span v-else class="invite">{{ t.home.add }}</span>
          </span>
        </component>
      </div>

      <template v-if="left.length">
        <h2 class="section-title">{{ t.guildData.leftTitle }}</h2>
        <p class="muted">{{ t.guildData.leftHelp }}</p>
        <section v-for="g in left" :key="g.id" class="card left">
          <div class="left-head">
            <img v-if="guildIcon(g)" :src="guildIcon(g)!" alt="" class="icon small-icon" />
            <span v-else class="icon small-icon fallback">{{ initials(g.name) }}</span>
            <strong>{{ g.name }}</strong>
          </div>
          <GuildData :guild-id="g.id" :bot-present="false" :can-erase="!!g.admin" @erased="load()" />
        </section>
      </template>

      <template v-if="data.others.length">
        <h2 class="section-title">{{ t.home.others }} <span class="pill pill-accent">{{ t.home.owner }}</span></h2>
        <div class="grid">
          <RouterLink v-for="g in data.others" :key="g.id" :to="`/guilds/${g.id}`" class="guild card">
            <img v-if="guildIcon(g)" :src="guildIcon(g)!" alt="" class="icon" />
            <span v-else class="icon fallback">{{ initials(g.name) }}</span>
            <span class="meta">
              <strong>{{ g.name }}</strong>
              <span class="muted">{{ t.home.buttonCount(g.buttons) }}</span>
            </span>
          </RouterLink>
        </div>
      </template>
    </template>
  </div>
</template>

<style scoped>
.page {
  padding-top: 40px;
  display: grid;
  gap: 26px;
}
.head {
  display: grid;
  gap: 6px;
}
.grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(260px, 1fr));
  gap: 14px;
}
.guild {
  display: flex;
  align-items: center;
  gap: 14px;
  padding: 16px;
  text-decoration: none;
  transition: transform 0.15s ease, border-color 0.15s ease;
}
.guild:hover {
  transform: translateY(-2px);
  border-color: color-mix(in srgb, var(--accent) 45%, var(--border));
}
.guild.absent {
  opacity: 0.72;
  border-style: dashed;
  box-shadow: none;
}
.left {
  padding: 18px 20px;
  display: grid;
  gap: 14px;
}
.left-head {
  display: flex;
  align-items: center;
  gap: 12px;
}
.small-icon {
  width: 36px;
  height: 36px;
  border-radius: 10px;
}
.guild.absent:hover {
  opacity: 1;
}
.icon {
  flex: none;
  width: 56px;
  height: 56px;
  border-radius: 16px;
  object-fit: cover;
}
.fallback {
  display: grid;
  place-items: center;
  background: var(--surface-3);
  font-weight: 750;
  color: var(--muted);
}
.meta {
  display: grid;
  gap: 2px;
  min-width: 0;
}
.meta strong {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.invite {
  color: var(--accent);
  font-weight: 600;
  font-size: 0.9rem;
}
.section-title {
  display: flex;
  align-items: center;
  gap: 10px;
  margin-top: 12px;
}
</style>
