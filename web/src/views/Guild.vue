<script setup lang="ts">
import { computed, onMounted, ref } from "vue";
import { api, guildIcon, initials, relative, type Button, type GuildDetail } from "../api";
import DiscordMessage from "../components/DiscordMessage.vue";
import GuildData from "../components/GuildData.vue";
import ListRefresh from "../components/ListRefresh.vue";
import RoleChip from "../components/RoleChip.vue";
import SearchSelect from "../components/SearchSelect.vue";
import StatsCard from "../components/StatsCard.vue";
import { channelChoices, channelName, mentionNames, roleOf } from "../guild";
import { t, type Lang } from "../i18n";
import { reloadOnReturn } from "../invite";
import { useRouter } from "vue-router";
import { toast, toastError } from "../toast";

const props = defineProps<{ gid: string }>();
const router = useRouter();
const d = ref<GuildDetail | null>(null);
const logChannel = ref<string>("");
const language = ref<Lang | "">("");
const botName = ref("");
// undefined: unchanged; null: back to the default avatar; string: new image as a data URL.
const botAvatar = ref<string | null | undefined>(undefined);
const avatarInput = ref<HTMLInputElement | null>(null);
const savingSettings = ref(false);
const MAX_AVATAR_BYTES = 4 * 1024 * 1024;
const AVATAR_TYPES = ["image/png", "image/jpeg", "image/gif", "image/webp"];

async function load(refresh = false) {
  try {
    d.value = await api<GuildDetail>(`/guilds/${props.gid}${refresh ? "?refresh=1" : ""}`);
    logChannel.value = d.value.settings.log_channel_id ?? "";
    language.value = d.value.settings.language ?? "";
    botName.value = d.value.bot.nick ?? "";
    botAvatar.value = undefined;
  } catch (err) {
    toastError(err);
  }
}
onMounted(() => load());
const invited = reloadOnReturn(() => load(true));

const panels = computed(() =>
  (d.value?.panels ?? []).map((p) => ({
    ...p,
    buttons: (d.value?.buttons ?? []).filter((b) => b.panel_id === p.id).sort((a, b) => a.position - b.position),
  })),
);
const lastUnlockOf = (b: Button) =>
  b.codes.reduce<string | null>((m, c) => (c.last_unlock && (!m || c.last_unlock > m) ? c.last_unlock : m), null);
const rolesOf = (b: Button) => [...new Set(b.codes.map((c) => c.role_id))];
const totals = computed(() => {
  const buttons = d.value?.buttons ?? [];
  return {
    panels: d.value?.panels.length ?? 0,
    buttons: buttons.length,
    fails: buttons.reduce((s, b) => s + b.fails_24h, 0),
  };
});
const postable = computed(() => channelChoices(d.value?.channels ?? [], (c) => c.canPost));
const names = computed(() => mentionNames(d.value));

const settingsChanged = computed(
  () =>
    !!d.value &&
    (logChannel.value !== (d.value.settings.log_channel_id ?? "") ||
      language.value !== (d.value.settings.language ?? "") ||
      botName.value.trim() !== (d.value.bot.nick ?? "") ||
      botAvatar.value !== undefined),
);

const avatarPreview = computed(() => (typeof botAvatar.value === "string" ? botAvatar.value : botAvatar.value === null ? null : d.value?.bot.avatarUrl));
const hasCustomAvatar = computed(() => (botAvatar.value === undefined ? !!d.value?.bot.customAvatar : botAvatar.value !== null));

function pickAvatar(e: Event) {
  const input = e.target as HTMLInputElement;
  const file = input.files?.[0];
  input.value = "";
  if (!file) return;
  if (!AVATAR_TYPES.includes(file.type)) return toastError(new Error(t.value.guild.botAvatarType));
  if (file.size > MAX_AVATAR_BYTES) return toastError(new Error(t.value.guild.botAvatarTooBig));
  const reader = new FileReader();
  reader.onload = () => (botAvatar.value = String(reader.result));
  reader.onerror = () => toastError(reader.error);
  reader.readAsDataURL(file);
}

async function saveSettings() {
  savingSettings.value = true;
  try {
    await api(`/guilds/${props.gid}/settings`, {
      method: "PATCH",
      body: {
        logChannelId: logChannel.value || null,
        language: language.value || null,
        ...(botName.value.trim() !== (d.value!.bot.nick ?? "") ? { botName: botName.value.trim() || null } : {}),
        ...(botAvatar.value !== undefined ? { botAvatar: botAvatar.value } : {}),
      },
    });
    toast(t.value.guild.settingsSaved);
    await load();
  } catch (err) {
    toastError(err);
  } finally {
    savingSettings.value = false;
  }
}

async function republish(panelId: string) {
  try {
    await api(`/panels/${panelId}/republish`, { method: "POST", body: {} });
    toast(t.value.guild.republished);
    await load();
  } catch (err) {
    toastError(err);
  }
}

const buttonLink = (b: Button) => `/guilds/${props.gid}/panels/${b.panel_id}?button=${b.id}`;
</script>

<template>
  <div class="container page">
    <RouterLink to="/" class="back muted">{{ t.guild.back }}</RouterLink>

    <div v-if="!d" class="stack">
      <div class="skeleton" style="height: 80px" />
      <div class="skeleton" style="height: 260px" />
    </div>

    <template v-else>
      <header class="head">
        <img v-if="guildIcon(d.guild)" :src="guildIcon(d.guild, 128)!" alt="" class="icon" />
        <span v-else class="icon fallback">{{ initials(d.guild.name) }}</span>
        <div class="title">
          <h1>{{ d.guild.name }}</h1>
          <p class="muted">
            {{ t.guild.summary(totals.panels, totals.buttons) }}<template v-if="totals.fails">{{ t.guild.fails(totals.fails) }}</template>
          </p>
        </div>
        <RouterLink :to="`/guilds/${gid}/panels/new`" class="btn btn-primary">{{ t.guild.newPanel }}</RouterLink>
      </header>

      <div v-if="!d.bot.manageRoles" class="notice notice-danger">
        <span>⚠️</span>
        <span>{{ t.guild.noManageRoles }}</span>
      </div>

      <section v-if="!d.panels.length" class="empty card">
        <div class="empty-art" aria-hidden="true">🔐</div>
        <h2>{{ t.guild.emptyTitle }}</h2>
        <p class="muted">{{ t.guild.emptyText }}</p>
        <RouterLink :to="`/guilds/${gid}/panels/new`" class="btn btn-primary">{{ t.guild.emptyCta }}</RouterLink>
        <p class="faint small">
          {{ t.guild.emptyDiscord }} <span class="mono">{{ t.commands.protect }}</span> {{ t.guild.or }} <span class="mono">{{ t.commands.panel }}</span>
        </p>
      </section>

      <StatsCard v-if="d.buttons.length" :path="`/guilds/${gid}/stats`" :d="d" kind="guild" />

      <section v-for="p in panels" :key="p.id" class="panel card">
        <div class="panel-preview">
          <DiscordMessage :title="p.title" :description="p.description" :color="p.color" :image-url="p.image_url" :buttons="p.buttons" :names="names" :lang="d.guild.lang" :author="p.bot_name || d.bot.nick || d.bot.username" :avatar-url="d.bot.avatarUrl" />
        </div>
        <div class="panel-body">
          <div class="panel-head">
            <div>
              <h2>{{ p.title }}</h2>
              <p class="muted small">
                {{ t.guild.postedIn }} <strong>{{ channelName(d, p.channel_id) }}</strong>
                <span v-if="!p.message_id" class="pill pill-accent" :title="t.panel.draft">{{ t.guild.draft }}</span>
              </p>
            </div>
            <div class="row">
              <button v-if="p.message_id || p.buttons.length" class="btn btn-sm" @click="republish(p.id)" :title="t.guild.republishTitle">{{ t.guild.republish }}</button>
              <RouterLink :to="`/guilds/${gid}/panels/${p.id}`" class="btn btn-sm">{{ t.common.edit }}</RouterLink>
            </div>
          </div>

          <ul class="buttons">
            <li v-for="b in p.buttons" :key="b.id">
              <RouterLink :to="buttonLink(b)" class="button-row">
                <span class="button-emoji">{{ b.emoji && !b.emoji.startsWith("<") ? b.emoji : "🔘" }}</span>
                <span class="button-main">
                  <strong>{{ b.label }} <span v-if="!b.enabled" class="pill">{{ t.guild.disabled }}</span><span v-if="b.imported_from" class="pill">{{ t.guild.imported }}</span><span v-if="b.codes.some((c) => !c.code_readable)" class="pill pill-danger" :title="t.guild.reenterCodeTitle">{{ t.guild.reenterCode }}</span></strong>
                  <span class="button-meta">
                    <span class="muted">{{ t.guild.codes(b.codes.length) }}</span>
                    <RoleChip v-for="r in rolesOf(b)" :key="r" :role="roleOf(d, r)" />
                  </span>
                </span>
                <span class="button-stats">
                  <span class="faint" :title="t.guild.lastGranted(relative(lastUnlockOf(b)))">{{ relative(lastUnlockOf(b)) }}</span>
                </span>
                <span v-if="b.fails_24h" class="pill pill-danger" :title="t.guild.failsTitle">{{ b.fails_24h }} ✕</span>
              </RouterLink>
            </li>
          </ul>
          <RouterLink v-if="p.buttons.length < 20" :to="`/guilds/${gid}/panels/${p.id}?add=1`" class="add-button">{{ t.guild.addButton }}</RouterLink>
        </div>
      </section>


      <section v-if="d.bot.missing.length" class="card missing">
        <div>
          <h2>{{ t.guild.missingTitle }}</h2>
          <p class="muted">{{ t.guild.missingText(d.bot.missing.join(", ")) }}</p>
        </div>
        <a :href="d.bot.inviteUrl" target="_blank" rel="noopener" class="btn btn-primary" @click="invited()">{{ t.guild.missingFix }}</a>
      </section>

      <section class="card settings">
        <h2>{{ t.guild.settingsTitle }}</h2>
        <div class="settings-grid">
          <div class="field">
            <label for="log-channel">{{ t.guild.logLabel }}</label>
            <div class="with-refresh">
              <SearchSelect id="log-channel" v-model="logChannel" :groups="postable" :none="t.guild.off" />
              <ListRefresh :d="d" />
            </div>
            <p class="help">{{ t.guild.logHelp }}</p>
          </div>
          <div class="field">
            <label for="guild-lang">{{ t.guild.langLabel }}</label>
            <select id="guild-lang" v-model="language" class="input">
              <option value="">{{ t.guild.langAuto }}</option>
              <option value="en">English</option>
              <option value="fr">Français</option>
            </select>
            <p class="help">{{ t.guild.langHelp }}</p>
          </div>
          <div class="field">
            <label for="guild-bot-name">{{ t.guild.botNameLabel }}</label>
            <input id="guild-bot-name" v-model="botName" class="input" maxlength="32" :placeholder="d.bot.username" />
            <p class="help">{{ t.guild.botNameHelp }}</p>
          </div>
          <div class="field">
            <span class="label" id="guild-bot-avatar">{{ t.guild.botAvatarLabel }}</span>
            <div class="avatar-row" role="group" aria-labelledby="guild-bot-avatar">
              <img v-if="avatarPreview" :src="avatarPreview" alt="" width="56" height="56" class="avatar" />
              <span v-else class="avatar avatar-default" aria-hidden="true">🤖</span>
              <input ref="avatarInput" type="file" hidden :accept="AVATAR_TYPES.join(',')" @change="pickAvatar" />
              <button type="button" class="btn btn-sm" @click="avatarInput?.click()">{{ t.guild.botAvatarChoose }}</button>
              <button v-if="hasCustomAvatar" type="button" class="btn btn-sm btn-ghost" @click="botAvatar = null">{{ t.guild.botAvatarReset }}</button>
            </div>
            <p class="help">{{ t.guild.botAvatarHelp }}</p>
          </div>
        </div>
        <div class="settings-actions">
          <button class="btn" :disabled="savingSettings || !settingsChanged" @click="saveSettings">{{ t.common.save }}</button>
        </div>
      </section>

      <section class="card settings">
        <h2>{{ t.guildData.title }}</h2>
        <GuildData :guild-id="gid" bot-present @erased="router.push('/')" />
      </section>

      <section class="card tip">
        <h2>{{ t.guild.tipTitle }}</h2>
        <p class="muted small">{{ t.guild.tipBefore }}<strong>{{ t.guild.tipMenu(t.commands.manage) }}</strong>{{ t.guild.tipAfter }}</p>
        <p class="muted small">
          <span class="mono">{{ t.commands.panel }}</span>{{ t.guild.tipPanel }}<span class="mono">{{ t.commands.protect }}</span>{{ t.guild.tipProtect }}
        </p>
      </section>
    </template>
  </div>
</template>

<style scoped>
.tip {
  padding: 20px 22px;
  display: grid;
  gap: 8px;
}
.page {
  padding-top: 28px;
  display: grid;
  gap: 22px;
}
.back {
  text-decoration: none;
  font-weight: 600;
  font-size: 0.9rem;
  justify-self: start;
}
.head {
  display: flex;
  align-items: center;
  gap: 18px;
  flex-wrap: wrap;
}
.title {
  flex: 1;
  min-width: 220px;
  display: grid;
  gap: 4px;
}
.icon {
  width: 68px;
  height: 68px;
  border-radius: 20px;
  object-fit: cover;
}
.fallback {
  display: grid;
  place-items: center;
  background: var(--surface-3);
  font-weight: 750;
  font-size: 1.2rem;
  color: var(--muted);
}
.small {
  font-size: 0.86rem;
}
.empty {
  display: grid;
  justify-items: center;
  text-align: center;
  gap: 12px;
  padding: 48px 24px;
}
.empty p {
  max-width: 46ch;
}
.empty-art {
  font-size: 3rem;
  width: 92px;
  height: 92px;
  display: grid;
  place-items: center;
  border-radius: 28px;
  background: var(--accent-soft);
  transform: rotate(-8deg);
}
.panel {
  display: grid;
  grid-template-columns: minmax(0, 0.9fr) minmax(0, 1.1fr);
  overflow: hidden;
}
.panel-preview {
  padding: 18px;
  background: var(--dc-bg);
  display: flex;
  align-items: flex-start;
}
.panel-preview :deep(.dc) {
  padding: 0;
  width: 100%;
}
.panel-body {
  padding: 20px 22px;
  display: grid;
  gap: 14px;
  align-content: start;
}
.panel-head {
  display: flex;
  justify-content: space-between;
  gap: 12px;
  flex-wrap: wrap;
}
.panel-head p {
  margin-top: 4px;
  display: flex;
  gap: 8px;
  align-items: center;
}
.buttons {
  list-style: none;
  padding: 0;
  margin: 0;
  display: grid;
  gap: 8px;
}
.button-row {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 11px 13px;
  border-radius: var(--radius-sm);
  background: var(--surface-2);
  border: 1px solid transparent;
  text-decoration: none;
  transition: border-color 0.15s, background-color 0.15s;
}
.button-row:hover {
  border-color: color-mix(in srgb, var(--accent) 40%, transparent);
  background: var(--surface-3);
}
.button-emoji {
  font-size: 1.3rem;
  width: 36px;
  height: 36px;
  display: grid;
  place-items: center;
  border-radius: 10px;
  background: var(--surface);
  flex: none;
}
.button-main {
  flex: 1;
  min-width: 0;
  display: grid;
  gap: 4px;
}
.button-main strong {
  display: flex;
  gap: 6px;
  align-items: center;
}
.button-meta {
  display: flex;
  gap: 8px;
  align-items: center;
  font-size: 0.85rem;
  min-width: 0;
  flex-wrap: wrap;
}
.button-stats {
  display: grid;
  justify-items: end;
  font-size: 0.85rem;
  white-space: nowrap;
}
.add-button {
  justify-self: start;
  font-weight: 600;
  font-size: 0.9rem;
  color: var(--accent);
  text-decoration: none;
}
.missing {
  padding: 18px 22px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  flex-wrap: wrap;
  border-color: color-mix(in srgb, var(--danger) 45%, var(--border));
}
.missing h2 {
  margin: 0 0 4px;
  font-size: 1.05rem;
}
.missing p {
  margin: 0;
}
.settings {
  padding: 20px 22px;
  display: grid;
  gap: 14px;
}
.settings-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 18px;
}
.avatar-row {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
}
.avatar {
  width: 56px;
  height: 56px;
  border-radius: 50%;
  object-fit: cover;
  flex: none;
}
.avatar-default {
  display: grid;
  place-items: center;
  background: var(--surface-3);
  font-size: 1.6rem;
}
.settings-actions {
  display: flex;
  justify-content: flex-end;
}
@media (max-width: 900px) {
  .panel,
  .settings-grid {
    grid-template-columns: 1fr;
  }
}
@media (max-width: 560px) {
  .button-stats {
    display: none;
  }
}
</style>
