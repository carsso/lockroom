<script setup lang="ts">
import { computed } from "vue";
import { hex } from "../api";
import { discordText, lang as uiLang, type Lang } from "../i18n";
import { customEmoji, emojify } from "../emoji";
import { discordMarkdown, type MentionNames } from "../md";

export interface PreviewButton {
  label: string;
  emoji?: string | null;
  description?: string;
  style?: number;
  enabled: boolean;
}

const props = defineProps<{
  title: string;
  description?: string;
  color: number;
  imageUrl?: string | null;
  buttons: PreviewButton[];
  names?: MentionNames;
  /** Language Lockroom posts in on this server; defaults to the UI language. */
  lang?: Lang;
  /** Index of the button being edited, outlined in the preview. */
  highlight?: number;
  author?: string;
  avatarUrl?: string | null;
}>();

const lng = computed(() => props.lang ?? uiLang.value);
const dt = computed(() => discordText(lng.value));
const md = (s: string) => discordMarkdown(s, props.names, { channel: dt.value.channel, role: dt.value.role });
// Mirrors renderPanel(): a list when some button has a text and it fits in 40 components.
const asList = computed(() => props.buttons.some((b) => b.description) && 1 + (props.imageUrl ? 1 : 0) + props.buttons.length * 3 + 2 <= 40);
const STYLE_CLASS: Record<number, string> = { 1: "primary", 2: "secondary", 3: "success", 4: "danger" };
const styleOf = (b: PreviewButton) => (b.enabled ? (STYLE_CLASS[b.style ?? 1] ?? "primary") : "secondary");
const emoji = (e: string | null | undefined) => (e && !e.startsWith("<") ? emojify(e) : "");
const labelOf = (b: PreviewButton) => emojify(b.label) || dt.value.button;
const now = computed(() => new Date().toLocaleTimeString(lng.value, { hour: "2-digit", minute: "2-digit" }));
</script>

<template>
  <div class="dc">
    <div class="dc-avatar" aria-hidden="true">
      <img v-if="avatarUrl" :src="avatarUrl" width="40" height="40" class="dc-avatar-img" alt="" />
      <svg v-else viewBox="0 0 64 64" width="40" height="40">
        <rect width="64" height="64" rx="32" fill="#1d1916" />
        <path d="M24 29v-5a8 8 0 0 1 16 0v5" fill="none" stroke="#f5a524" stroke-width="4.5" stroke-linecap="round" />
        <rect x="18" y="29" width="28" height="21" rx="6" fill="#f5a524" />
      </svg>
    </div>
    <div class="dc-body">
      <div class="dc-head">
        <span class="dc-name">{{ author || "Lockroom" }}</span><span class="dc-app">APP</span><span class="dc-time">{{ dt.todayAt(now) }}</span>
      </div>
      <div class="dc-container" :style="{ '--accent-bar': hex(color) }">
        <img v-if="imageUrl" :src="imageUrl" class="dc-image" alt="" @error="($event.target as HTMLImageElement).style.display = 'none'" />
        <div class="dc-text" v-html="md(`## ${title || dt.untitled}${description ? `\n${description}` : ''}`)" />

        <div v-if="!buttons.length" class="dc-text" v-html="md(`-# ${dt.noButton}`)" />
        <template v-else-if="asList">
          <hr class="dc-sep" />
          <div v-for="(b, i) in buttons" :key="i" class="dc-section" :class="{ editing: i === highlight }">
            <div class="dc-text" v-html="md(`**${labelOf(b)}**${b.enabled ? '' : dt.disabled}${b.description ? `\n${b.description}` : ''}`)" />
            <span class="dc-btn" :class="[styleOf(b), { off: !b.enabled }]"><img v-if="b.emoji && customEmoji(b.emoji)" class="emoji" :src="customEmoji(b.emoji)!.url" :alt="customEmoji(b.emoji)!.name" />{{ emoji(b.emoji) }} {{ labelOf(b) }}</span>
          </div>
        </template>
        <div v-else class="dc-buttons">
          <span v-for="(b, i) in buttons" :key="i" class="dc-btn" :class="[styleOf(b), { off: !b.enabled, editing: i === highlight }]"><img v-if="b.emoji && customEmoji(b.emoji)" class="emoji" :src="customEmoji(b.emoji)!.url" :alt="customEmoji(b.emoji)!.name" />{{ emoji(b.emoji) }} {{ labelOf(b) }}</span>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.editing {
  outline: 2px dashed #f5a524;
  outline-offset: 3px;
  border-radius: 6px;
}
.dc {
  display: flex;
  gap: 14px;
  padding: 16px;
  background: var(--dc-bg);
  color: var(--dc-text);
  border-radius: var(--radius);
  font-family: "gg sans", "Noto Sans", "Helvetica Neue", Helvetica, Arial, sans-serif;
  font-size: 15px;
  line-height: 1.375;
  text-align: left;
}
.dc-avatar {
  flex: none;
}
.dc-avatar-img {
  border-radius: 50%;
  display: block;
}
.dc-body {
  min-width: 0;
  flex: 1;
}
.dc-head {
  display: flex;
  align-items: center;
  gap: 6px;
  margin-bottom: 6px;
}
.dc-name {
  font-weight: 600;
  color: #f2f3f5;
}
.dc-app {
  font-size: 10px;
  font-weight: 700;
  padding: 1px 5px;
  border-radius: 4px;
  background: #5865f2;
  color: #fff;
}
.dc-time {
  font-size: 12px;
  color: var(--dc-muted);
}
.dc-container {
  display: grid;
  gap: 8px;
  max-width: 520px;
  padding: 16px;
  border-radius: 8px;
  background: var(--dc-container);
  border: 1px solid rgba(255, 255, 255, 0.05);
  border-left: 4px solid var(--accent-bar);
}
.dc-image {
  width: 100%;
  max-height: 220px;
  object-fit: cover;
  border-radius: 6px;
}
.dc-text {
  overflow-wrap: anywhere;
}
.dc-text :deep(.md-h1) {
  font-size: 1.5rem;
  font-weight: 700;
  color: #f2f3f5;
}
.dc-text :deep(.md-h2) {
  font-size: 1.25rem;
  font-weight: 700;
  color: #f2f3f5;
  margin-bottom: 2px;
}
.dc-text :deep(.md-h3) {
  font-size: 1.05rem;
  font-weight: 700;
  color: #f2f3f5;
}
.dc-text :deep(strong) {
  color: #f2f3f5;
}
.dc-text :deep(.md-sub) {
  font-size: 12.5px;
  color: var(--dc-muted);
}
.dc-text :deep(.md-quote) {
  border-left: 4px solid #4e5058;
  padding-left: 10px;
}
.dc-text :deep(.md-gap) {
  height: 0.6em;
}
.dc-text :deep(code) {
  background: #1e1f22;
  padding: 1px 4px;
  border-radius: 4px;
  font-size: 0.85em;
}
.dc :deep(.emoji),
.dc-btn .emoji {
  width: 1.375em;
  height: 1.375em;
  vertical-align: -0.3em;
  object-fit: contain;
}
.dc-text :deep(.mention) {
  padding: 0 3px;
  border-radius: 3px;
  background: rgba(88, 101, 242, 0.3);
  color: #c9cdfb;
  font-weight: 500;
}
.dc-text :deep(.mention.role) {
  --role: #c9cdfb;
  background: color-mix(in srgb, var(--role) 20%, transparent);
  color: var(--role);
}
.dc-sep {
  border: 0;
  border-top: 1px solid rgba(255, 255, 255, 0.08);
  margin: 2px 0;
  width: 100%;
}
.dc-section {
  display: flex;
  align-items: center;
  gap: 14px;
}
.dc-section .dc-text {
  flex: 1;
}
.dc-buttons {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}
.dc-btn {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  height: 32px;
  padding: 0 16px;
  border-radius: 8px;
  color: #fff;
  font-size: 14px;
  font-weight: 500;
  white-space: nowrap;
}
.dc-btn.primary {
  background: #5865f2;
}
.dc-btn.secondary {
  background: #4e5058;
}
.dc-btn.success {
  background: #248046;
}
.dc-btn.danger {
  background: #da373c;
}
.dc-btn.off {
  opacity: 0.5;
}
</style>
