<script setup lang="ts">
import { computed, onMounted, reactive, ref, watch } from "vue";
import { useRoute, useRouter } from "vue-router";
import { api, hex, type Button, type GuildDetail, type Panel } from "../api";
import ButtonForm, { type ButtonDraft } from "../components/ButtonForm.vue";
import ConfirmButton from "../components/ConfirmButton.vue";
import DiscordMessage, { type PreviewButton } from "../components/DiscordMessage.vue";
import DiscordModal from "../components/DiscordModal.vue";
import RoleChip from "../components/RoleChip.vue";
import SearchSelect from "../components/SearchSelect.vue";
import RichInput from "../components/RichInput.vue";
import ImagePick from "../components/ImagePick.vue";
import ListRefresh from "../components/ListRefresh.vue";
import StatsCard from "../components/StatsCard.vue";
import { channelChoices, channelName, mentionNames, roleOf } from "../guild";
import { t } from "../i18n";
import { emojify } from "../emoji";
import ButtonEmoji from "../components/ButtonEmoji.vue";
import { reloadOnReturn } from "../invite";
import { toast, toastError } from "../toast";

const MAX_BUTTONS = 20;
const COLORS = [0xf5a524, 0xed4245, 0xeb459e, 0x9b59b6, 0x5865f2, 0x3498db, 0x1abc9c, 0x57f287, 0x95a5a6];

const props = defineProps<{ gid: string; panelId?: string }>();
const route = useRoute();
const router = useRouter();

const d = ref<GuildDetail | null>(null);
const panel = ref<Panel | null>(null);
const buttons = ref<Button[]>([]);
const saving = ref(false);
const deleting = ref(false);
// imageUrl and botAvatarUrl hold the saved URL, a picked file as a data: URL, or "" for none.
const form = reactive({ channelId: "", title: "", description: "", color: 0xf5a524, imageUrl: "", botName: "", botAvatarUrl: "" });
const savedForm = ref("");

/** The button being edited: a button id, "new", or nothing. */
const editing = ref<string | null>(null);
const draft = ref<ButtonDraft | null>(null);
// Only one button form is open at a time.
const activeForm = ref<{ dirty: boolean } | null>(null);
const setForm = (el: unknown) => (activeForm.value = el as { dirty: boolean } | null);

const isNew = computed(() => !panel.value);
const panelDirty = computed(() => JSON.stringify(form) !== savedForm.value);

async function load(refresh = false) {
  const detail = await api<GuildDetail>(`/guilds/${props.gid}${refresh ? "?refresh=1" : ""}`);
  d.value = detail;
  const p = props.panelId ? detail.panels.find((x) => x.id === props.panelId) : undefined;
  if (props.panelId && !p) throw new Error(t.value.panel.notFound);
  panel.value = p ?? null;
  buttons.value = detail.buttons.filter((b) => p && b.panel_id === p.id).sort((a, b) => a.position - b.position);
}

function fillForm() {
  const p = panel.value;
  if (p) {
    Object.assign(form, {
      channelId: p.channel_id,
      title: p.title,
      description: p.description,
      color: p.color,
      imageUrl: p.image_url ?? "",
      botName: p.bot_name ?? "",
      botAvatarUrl: p.bot_avatar_url ?? "",
    });
  } else {
    form.channelId = d.value?.channels.find((c) => c.canPost)?.id ?? "";
  }
  savedForm.value = JSON.stringify(form);
}

onMounted(async () => {
  try {
    await load();
    fillForm();
    const q = route.query;
    if (typeof q.button === "string" && buttons.value.some((b) => b.id === q.button)) editing.value = q.button;
    else if (q.add && panel.value) editing.value = "new";
  } catch (err) {
    toastError(err);
  }
});

// Covers the jump from /panels/new to /panels/:id after creation.
watch(
  () => props.panelId,
  async (id, old) => {
    if (id === old) return;
    try {
      await load();
      fillForm();
    } catch (err) {
      toastError(err);
    }
  },
);

const invited = reloadOnReturn(() => load(true).catch(toastError));

const postable = computed(() => channelChoices(d.value?.channels ?? [], (c) => c.canPost));
const names = computed(() => mentionNames(d.value));

// ---------- Live preview ----------

const toPreview = (b: Button): PreviewButton => ({
  label: b.label,
  emoji: b.emoji,
  description: b.description,
  style: b.style,
  enabled: b.enabled,
});

const previewButtons = computed<PreviewButton[]>(() => {
  const list: PreviewButton[] = buttons.value.map((b) => (editing.value === b.id && draft.value ? draft.value : toPreview(b)));
  if (editing.value === "new" && draft.value) list.push(draft.value);
  return list.map((b) => ({ ...b, label: b.label || t.value.panel.newButton }));
});
const highlight = computed(() => {
  if (editing.value === "new") return buttons.value.length;
  const i = buttons.value.findIndex((b) => b.id === editing.value);
  return i >= 0 ? i : undefined;
});
const modalTitle = computed(() => (editing.value ? draft.value?.label || t.value.panel.newButton : null));

// ---------- Panel ----------

// Files are sent only when changed.
function panelBody() {
  const { imageUrl, botAvatarUrl, ...rest } = form;
  const p = panel.value;
  return {
    ...rest,
    botName: form.botName.trim() || null,
    ...(imageUrl !== (p?.image_url ?? "") ? { image: imageUrl || null } : {}),
    ...(botAvatarUrl !== (p?.bot_avatar_url ?? "") ? { botAvatar: botAvatarUrl || null } : {}),
  };
}
const serverBotName = computed(() => d.value?.bot.nick || d.value?.bot.username || "Lockroom");
const webhookBlocked = computed(
  () => !!(form.botName.trim() || form.botAvatarUrl) && d.value?.channels.find((c) => c.id === form.channelId)?.canWebhook === false,
);
const nameWillRepost = computed(
  () =>
    !!panel.value?.message_id &&
    ((form.botName.trim() || null) !== (panel.value.bot_name ?? null) || form.botAvatarUrl !== (panel.value.bot_avatar_url ?? "")),
);

async function savePanel() {
  saving.value = true;
  try {
    if (isNew.value) {
      const { panel: created } = await api<{ panel: Panel }>(`/guilds/${props.gid}/panels`, { method: "POST", body: panelBody() });
      toast(t.value.panel.created);
      // App keys pages by path, so this remounts the editor: ?add=1 opens the first button there.
      await router.replace(`/guilds/${props.gid}/panels/${created.id}?add=1`);
      editing.value = "new";
    } else {
      const moved = panel.value!.channel_id !== form.channelId;
      const { panel: updated } = await api<{ panel: Panel }>(`/panels/${panel.value!.id}`, { method: "PATCH", body: panelBody() });
      panel.value = updated;
      form.imageUrl = updated.image_url ?? "";
      form.botAvatarUrl = updated.bot_avatar_url ?? "";
      savedForm.value = JSON.stringify(form);
      toast(moved ? t.value.panel.moved : t.value.panel.updated);
    }
  } catch (err) {
    toastError(err);
  } finally {
    saving.value = false;
  }
}

async function repost() {
  try {
    const { panel: updated } = await api<{ panel: Panel }>(`/panels/${panel.value!.id}/republish`, { method: "POST", body: { repost: true } });
    panel.value = updated;
    toast(t.value.panel.reposted);
  } catch (err) {
    toastError(err);
  }
}

async function removePanel() {
  deleting.value = true;
  try {
    await api(`/panels/${panel.value!.id}`, { method: "DELETE" });
    toast(t.value.panel.deleted);
    router.push(`/guilds/${props.gid}`);
  } catch (err) {
    toastError(err);
    deleting.value = false;
  }
}

// ---------- Buttons ----------

function open(target: string | null) {
  if (editing.value === target) return;
  if (activeForm.value?.dirty && !confirm(t.value.panel.discardConfirm)) return;
  draft.value = null;
  editing.value = target;
}

const statsCard = ref<InstanceType<typeof StatsCard> | null>(null);

async function afterChange() {
  statsCard.value?.reload();
  editing.value = null;
  draft.value = null;
  // Saving the first button posts a draft panel, so message_id may have changed.
  await load().catch(toastError);
}

async function move(i: number, delta: number) {
  const j = i + delta;
  if (j < 0 || j >= buttons.value.length) return;
  const copy = [...buttons.value];
  [copy[i], copy[j]] = [copy[j]!, copy[i]!];
  buttons.value = copy;
  try {
    await api(`/panels/${panel.value!.id}/order`, { method: "POST", body: { buttonIds: copy.map((b) => b.id) } });
  } catch (err) {
    toastError(err);
    await load().catch(() => {});
  }
}

const uniqueRoles = (b: Button) => [...new Set(b.codes.map((c) => c.role_id))];
</script>

<template>
  <div class="container page">
    <RouterLink :to="`/guilds/${gid}`" class="back muted">← {{ d?.guild.name ?? t.common.server }}</RouterLink>
    <div v-if="!d || (panelId && !panel)" class="skeleton" style="height: 420px" />

    <template v-else>
      <header class="head">
        <h1>{{ isNew ? t.panel.newTitle : emojify(form.title) || t.panel.fallbackTitle }}</h1>
        <span v-if="panel && !panel.message_id" class="pill pill-accent" :title="t.panel.draft">{{ t.guild.draft }}</span>
        <span v-else-if="panel" class="pill">{{ t.panel.postedIn }} {{ channelName(d, panel.channel_id) }}</span>
      </header>

      <div class="layout">
        <div class="stack">
          <!-- Step 1: the panel message -->
          <form class="card block" @submit.prevent="savePanel">
            <div class="step-head">
              <h2>{{ t.panel.step1 }}</h2>
              <p class="help">{{ t.panel.step1Help }}</p>
            </div>
            <p v-if="panel && !panel.message_id" class="notice small">{{ t.panel.draft }}</p>
            <div class="field">
              <label for="p-channel">{{ isNew ? t.panel.channelNew : t.common.channel }}</label>
              <div class="with-refresh">
                <SearchSelect id="p-channel" v-model="form.channelId" :groups="postable" />
                <ListRefresh :d="d" />
              </div>
              <p v-if="panel?.message_id && form.channelId !== panel.channel_id" class="help">{{ t.panel.channelMoved }}</p>
            </div>
            <div class="field">
              <label for="p-title">{{ t.common.title }}</label>
              <RichInput id="p-title" v-model="form.title" :label="t.common.title" markdown :emojis="d.emojis" :names="names" :maxlength="200" required :placeholder="t.panel.titlePlaceholder" />
            </div>
            <div class="field">
              <label for="p-desc">{{ t.common.text }} <span class="faint">{{ t.common.optional }}</span></label>
              <RichInput id="p-desc" v-model="form.description" :label="t.common.text" multiline markdown :emojis="d.emojis" :names="names" :maxlength="2000" :rows="3" :placeholder="t.panel.textPlaceholder" />
              <p class="help">{{ t.panel.markdownHelp }}</p>
            </div>
            <div class="grid-2">
              <div class="field">
                <span class="label">{{ t.common.color }}</span>
                <div class="swatches">
                  <button
                    v-for="c in COLORS"
                    :key="c"
                    type="button"
                    class="swatch"
                    :class="{ on: form.color === c }"
                    :style="{ background: hex(c) }"
                    :aria-label="hex(c)"
                    @click="form.color = c"
                  />
                  <input
                    type="color"
                    :value="hex(form.color)"
                    class="swatch picker"
                    :aria-label="t.common.otherColor"
                    @input="form.color = parseInt(($event.target as HTMLInputElement).value.slice(1), 16)"
                  />
                </div>
              </div>
              <div class="field">
                <span id="p-img-label" class="label">{{ t.common.image }} <span class="faint">{{ t.common.optional }}</span></span>
                <ImagePick v-model="form.imageUrl" labelledby="p-img-label" />
                <p class="help">{{ t.panel.imageHelp }}</p>
              </div>
              <div class="field">
                <label for="p-bot">{{ t.panel.panelBotNameLabel }} <span class="faint">{{ t.common.optional }}</span></label>
                <input id="p-bot" v-model="form.botName" class="input" maxlength="80" :placeholder="serverBotName" />
                <p v-if="webhookBlocked" class="help warn">
                  {{ t.panel.panelBotNameNoPerm }}
                  <a :href="d.bot.inviteUrl" target="_blank" rel="noopener" @click="invited()">{{ t.guild.missingFix }}</a>
                </p>
                <p v-else class="help">{{ nameWillRepost ? t.panel.panelBotNameRepost : t.panel.panelBotNameHelp }}</p>
              </div>
              <div class="field">
                <span id="p-avatar-label" class="label">{{ t.panel.panelBotAvatarLabel }} <span class="faint">{{ t.common.optional }}</span></span>
                <ImagePick v-model="form.botAvatarUrl" labelledby="p-avatar-label" round :placeholder="d.bot.avatarUrl" />
                <p class="help">{{ t.panel.panelBotAvatarHelp }}</p>
              </div>
            </div>
            <div class="form-actions">
              <span v-if="!isNew && panelDirty" class="dirty">{{ t.panel.unsaved }}</span>
              <RouterLink v-if="isNew" :to="`/guilds/${gid}`" class="btn btn-ghost">{{ t.common.cancel }}</RouterLink>
              <button type="submit" class="btn btn-primary" :disabled="saving || webhookBlocked || (!isNew && !panelDirty)">
                {{ saving ? (isNew ? t.panel.creating : t.common.saving) : isNew ? t.panel.create : t.panel.save }}
              </button>
            </div>
          </form>

          <!-- Step 2: buttons -->
          <section class="card block" :class="{ locked: isNew }">
            <div class="step-head">
              <h2>{{ t.panel.step2 }}</h2>
              <p class="help">{{ isNew ? t.panel.step2Locked : t.panel.step2Help }}</p>
            </div>

            <template v-if="panel">
              <p v-if="!buttons.length && editing !== 'new'" class="muted">{{ t.panel.noButtons }}</p>
              <ul class="buttons">
                <li v-for="(b, i) in buttons" :key="b.id" :class="{ open: editing === b.id }">
                  <div class="row-head">
                    <button type="button" class="row-main" :aria-expanded="editing === b.id" @click="open(editing === b.id ? null : b.id)">
                      <span class="row-emoji"><ButtonEmoji :value="b.emoji" /></span>
                      <span class="row-text">
                        <strong>{{ emojify(b.label) }}</strong>
                        <span class="row-meta">
                          <span class="muted">{{ t.guild.codes(b.codes.length) }}</span>
                          <RoleChip v-for="r in uniqueRoles(b)" :key="r" :role="roleOf(d, r)" />
                          <span v-if="!b.enabled" class="pill">{{ t.guild.disabled }}</span>
                          <span v-if="b.codes.some((c) => !c.code_readable)" class="pill pill-danger" :title="t.guild.reenterCodeTitle">{{ t.guild.reenterCode }}</span>
                        </span>
                      </span>
                      <span class="chevron" aria-hidden="true">{{ editing === b.id ? "▴" : "▾" }}</span>
                    </button>
                    <span v-if="buttons.length > 1" class="order">
                      <button type="button" class="btn btn-sm btn-icon" :disabled="i === 0" :aria-label="t.common.up" @click="move(i, -1)">↑</button>
                      <button type="button" class="btn btn-sm btn-icon" :disabled="i === buttons.length - 1" :aria-label="t.common.down" @click="move(i, 1)">↓</button>
                    </span>
                  </div>
                  <div v-if="editing === b.id" class="row-body">
                    <ButtonForm :ref="setForm" :d="d" :panel-id="panel.id" :button="b" @preview="draft = $event" @saved="afterChange" @deleted="afterChange" @cancel="open(null)" />
                  </div>
                </li>
                <li v-if="editing === 'new'" class="open">
                  <div class="row-head">
                    <span class="row-main static"><span class="row-emoji">＋</span><strong>{{ t.panel.newButton }}</strong></span>
                  </div>
                  <div class="row-body">
                    <ButtonForm :ref="setForm" :d="d" :panel-id="panel.id" :button="null" @preview="draft = $event" @saved="afterChange" @cancel="open(null)" />
                  </div>
                </li>
              </ul>
              <button v-if="editing !== 'new' && buttons.length < MAX_BUTTONS" type="button" class="add" @click="open('new')">{{ t.panel.addButton }}</button>
              <p v-else-if="buttons.length >= MAX_BUTTONS" class="help">{{ t.panel.maxButtons(MAX_BUTTONS) }}</p>
            </template>
          </section>

          <StatsCard v-if="panel && buttons.length" ref="statsCard" :path="`/panels/${panel.id}/stats`" :d="d" kind="panel" />

          <section v-if="panel" class="card block danger">
            <div class="danger-row">
              <div>
                <strong>{{ t.panel.repost }}</strong>
                <p class="help">{{ t.panel.repostHelp }}</p>
              </div>
              <button type="button" class="btn" :disabled="!panel.message_id" @click="repost">{{ t.panel.repost }}</button>
            </div>
            <div class="danger-row">
              <div>
                <strong>{{ t.panel.deleteTitle }}</strong>
                <p class="help">{{ t.panel.deleteHelp(buttons.length) }}</p>
              </div>
              <ConfirmButton :label="t.common.delete" :busy="deleting" danger @confirm="removePanel" />
            </div>
          </section>
        </div>

        <aside class="preview">
          <div class="preview-sticky">
            <div>
              <p class="eyebrow">{{ t.panel.livePreview }}</p>
              <p class="help">{{ t.panel.previewHelp }}</p>
            </div>
            <DiscordMessage
              :title="form.title"
              :description="form.description"
              :color="form.color"
              :image-url="form.imageUrl || null"
              :buttons="previewButtons"
              :names="names"
              :lang="d.guild.lang"
              :highlight="highlight"
              :author="form.botName.trim() || serverBotName"
              :avatar-url="form.botAvatarUrl || d.bot.avatarUrl"
            />
            <template v-if="modalTitle">
              <p class="eyebrow">{{ t.panel.previewModal }}</p>
              <DiscordModal :title="modalTitle" :case-sensitive="draft?.caseSensitive ?? false" :lang="d.guild.lang" />
            </template>
          </div>
        </aside>
      </div>
    </template>
  </div>
</template>

<style scoped>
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
  gap: 12px;
  flex-wrap: wrap;
}
.layout {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 470px);
  gap: 28px;
  align-items: start;
}
/* Full row height, so the sticky preview follows the scroll down to the button forms. */
.preview {
  align-self: stretch;
}
.block {
  padding: 22px;
  display: grid;
  gap: 16px;
}
.step-head {
  display: grid;
  gap: 2px;
}
.locked {
  opacity: 0.6;
}
.small {
  font-size: 0.86rem;
}
.swatches {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}
.swatch {
  width: 30px;
  height: 30px;
  border-radius: 9px;
  border: 2px solid transparent;
  cursor: pointer;
  padding: 0;
}
.swatch.on {
  border-color: var(--text);
  box-shadow: 0 0 0 2px var(--bg) inset;
}
.picker {
  background: conic-gradient(from 90deg, #f00, #ff0, #0f0, #0ff, #00f, #f0f, #f00);
  appearance: none;
}
.picker::-webkit-color-swatch {
  opacity: 0;
}
.picker::-moz-color-swatch {
  opacity: 0;
}
.warn {
  color: var(--danger);
}
.form-actions {
  display: flex;
  justify-content: flex-end;
  align-items: center;
  gap: 10px;
}
.dirty {
  margin-right: auto;
  color: var(--accent);
  font-size: 0.86rem;
  font-weight: 600;
}
.buttons {
  list-style: none;
  margin: 0;
  padding: 0;
  display: grid;
  gap: 8px;
}
.buttons li {
  border: 1px solid var(--border);
  border-radius: var(--radius-sm);
  background: var(--surface-2);
}
.buttons li.open {
  border-color: var(--accent);
}
.row-head {
  display: flex;
  align-items: center;
  gap: 8px;
  padding-right: 8px;
}
.row-main {
  flex: 1;
  min-width: 0;
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 11px 14px;
  border: 0;
  background: transparent;
  color: inherit;
  font: inherit;
  text-align: left;
  cursor: pointer;
}
.row-main.static {
  cursor: default;
}
.row-emoji {
  font-size: 1.2rem;
  width: 26px;
  text-align: center;
}
.row-text {
  display: grid;
  gap: 4px;
  min-width: 0;
}
.row-meta {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  font-size: 0.86rem;
}
.chevron {
  margin-left: auto;
  color: var(--muted);
}
.order {
  display: flex;
  gap: 4px;
}
.row-body {
  padding: 14px 16px 16px;
  border-top: 1px solid var(--border);
  background: var(--surface);
  border-radius: 0 0 var(--radius-sm) var(--radius-sm);
}
.add {
  padding: 12px;
  border: 1px dashed var(--border);
  border-radius: var(--radius-sm);
  background: transparent;
  color: var(--accent);
  font: inherit;
  font-weight: 650;
  cursor: pointer;
}
.add:hover {
  background: var(--accent-soft);
}
.danger {
  border-color: color-mix(in srgb, var(--danger) 35%, var(--border));
}
.danger-row {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 16px;
}
.preview-sticky {
  position: sticky;
  top: 84px;
  display: grid;
  gap: 12px;
}
.eyebrow {
  font-size: 0.75rem;
  font-weight: 750;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  color: var(--faint);
}
@media (max-width: 1000px) {
  .layout {
    grid-template-columns: 1fr;
  }
  .preview {
    order: -1;
  }
  .preview-sticky {
    position: static;
  }
}
@media (max-width: 560px) {
  .danger-row {
    flex-direction: column;
    align-items: flex-start;
  }
}
</style>
