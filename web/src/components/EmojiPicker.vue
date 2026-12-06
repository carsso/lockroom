<script setup lang="ts">
import { computed, nextTick, ref, shallowRef } from "vue";
import type { CustomEmoji } from "../api";
import { customEmoji } from "../emoji";
import { t } from "../i18n";

/** Emoji picker: emits `pick`, and inserts the choice at the cursor of the field `for` names. */
const props = defineProps<{ for?: string; emojis?: CustomEmoji[]; hideTrigger?: boolean }>();
const emit = defineEmits<{ pick: [value: string] }>();

interface Group {
  group: number;
  emoji: [char: string, name: string, words: string][];
}
interface Item {
  value: string;
  name: string;
  char?: string;
  url?: string;
}

const MAX_RESULTS = 120;
const dialog = ref<HTMLDialogElement>();
const search = ref<HTMLInputElement>();
const isOpen = ref(false);
const query = ref("");
const groups = shallowRef<Group[] | null>(null);

const serverItems = computed<Item[]>(() =>
  (props.emojis ?? []).map((e) => {
    const value = `<${e.animated ? "a" : ""}:${e.name}:${e.id}>`;
    return { value, name: e.name, url: customEmoji(value)!.url };
  }),
);

const sections = computed(() => {
  const list: { key: string; label: string; icon: Item; items: Item[] }[] = [];
  if (serverItems.value.length) list.push({ key: "server", label: t.value.emoji.server, icon: serverItems.value[0]!, items: serverItems.value });
  for (const g of groups.value ?? []) {
    const items = g.emoji.map(([char, name]) => ({ value: char, name, char }));
    list.push({ key: String(g.group), label: t.value.emoji.groups[g.group] ?? "", icon: items[0]!, items });
  }
  return list;
});

const results = computed<Item[] | null>(() => {
  const q = query.value.trim().toLowerCase().replace(/^:|:$/g, "");
  if (!q) return null;
  const found = serverItems.value.filter((e) => e.name.toLowerCase().includes(q));
  for (const g of groups.value ?? []) {
    for (const [char, name, words] of g.emoji) {
      if (found.length >= MAX_RESULTS) return found;
      if (name.includes(q) || words.includes(q)) found.push({ value: char, name, char });
    }
  }
  return found;
});

async function open() {
  query.value = "";
  isOpen.value = true;
  dialog.value?.showModal();
  await nextTick();
  search.value?.focus();
  if (!groups.value) groups.value = (await import("../emoji-picker.json")).default as Group[];
}

function pick(value: string) {
  dialog.value?.close();
  emit("pick", value);
  const el = props.for ? (document.getElementById(props.for) as HTMLInputElement | HTMLTextAreaElement | null) : null;
  if (!el) return;
  el.setRangeText(value, el.selectionStart ?? el.value.length, el.selectionEnd ?? el.value.length, "end");
  el.dispatchEvent(new Event("input", { bubbles: true }));
  el.focus();
}

defineExpose({ open });

function jump(key: string) {
  dialog.value?.querySelector(`[data-section="${key}"]`)?.scrollIntoView({ block: "start" });
}

// A click on the backdrop lands on the dialog itself.
function backdrop(e: MouseEvent) {
  if (e.target === dialog.value) dialog.value?.close();
}
</script>

<template>
  <button v-if="!hideTrigger" type="button" class="emoji-trigger" :aria-label="t.emoji.open" :title="t.emoji.open" @click="open">
    <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
      <circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" stroke-width="1.8" />
      <circle cx="9" cy="10" r="1.2" fill="currentColor" />
      <circle cx="15" cy="10" r="1.2" fill="currentColor" />
      <path d="M8.5 14.2a4 4 0 0 0 7 0" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" />
    </svg>
  </button>
  <dialog ref="dialog" class="emoji-dialog" :aria-label="t.emoji.title" @click="backdrop" @close="isOpen = false">
    <template v-if="isOpen">
      <input ref="search" v-model="query" class="input" type="search" :placeholder="t.emoji.search" :aria-label="t.emoji.search" />
      <nav v-if="!results && sections.length" class="tabs">
        <button v-for="s in sections" :key="s.key" type="button" class="tab" :title="s.label" :aria-label="s.label" @click="jump(s.key)">
          <img v-if="s.icon.url" :src="s.icon.url" alt="" class="custom" />
          <template v-else>{{ s.icon.char }}</template>
        </button>
      </nav>
      <div class="scroll">
        <template v-if="results">
          <p v-if="!results.length" class="muted none">{{ t.emoji.none }}</p>
          <div class="grid">
            <button v-for="e in results" :key="e.value" type="button" class="cell" :title="`:${e.name}:`" :aria-label="e.name" @click="pick(e.value)">
              <img v-if="e.url" :src="e.url" alt="" class="custom" loading="lazy" />
              <template v-else>{{ e.char }}</template>
            </button>
          </div>
        </template>
        <template v-else>
          <div v-if="!groups" class="skeleton" style="height: 220px" />
          <section v-for="s in sections" :key="s.key" :data-section="s.key">
            <h2>{{ s.label }}</h2>
            <div class="grid">
              <button v-for="e in s.items" :key="e.value" type="button" class="cell" :title="`:${e.name}:`" :aria-label="e.name" @click="pick(e.value)">
                <img v-if="e.url" :src="e.url" alt="" class="custom" loading="lazy" />
                <template v-else>{{ e.char }}</template>
              </button>
            </div>
          </section>
        </template>
      </div>
    </template>
  </dialog>
</template>

<style scoped>
.emoji-trigger {
  display: inline-grid;
  place-items: center;
  width: 30px;
  height: 30px;
  padding: 0;
  border: 0;
  border-radius: var(--radius-sm);
  background: transparent;
  color: var(--faint);
  cursor: pointer;
}
.emoji-trigger:hover,
.emoji-trigger:focus-visible {
  color: var(--accent);
  background: var(--surface-2);
}
.emoji-dialog {
  width: min(380px, calc(100vw - 32px));
  max-height: min(480px, calc(100dvh - 32px));
  padding: 12px;
  border: 1px solid var(--border);
  border-radius: var(--radius);
  background: var(--surface);
  color: var(--text);
  box-shadow: var(--shadow);
  overflow: hidden;
}
.emoji-dialog[open] {
  display: grid;
  grid-template-rows: auto auto 1fr;
  gap: 8px;
}
.emoji-dialog::backdrop {
  background: rgba(0, 0, 0, 0.45);
}
.tabs {
  display: flex;
  gap: 2px;
  overflow-x: auto;
  border-bottom: 1px solid var(--border);
  padding-bottom: 6px;
}
.tab,
.cell {
  display: grid;
  place-items: center;
  border: 0;
  background: transparent;
  border-radius: var(--radius-sm);
  cursor: pointer;
  font-size: 1.35rem;
  line-height: 1;
  padding: 0;
}
.tab {
  flex: none;
  width: 34px;
  height: 34px;
  font-size: 1.15rem;
}
.cell {
  aspect-ratio: 1;
}
.tab:hover,
.cell:hover,
.tab:focus-visible,
.cell:focus-visible {
  background: var(--surface-2);
}
.custom {
  width: 1.4em;
  height: 1.4em;
  object-fit: contain;
}
.scroll {
  overflow-y: auto;
  overscroll-behavior: contain;
  min-height: 0;
}
h2 {
  margin: 8px 2px 4px;
  font-size: 0.78rem;
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.04em;
  color: var(--muted);
}
.grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(38px, 1fr));
  gap: 2px;
}
.none {
  margin: 12px 4px;
}
</style>
