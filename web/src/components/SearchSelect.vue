<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, useId, watch } from "vue";
import { t } from "../i18n";

export interface SearchOption {
  value: string;
  label: string;
  /** Text shown before the label, e.g. a channel icon. */
  icon?: string;
  /** Role color dot. */
  color?: string;
  /** Short note after the label, e.g. "above Lockroom". */
  hint?: string;
  disabled?: boolean;
}

export interface SearchGroup {
  label?: string;
  options: SearchOption[];
}

const props = defineProps<{
  modelValue: string;
  groups: SearchGroup[];
  /** Label of the empty choice; leave out when a value is required. */
  none?: string;
  placeholder?: string;
  id?: string;
  ariaLabel?: string;
}>();
const emit = defineEmits<{ "update:modelValue": [value: string] }>();

const uid = useId();
const listId = `${uid}-list`;
const open = ref(false);
const query = ref("");
const active = ref(-1);
const root = ref<HTMLElement | null>(null);
const trigger = ref<HTMLButtonElement | null>(null);
const search = ref<HTMLInputElement | null>(null);
const list = ref<HTMLElement | null>(null);

const fold = (s: string) => s.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();

const allGroups = computed<SearchGroup[]>(() =>
  props.none !== undefined ? [{ options: [{ value: "", label: props.none }] }, ...props.groups] : props.groups,
);

// A group whose name matches keeps all its options (search "staff" shows the whole Staff category).
const filtered = computed(() => {
  const q = fold(query.value.trim());
  if (!q) return allGroups.value;
  return allGroups.value
    .map((g) => (g.label && fold(g.label).includes(q) ? g : { ...g, options: g.options.filter((o) => fold(o.label).includes(q)) }))
    .filter((g) => g.options.length);
});
const flat = computed(() => filtered.value.flatMap((g) => g.options));
const optionId = (i: number) => `${uid}-opt-${i}`;
const indexOf = (o: SearchOption) => flat.value.indexOf(o);

const selected = computed(() => allGroups.value.flatMap((g) => g.options).find((o) => o.value === props.modelValue));

function firstEnabled(from: number, step: 1 | -1): number {
  const n = flat.value.length;
  for (let k = 0, i = from; k < n; k++, i = (i + step + n) % n) if (!flat.value[i]?.disabled) return i;
  return -1;
}

async function show(initial = "") {
  open.value = true;
  query.value = initial;
  await nextTick();
  const current = flat.value.findIndex((o) => o.value === props.modelValue);
  active.value = current >= 0 && !initial ? current : firstEnabled(0, 1);
  search.value?.focus();
  scrollToActive();
}

function close(refocus = true) {
  open.value = false;
  query.value = "";
  if (refocus) trigger.value?.focus();
}

function choose(o: SearchOption | undefined) {
  if (!o || o.disabled) return;
  emit("update:modelValue", o.value);
  close();
}

function scrollToActive() {
  nextTick(() => list.value?.querySelector<HTMLElement>(`#${CSS.escape(optionId(active.value))}`)?.scrollIntoView({ block: "nearest" }));
}

watch(query, () => {
  active.value = firstEnabled(0, 1);
  scrollToActive();
});

function onTriggerKey(e: KeyboardEvent) {
  if (["ArrowDown", "ArrowUp", "Enter", " "].includes(e.key)) {
    e.preventDefault();
    show();
  } else if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
    e.preventDefault();
    show(e.key);
  }
}

function onSearchKey(e: KeyboardEvent) {
  const n = flat.value.length;
  if (e.key === "ArrowDown" || e.key === "ArrowUp") {
    e.preventDefault();
    if (!n) return;
    const step = e.key === "ArrowDown" ? 1 : -1;
    active.value = firstEnabled((active.value + step + n) % n, step);
    scrollToActive();
  } else if (e.key === "Home" || e.key === "End") {
    e.preventDefault();
    active.value = e.key === "Home" ? firstEnabled(0, 1) : firstEnabled(n - 1, -1);
    scrollToActive();
  } else if (e.key === "Enter") {
    e.preventDefault();
    choose(flat.value[active.value]);
  } else if (e.key === "Escape") {
    e.preventDefault();
    close();
  } else if (e.key === "Tab") {
    close(false);
  }
}

function onOutside(e: PointerEvent) {
  if (root.value && !root.value.contains(e.target as Node)) close(false);
}
watch(open, (v) => (v ? document.addEventListener("pointerdown", onOutside) : document.removeEventListener("pointerdown", onOutside)));
onBeforeUnmount(() => document.removeEventListener("pointerdown", onOutside));
</script>

<template>
  <div ref="root" class="ss" :class="{ open }">
    <button
      :id="id"
      ref="trigger"
      type="button"
      class="input ss-trigger"
      aria-haspopup="listbox"
      :aria-expanded="open"
      :aria-label="ariaLabel"
      @click="open ? close() : show()"
      @keydown="onTriggerKey"
    >
      <span v-if="selected" class="ss-value">
        <i v-if="selected.color" class="dot" :style="{ background: selected.color }" />
        <span v-if="selected.icon" class="ss-icon">{{ selected.icon }}</span>
        <span class="ss-text">{{ selected.label }}</span>
      </span>
      <span v-else class="ss-value faint">{{ placeholder ?? t.common.choose }}</span>
      <svg class="ss-caret" viewBox="0 0 12 12" width="12" height="12" aria-hidden="true"><path d="M2.5 4.5 6 8l3.5-3.5" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" /></svg>
    </button>

    <div v-if="open" class="ss-pop card">
      <input
        ref="search"
        v-model="query"
        class="input ss-search"
        type="search"
        role="combobox"
        autocomplete="off"
        spellcheck="false"
        aria-autocomplete="list"
        aria-expanded="true"
        :aria-controls="listId"
        :aria-activedescendant="active >= 0 ? optionId(active) : undefined"
        :aria-label="t.common.search"
        :placeholder="t.common.search"
        @keydown="onSearchKey"
      />
      <div :id="listId" ref="list" class="ss-list" role="listbox" :aria-label="ariaLabel">
        <div v-for="(g, gi) in filtered" :key="gi" role="group" :aria-labelledby="g.label ? `${uid}-g-${gi}` : undefined">
          <div v-if="g.label" :id="`${uid}-g-${gi}`" class="ss-group">{{ g.label }}</div>
          <div
            v-for="o in g.options"
            :id="optionId(indexOf(o))"
            :key="o.value"
            role="option"
            class="ss-opt"
            :class="{ active: indexOf(o) === active, disabled: o.disabled, chosen: o.value === modelValue }"
            :aria-selected="o.value === modelValue"
            :aria-disabled="o.disabled || undefined"
            @pointermove="!o.disabled && (active = indexOf(o))"
            @click="choose(o)"
          >
            <i v-if="o.color" class="dot" :style="{ background: o.color }" />
            <span v-if="o.icon" class="ss-icon">{{ o.icon }}</span>
            <span class="ss-text">{{ o.label }}</span>
            <span v-if="o.hint" class="ss-hint">{{ o.hint }}</span>
          </div>
        </div>
        <p v-if="!flat.length" class="ss-empty">{{ t.common.noResults }}</p>
      </div>
    </div>
  </div>
</template>

<style scoped>
.ss {
  position: relative;
}
.ss-trigger {
  display: flex;
  align-items: center;
  gap: 8px;
  text-align: left;
  cursor: pointer;
}
.ss-value {
  flex: 1;
  min-width: 0;
  display: flex;
  align-items: center;
  gap: 8px;
}
.ss-text {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.ss-icon {
  color: var(--muted);
  flex: none;
}
.ss-caret {
  flex: none;
  color: var(--muted);
  transition: transform 0.15s;
}
.open .ss-caret {
  transform: rotate(180deg);
}
.dot {
  flex: none;
  width: 10px;
  height: 10px;
  border-radius: 50%;
}
.ss-pop {
  position: absolute;
  z-index: 30;
  top: calc(100% + 6px);
  left: 0;
  right: 0;
  min-width: 240px;
  padding: 8px;
  display: grid;
  gap: 6px;
  box-shadow: var(--shadow);
}
.ss-search {
  min-height: 36px;
}
.ss-list {
  max-height: 280px;
  overflow-y: auto;
  overscroll-behavior: contain;
}
.ss-group {
  padding: 8px 8px 4px;
  font-size: 0.72rem;
  font-weight: 750;
  letter-spacing: 0.06em;
  text-transform: uppercase;
  color: var(--faint);
}
.ss-opt {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 7px 8px;
  border-radius: 7px;
  cursor: pointer;
}
.ss-opt.active {
  background: var(--accent-soft);
}
.ss-opt.chosen {
  font-weight: 650;
}
.ss-opt.disabled {
  opacity: 0.45;
  cursor: not-allowed;
}
.ss-hint {
  margin-left: auto;
  font-size: 0.8rem;
  color: var(--muted);
  white-space: nowrap;
}
.ss-empty {
  margin: 0;
  padding: 10px 8px;
  color: var(--muted);
  font-size: 0.9rem;
}
</style>
