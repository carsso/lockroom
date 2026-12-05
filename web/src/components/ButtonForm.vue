<script setup lang="ts">
import { computed, onMounted, reactive, ref, watch } from "vue";
import { api, generateCode, relative, type Button, type Code, type Event, type GuildDetail } from "../api";
import { channelChoices, channelIcon, roleChoices, roleOf } from "../guild";
import { discordText, t } from "../i18n";
import { toast, toastError } from "../toast";
import ConfirmButton from "./ConfirmButton.vue";
import type { PreviewButton } from "./DiscordMessage.vue";
import RoleChip from "./RoleChip.vue";
import SearchSelect from "./SearchSelect.vue";
import StatsBlock from "./StatsBlock.vue";

export type ButtonDraft = PreviewButton & { caseSensitive: boolean };

interface CodeDraft {
  key: number;
  id: string | null;
  name: string;
  password: string;
  /** Plaintext when loaded; null for new codes or unreadable old ones. */
  original: string | null;
  readable: boolean;
  /** Above the viewer's permissions: shown read-only, never sent back. */
  locked: boolean;
  roleMode: "new" | "existing";
  roleId: string;
  roleManaged: boolean;
  channelId: string;
  managePermissions: boolean;
  welcomeMessage: string;
  announceUnlocks: boolean;
  holders: number;
  removed: boolean;
}

const props = defineProps<{ d: GuildDetail; panelId: string; button: Button | null }>();
const emit = defineEmits<{
  preview: [draft: ButtonDraft];
  saved: [];
  deleted: [];
  cancel: [];
}>();

const BUTTON_STYLES = [
  { value: 1, color: "#5865f2" },
  { value: 2, color: "#4e5058" },
  { value: 3, color: "#248046" },
  { value: 4, color: "#da373c" },
];

const isNew = computed(() => !props.button);
const loading = ref(!!props.button);
const saving = ref(false);
const busy = ref("");
const showCodes = ref(true);
const events = ref<Event[]>([]);
const statsOpened = ref(false);

const form = reactive({
  label: "",
  emoji: "",
  style: 1,
  description: "",
  enabled: true,
  caseSensitive: false,
  maxAttempts: 5,
  cooldownMinutes: 5,
});
const codes = ref<CodeDraft[]>([]);
let nextKey = 0;

function newCode(): CodeDraft {
  return {
    key: nextKey++,
    id: null,
    name: "",
    password: generateCode(),
    original: null,
    readable: true,
    locked: false,
    roleMode: "new",
    roleId: "",
    roleManaged: false,
    channelId: "",
    managePermissions: true,
    welcomeMessage: "",
    announceUnlocks: false,
    holders: 0,
    removed: false,
  };
}

function fromCode(c: Code & { code: string | null }): CodeDraft {
  return {
    key: nextKey++,
    id: c.id,
    name: c.name ?? "",
    password: c.code ?? "",
    original: c.code,
    readable: c.code !== null,
    locked: !!c.locked,
    roleMode: "existing",
    roleId: c.role_id,
    roleManaged: c.role_managed,
    channelId: c.channel_id ?? "",
    managePermissions: c.manage_permissions,
    welcomeMessage: c.welcome_message ?? "",
    announceUnlocks: c.announce_unlocks,
    holders: c.holders,
    removed: false,
  };
}

// Dirty tracking ignores UI-only fields.
const snapshot = () => JSON.stringify({ form, codes: codes.value.map(({ key, holders, ...rest }) => rest) });
const initial = ref("");
const dirty = computed(() => snapshot() !== initial.value);
defineExpose({ dirty });

onMounted(async () => {
  const b = props.button;
  if (!b) {
    codes.value = [newCode()];
    initial.value = snapshot();
    return;
  }
  try {
    const data = await api<{ button: Button; codes: (Code & { code: string | null })[]; events: Event[] }>(`/buttons/${b.id}`);
    Object.assign(form, {
      label: data.button.label,
      emoji: data.button.emoji ?? "",
      style: data.button.style,
      description: data.button.description,
      enabled: data.button.enabled,
      caseSensitive: data.button.case_sensitive,
      maxAttempts: data.button.max_attempts,
      cooldownMinutes: Math.max(1, Math.round(data.button.cooldown_seconds / 60)),
    });
    codes.value = data.codes.map(fromCode);
    events.value = data.events;
    showCodes.value = true;
    initial.value = snapshot();
  } catch (err) {
    toastError(err);
  } finally {
    loading.value = false;
  }
});

// Every keystroke goes to the parent's live preview.
watch(
  form,
  () =>
    emit("preview", {
      label: form.label,
      emoji: form.emoji || null,
      description: form.description,
      style: form.style,
      enabled: form.enabled,
      caseSensitive: form.caseSensitive,
    }),
  { deep: true, immediate: true },
);

const dt = computed(() => discordText(props.d.guild.lang ?? "en"));
const channelOptions = computed(() => channelChoices(props.d.channels, (c) => c.type !== 4));
const visibleCodes = computed(() => codes.value.filter((c) => !c.removed));
const uid = Math.random().toString(36).slice(2, 8);
const fid = (name: string, key?: number) => `${name}-${uid}${key === undefined ? "" : `-${key}`}`;
const shown = reactive<Record<number, boolean>>({});

function channelWarning(c: CodeDraft): string {
  const ch = props.d.channels.find((x) => x.id === c.channelId);
  return c.managePermissions && ch && !ch.canLock ? t.value.code.channelWarning : "";
}

function removeCode(c: CodeDraft) {
  if (c.id) c.removed = true;
  else codes.value = codes.value.filter((x) => x.key !== c.key);
}

const codeName = (id: string | null) => {
  if (codes.value.length < 2) return "";
  const i = codes.value.findIndex((x) => x.id === id);
  return i < 0 ? "" : codes.value[i]!.name || t.value.code.title(i + 1);
};

function buttonBody() {
  return {
    label: form.label,
    emoji: form.emoji || null,
    style: form.style,
    description: form.description,
    enabled: form.enabled,
    caseSensitive: form.caseSensitive,
    maxAttempts: form.maxAttempts,
    cooldownSeconds: form.cooldownMinutes * 60,
  };
}

function codeBody(c: CodeDraft) {
  return {
    name: c.name || null,
    password: !c.id || c.password !== (c.original ?? "") ? c.password : undefined,
    roleId: c.roleMode === "existing" ? c.roleId || null : null,
    channelId: c.channelId || null,
    managePermissions: c.managePermissions,
    welcomeMessage: c.welcomeMessage || null,
    announceUnlocks: c.announceUnlocks,
  };
}

async function save() {
  const live = visibleCodes.value;
  if (live.some((c) => c.roleMode === "existing" && !c.roleId)) return toastError(new Error(t.value.code.pickRoleError));
  saving.value = true;
  try {
    if (isNew.value) {
      const [first, ...rest] = live;
      const { button } = await api<{ button: Button }>(`/panels/${props.panelId}/buttons`, {
        method: "POST",
        body: { button: buttonBody(), code: codeBody(first!) },
      });
      for (const c of rest) await api(`/buttons/${button.id}/codes`, { method: "POST", body: codeBody(c) });
      toast(t.value.button.created);
    } else {
      const id = props.button!.id;
      await api(`/buttons/${id}`, { method: "PATCH", body: buttonBody() });
      // Create before deleting, so the button never ends up without a code.
      for (const c of live) {
        if (!c.id) await api(`/buttons/${id}/codes`, { method: "POST", body: codeBody(c) });
        else if (!c.locked) await api(`/codes/${c.id}`, { method: "PATCH", body: codeBody(c) });
      }
      for (const c of codes.value.filter((x) => x.removed && x.id)) await api(`/codes/${c.id}`, { method: "DELETE" });
      toast(t.value.button.saved);
    }
    initial.value = snapshot();
    emit("saved");
  } catch (err) {
    toastError(err);
  } finally {
    saving.value = false;
  }
}

async function copyCode(c: CodeDraft) {
  try {
    await navigator.clipboard.writeText(c.password);
    toast(t.value.code.copied);
  } catch {
    toastError(new Error(t.value.code.copyFailed));
  }
}

async function revoke(c: CodeDraft) {
  busy.value = `revoke-${c.key}`;
  try {
    const { revoked } = await api<{ revoked: number }>(`/codes/${c.id}/revoke`, { method: "POST", body: {} });
    c.holders = 0;
    toast(t.value.code.revoked(revoked));
  } catch (err) {
    toastError(err);
  } finally {
    busy.value = "";
  }
}

async function removeButton() {
  busy.value = "delete";
  try {
    await api(`/buttons/${props.button!.id}`, { method: "DELETE" });
    toast(t.value.button.deleted);
    emit("deleted");
  } catch (err) {
    toastError(err);
    busy.value = "";
  }
}

const EVENT_ICONS: Record<Event["kind"], string> = { unlock: "✓", fail: "✕", cooldown: "⏳", release: "↩", revoke: "⛔" };
</script>

<template>
  <div v-if="loading" class="skeleton" style="height: 240px" />
  <form v-else class="button-form" @submit.prevent="save">
    <fieldset>
      <legend>{{ t.button.look }}</legend>
      <div class="name-row">
        <div class="field emoji-field">
          <label :for="fid('emoji')">{{ t.button.emoji }}</label>
          <input :id="fid('emoji')" v-model="form.emoji" class="input" maxlength="64" placeholder="—" />
        </div>
        <div class="field">
          <label :for="fid('label')">{{ t.button.label }}</label>
          <input :id="fid('label')" v-model="form.label" class="input" maxlength="80" required :placeholder="t.button.labelPlaceholder" />
        </div>
      </div>
      <div class="field">
        <span class="label">{{ t.button.color }}</span>
        <div class="styles">
          <button
            v-for="s in BUTTON_STYLES"
            :key="s.value"
            type="button"
            class="style-btn"
            :class="{ on: form.style === s.value }"
            :style="{ '--c': s.color }"
            @click="form.style = s.value"
          >{{ t.button.styles[s.value] }}</button>
        </div>
      </div>
      <div class="field">
        <label :for="fid('desc')">{{ t.button.description }} <span class="faint">{{ t.common.optional }}</span></label>
        <textarea :id="fid('desc')" v-model="form.description" class="input" rows="2" maxlength="1000" :placeholder="t.button.descriptionPlaceholder" />
        <p class="help">{{ t.button.descriptionHelp }}</p>
      </div>
    </fieldset>

    <fieldset>
      <legend>{{ t.button.codes }}</legend>
      <p class="help">{{ t.button.codesHelp }}</p>
      <div v-for="(c, i) in visibleCodes" :key="c.key" class="code-card">
        <div class="code-head">
          <strong>{{ t.code.title(i + 1) }}<template v-if="c.name"> · {{ c.name }}</template></strong>
          <button v-if="visibleCodes.length > 1 && !c.locked" type="button" class="btn btn-sm btn-ghost" @click="removeCode(c)">{{ t.code.remove }}</button>
        </div>

        <p v-if="c.locked" class="notice small">{{ t.code.locked }} <RoleChip :role="roleOf(d, c.roleId)" /></p>
        <template v-else>
        <div class="field">
          <label :for="fid('code', c.key)">{{ t.code.value }}</label>
          <div class="pw">
            <input
              :id="fid('code', c.key)"
              v-model="c.password"
              :type="shown[c.key] === false ? 'password' : 'text'"
              class="input mono"
              maxlength="200"
              :required="!c.id"
              autocomplete="off"
              spellcheck="false"
            />
            <button
              type="button"
              class="btn btn-icon"
              :title="shown[c.key] === false ? t.code.show : t.code.hide"
              @click="shown[c.key] = shown[c.key] === false"
            >{{ shown[c.key] === false ? "👁️" : "🙈" }}</button>
            <button v-if="c.password" type="button" class="btn" @click="copyCode(c)">{{ t.code.copy }}</button>
            <button type="button" class="btn" @click="c.password = generateCode()">{{ t.code.generate }}</button>
          </div>
          <p v-if="c.id && !c.readable" class="notice notice-danger small">{{ t.code.legacy }}</p>
          <p v-else class="help">{{ t.code.encrypted }}</p>
        </div>

        <div class="grid-2">
          <div class="field">
            <label :for="fid('cname', c.key)">{{ t.code.name }} <span class="faint">{{ t.common.optional }}</span></label>
            <input :id="fid('cname', c.key)" v-model="c.name" class="input" maxlength="80" :placeholder="t.code.namePlaceholder" />
            <p class="help">{{ t.code.nameHelp }}</p>
          </div>
          <div class="field">
            <label :for="fid('channel', c.key)">{{ t.code.channel }}</label>
            <SearchSelect :id="fid('channel', c.key)" v-model="c.channelId" :groups="channelOptions" :none="t.code.noChannel" />
          </div>
        </div>
        <label v-if="c.channelId" class="toggle">
          <input v-model="c.managePermissions" type="checkbox" /><span />
          <span>
            <span class="label">{{ t.code.managePermissions }}</span>
            <span class="help">{{ t.code.managePermissionsHelp }}</span>
          </span>
        </label>
        <p v-if="channelWarning(c)" class="notice notice-danger small">{{ channelWarning(c) }}</p>

        <div class="field">
          <span class="label">{{ t.code.role }}</span>
          <div class="seg">
            <button type="button" :class="{ on: c.roleMode === 'new' }" :disabled="!!c.id" @click="c.roleMode = 'new'">{{ t.code.roleNew }}</button>
            <button type="button" :class="{ on: c.roleMode === 'existing' }" @click="c.roleMode = 'existing'">{{ t.code.roleExisting }}</button>
          </div>
          <SearchSelect
            v-if="c.roleMode === 'existing'"
            v-model="c.roleId"
            :groups="roleChoices(d.roles, c.roleId)"
            :placeholder="t.code.pickRole"
            :aria-label="t.code.role"
          />
          <p v-else class="help">{{ t.code.roleNewHelp(c.name || form.label || t.code.roleNameFallback) }}</p>
          <p v-if="c.id && c.roleManaged" class="help">{{ t.code.current }} <RoleChip :role="roleOf(d, c.roleId)" /> {{ t.code.createdByLockroom }}</p>
        </div>

        <details class="after">
          <summary>{{ t.code.after }}</summary>
          <div class="after-body">
            <div class="field">
              <label :for="fid('welcome', c.key)">{{ t.code.extraMessage }} <span class="faint">{{ t.common.optional }}</span></label>
              <textarea :id="fid('welcome', c.key)" v-model="c.welcomeMessage" class="input" rows="2" maxlength="1500" :placeholder="t.code.extraPlaceholder" />
              <p class="help">{{ t.code.extraHelp(dt.roleAssigned("@…")) }}</p>
            </div>
            <label class="toggle">
              <input v-model="c.announceUnlocks" type="checkbox" :disabled="!c.channelId" /><span />
              <span>
                <span class="label">{{ t.code.announce }}</span>
                <span class="help">{{ t.code.announceHelp(dt.joined) }}</span>
              </span>
            </label>
          </div>
        </details>

        <div v-if="c.id" class="danger-row">
          <div>
            <strong>{{ t.code.revokeTitle }}</strong>
            <p class="help">{{ t.code.holders(c.holders) }}. {{ t.code.revokeHelp }}</p>
          </div>
          <ConfirmButton :label="t.code.revokeButton" :busy="busy === `revoke-${c.key}`" danger @confirm="revoke(c)" />
        </div>
        </template>
      </div>
      <button type="button" class="add" @click="codes.push(newCode())">{{ t.button.addCode }}</button>
    </fieldset>

    <fieldset>
      <legend>{{ t.button.options }}</legend>
      <label class="toggle">
        <input v-model="form.enabled" type="checkbox" /><span />
        <span>
          <span class="label">{{ t.button.enabled }}</span>
          <span class="help">{{ t.button.enabledHelp }}</span>
        </span>
      </label>
      <label class="toggle">
        <input v-model="form.caseSensitive" type="checkbox" /><span />
        <span>
          <span class="label">{{ t.button.caseSensitive }}</span>
          <span class="help">{{ t.button.caseHelp }}</span>
        </span>
      </label>
      <div class="grid-2">
        <div class="field">
          <label :for="fid('max')">{{ t.button.lockoutAfter }}</label>
          <div class="unit"><input :id="fid('max')" v-model.number="form.maxAttempts" type="number" min="1" max="50" class="input" /><span>{{ t.button.incorrectCodes }}</span></div>
        </div>
        <div class="field">
          <label :for="fid('cooldown')">{{ t.button.lockoutFor }}</label>
          <div class="unit"><input :id="fid('cooldown')" v-model.number="form.cooldownMinutes" type="number" min="1" max="1440" class="input" /><span>{{ t.button.minutes }}</span></div>
        </div>
      </div>
    </fieldset>

    <div class="form-actions">
      <button type="button" class="btn btn-ghost" @click="emit('cancel')">{{ t.common.cancel }}</button>
      <button type="submit" class="btn btn-primary" :disabled="saving || (!isNew && !dirty)">
        {{ saving ? t.common.saving : isNew ? t.button.create : t.button.save }}
      </button>
    </div>

    <template v-if="button">
      <details class="activity" @toggle="statsOpened ||= ($event.target as HTMLDetailsElement).open">
        <summary>{{ t.stats.title }}</summary>
        <StatsBlock v-if="statsOpened" :path="`/buttons/${button.id}/stats`" :d="d" kind="button" />
      </details>
      <details class="activity">
        <summary>{{ t.button.activity }} <span class="pill">{{ events.length }}</span></summary>
        <p v-if="!events.length" class="muted small">{{ t.button.noActivity }}</p>
        <ol v-else>
          <li v-for="(e, i) in events.slice(0, 30)" :key="i" :class="e.kind">
            <span class="ev-icon">{{ EVENT_ICONS[e.kind] }}</span>
            <span>
              <strong>{{ e.username || e.user_id }}</strong> · {{ t.button.events[e.kind] }}<span v-if="codeName(e.code_id)" class="faint"> · {{ codeName(e.code_id) }}</span>
            </span>
            <time class="faint" :datetime="e.created_at">{{ relative(e.created_at) }}</time>
          </li>
        </ol>
      </details>

      <div class="danger">
        <div class="danger-row">
          <div>
            <strong>{{ t.button.deleteTitle }}</strong>
            <p class="help">{{ t.button.deleteHelp }}</p>
          </div>
          <ConfirmButton :label="t.common.delete" :busy="busy === 'delete'" danger @confirm="removeButton" />
        </div>
      </div>
    </template>
  </form>
</template>

<style scoped>
.button-form {
  display: grid;
  gap: 20px;
}
fieldset {
  margin: 0;
  padding: 0;
  border: 0;
  display: grid;
  gap: 12px;
}
legend {
  padding: 0;
  margin-bottom: 4px;
  font-size: 0.75rem;
  font-weight: 750;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  color: var(--faint);
}
.name-row {
  display: grid;
  grid-template-columns: 80px 1fr;
  gap: 12px;
}
.emoji-field .input {
  text-align: center;
  font-size: 1.2rem;
}
.styles {
  display: flex;
  gap: 6px;
  flex-wrap: wrap;
}
.style-btn {
  min-height: 38px;
  padding: 0 12px;
  border-radius: 8px;
  border: 2px solid transparent;
  background: var(--c);
  color: #fff;
  font: inherit;
  font-size: 0.88rem;
  font-weight: 600;
  cursor: pointer;
  opacity: 0.55;
}
.style-btn.on {
  opacity: 1;
  border-color: var(--text);
}
.code-card {
  display: grid;
  gap: 12px;
  padding: 14px;
  border-radius: var(--radius-sm);
  border: 1px solid var(--border);
  background: var(--surface-2);
}
.code-head {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 8px;
}
.pw {
  display: flex;
  gap: 8px;
}
.unit {
  display: flex;
  align-items: center;
  gap: 8px;
}
.unit .input {
  width: 80px;
}
.unit span {
  color: var(--muted);
  font-size: 0.88rem;
}
.seg {
  display: inline-flex;
  flex-wrap: wrap;
  gap: 4px;
  padding: 4px;
  border-radius: 11px;
  background: var(--surface);
  justify-self: start;
}
.seg button {
  padding: 7px 13px;
  border: 0;
  border-radius: 8px;
  background: transparent;
  color: var(--muted);
  font: inherit;
  font-weight: 600;
  font-size: 0.9rem;
  cursor: pointer;
}
.seg button.on {
  background: var(--surface-3);
  color: var(--text);
  box-shadow: 0 1px 3px rgba(0, 0, 0, 0.25);
}
.seg button:disabled:not(.on) {
  opacity: 0.4;
  cursor: not-allowed;
}
.toggle .label,
.toggle .help {
  display: block;
}
.small {
  font-size: 0.86rem;
}
.after summary,
.activity summary {
  cursor: pointer;
  font-weight: 650;
  display: flex;
  align-items: center;
  gap: 8px;
}
.after-body {
  display: grid;
  gap: 12px;
  padding-top: 10px;
}
.add {
  padding: 10px;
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
.form-actions {
  display: flex;
  justify-content: flex-end;
  gap: 10px;
}
.activity ol {
  list-style: none;
  margin: 8px 0 0;
  padding: 0;
  max-height: 260px;
  overflow: auto;
}
.activity li {
  display: grid;
  grid-template-columns: 30px 1fr auto;
  align-items: center;
  gap: 10px;
  padding: 7px 0;
  border-bottom: 1px solid var(--border);
  font-size: 0.9rem;
}
.ev-icon {
  display: grid;
  place-items: center;
  width: 26px;
  height: 26px;
  border-radius: 8px;
  background: var(--surface-2);
  font-weight: 800;
}
.unlock .ev-icon {
  background: var(--success-soft);
  color: var(--success);
}
.fail .ev-icon,
.cooldown .ev-icon {
  background: var(--danger-soft);
  color: var(--danger);
}
.danger {
  display: grid;
  gap: 12px;
  padding: 14px;
  border-radius: var(--radius-sm);
  border: 1px solid color-mix(in srgb, var(--danger) 35%, var(--border));
}
.danger-row {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 16px;
}
@media (max-width: 560px) {
  .pw {
    flex-wrap: wrap;
  }
  .pw .input {
    flex: 1 1 100%;
  }
  .danger-row {
    flex-direction: column;
    align-items: flex-start;
  }
}
</style>
