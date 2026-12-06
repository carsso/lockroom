<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch } from "vue";
import type { CustomEmoji } from "../api";
import { emojify } from "../emoji";
import type { MentionNames } from "../md";
import { atomsOf, highlight, offsetOf, positionOf, textOf } from "../rich";
import EmojiPicker from "./EmojiPicker.vue";

/**
 * Text field that shows Discord text as Discord does while it is typed: emoji drawn, markdown styled
 * with its markers kept visible. `:shortcode:` turns into its emoji as soon as it is closed.
 * A hidden native field carries the id, `required` and `maxlength`, so labels and form validation work.
 */
const props = defineProps<{
  id: string;
  label: string;
  multiline?: boolean;
  markdown?: boolean;
  /** Server emoji: offered in the picker and drawn as images. Leave out where Discord shows them raw. */
  emojis?: CustomEmoji[];
  names?: MentionNames;
  maxlength?: number;
  required?: boolean;
  placeholder?: string;
  rows?: number;
}>();
const model = defineModel<string>({ default: "" });

const editor = ref<HTMLDivElement>();
let text = model.value;
let composing = false;
// Last selection inside the editor, kept for the emoji picker which takes the focus.
let saved: [number, number] = [text.length, text.length];
const history: { text: string; caret: number; at: number }[] = [{ text, caret: text.length, at: 0 }];
let step = 0;

const options = () => ({ markdown: props.markdown, multiline: props.multiline, custom: !!props.emojis, names: props.names });

function selection(): [number, number] | null {
  const el = editor.value;
  const sel = document.getSelection();
  if (!el || !sel?.anchorNode || !el.contains(sel.anchorNode) || !sel.focusNode || !el.contains(sel.focusNode)) return null;
  const a = offsetOf(el, sel.anchorNode, sel.anchorOffset);
  const b = offsetOf(el, sel.focusNode, sel.focusOffset);
  return a <= b ? [a, b] : [b, a];
}

function render(caret: number | null) {
  const el = editor.value;
  if (!el) return;
  const html = highlight(text, options());
  if (el.innerHTML !== html) el.innerHTML = html;
  if (caret == null || document.activeElement !== el) return;
  try {
    const [node, offset] = positionOf(el, caret);
    document.getSelection()?.collapse(node, offset);
  } catch {
    // Some test DOMs have no usable selection.
  }
}

/** Single entry point for every change: line rule, shortcodes, max length, history, model. */
function apply(next: string, caret: number, record: "type" | "edit" | false = "edit") {
  if (!props.multiline) next = next.replace(/\n/g, " ");
  const before = emojify(next.slice(0, caret));
  next = before + emojify(next.slice(caret));
  caret = before.length;
  if (props.maxlength && next.length > props.maxlength && next.length > text.length) {
    next = text;
    caret = saved[0];
  }
  text = next;
  saved = [caret, caret];
  if (record) push(caret, record === "type");
  if (model.value !== text) model.value = text;
  render(caret);
}

function push(caret: number, typing: boolean) {
  const now = Date.now();
  history.length = step + 1;
  const last = history[step]!;
  if (last.text === text) return;
  if (typing && step > 0 && now - last.at < 800) history[step] = { text, caret, at: now };
  else history[++step] = { text, caret, at: now };
}

function travel(by: number) {
  const to = step + by;
  if (to < 0 || to >= history.length) return;
  step = to;
  apply(history[to]!.text, history[to]!.caret, false);
}

function insert(value: string, range = selection() ?? saved) {
  const [a, b] = range;
  if (props.maxlength) value = value.slice(0, Math.max(0, props.maxlength - (text.length - (b - a))));
  apply(text.slice(0, a) + value + text.slice(b), a + value.length);
}

function onInput() {
  if (composing || !editor.value) return;
  const sel = selection();
  apply(textOf(editor.value), sel ? sel[1] : text.length, "type");
}

function compose(on: boolean) {
  composing = on;
  if (!on) onInput();
}

const graphemes = new Intl.Segmenter(undefined, { granularity: "grapheme" });

/** Range one Backspace or Delete removes at the caret: a whole atom, else one grapheme. */
function stepAt(caret: number, back: boolean): [number, number] {
  const atom = editor.value && atomsOf(editor.value).find(([a, b]) => (back ? b === caret : a === caret));
  if (atom) return atom;
  if (back) {
    const last = [...graphemes.segment(text.slice(0, caret))].at(-1)?.segment ?? "";
    return [caret - last.length, caret];
  }
  const next = [...graphemes.segment(text.slice(caret))][0]?.segment ?? "";
  return [caret, caret + next.length];
}

function onBeforeInput(e: InputEvent) {
  // Browsers handle selections that touch a non-editable atom badly: edits on a range go through the model.
  const sel = selection();
  const ranged = sel && sel[0] !== sel[1];
  if (e.inputType.startsWith("delete") && sel && (ranged || e.inputType === "deleteContentBackward" || e.inputType === "deleteContentForward")) {
    e.preventDefault();
    const [a, b] = ranged ? sel : stepAt(sel[0], e.inputType === "deleteContentBackward");
    if (a !== b) apply(text.slice(0, a) + text.slice(b), a);
    return;
  }
  if (ranged && e.inputType === "insertText" && e.data != null) {
    e.preventDefault();
    insert(e.data, sel);
    return;
  }
  if (e.inputType === "historyUndo" || e.inputType === "historyRedo") {
    e.preventDefault();
    travel(e.inputType === "historyUndo" ? -1 : 1);
  } else if (e.inputType === "insertParagraph" || e.inputType === "insertLineBreak") {
    e.preventDefault();
    if (props.multiline) insert("\n");
    else editor.value?.closest("form")?.requestSubmit();
  }
}

function wrap(marker: string) {
  const [a, b] = selection() ?? saved;
  const inner = text.slice(a, b);
  apply(text.slice(0, a) + marker + inner + marker + text.slice(b), a + marker.length + inner.length + (inner ? marker.length : 0));
}

const SHORTCUTS: Record<string, string> = { b: "**", i: "*", u: "__" };

function onKeydown(e: KeyboardEvent) {
  if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
  const key = e.key.toLowerCase();
  if (key === "z" || key === "y") {
    e.preventDefault();
    travel(key === "y" || e.shiftKey ? 1 : -1);
  } else if (props.markdown && SHORTCUTS[key]) {
    e.preventDefault();
    wrap(SHORTCUTS[key]);
  }
}

function onPaste(e: ClipboardEvent) {
  e.preventDefault();
  insert((e.clipboardData?.getData("text/plain") ?? "").replace(/\r\n?/g, "\n"));
}

// The clipboard gets the source text, atoms included.
function onCopy(e: ClipboardEvent, cut = false) {
  const sel = selection();
  if (!sel || sel[0] === sel[1]) return;
  e.preventDefault();
  e.clipboardData?.setData("text/plain", text.slice(sel[0], sel[1]));
  if (cut) apply(text.slice(0, sel[0]) + text.slice(sel[1]), sel[0]);
}

function onDrop(e: DragEvent) {
  e.preventDefault();
}

function onSelectionChange() {
  const sel = selection();
  if (sel) saved = sel;
}

function pick(value: string) {
  editor.value?.focus();
  insert(value, saved);
}

// The hidden field also takes input (tests, autofill): treat it as a full replacement.
function onProxy(e: Event) {
  const value = (e.target as HTMLInputElement).value;
  apply(value, value.length);
}

watch(model, (v) => {
  if (v === text) return;
  text = v;
  saved = [v.length, v.length];
  render(v.length);
});
watch(
  () => [props.names, props.emojis, props.markdown],
  () => render(null),
);

onMounted(() => {
  render(null);
  document.addEventListener("selectionchange", onSelectionChange);
});
onBeforeUnmount(() => document.removeEventListener("selectionchange", onSelectionChange));

defineExpose({ insert, focus: () => editor.value?.focus() });
</script>

<template>
  <div class="rich-field">
    <div
      ref="editor"
      class="input rich"
      :class="{ multi: multiline }"
      :style="rows ? { '--rows': rows } : undefined"
      contenteditable="true"
      role="textbox"
      :aria-label="label"
      :aria-multiline="multiline ? 'true' : 'false'"
      :aria-required="required ? 'true' : undefined"
      :data-placeholder="placeholder"
      spellcheck="true"
      @input="onInput"
      @beforeinput="onBeforeInput"
      @keydown="onKeydown"
      @paste="onPaste"
      @copy="onCopy($event)"
      @cut="onCopy($event, true)"
      @drop="onDrop"
      @compositionstart="compose(true)"
      @compositionend="compose(false)"
    />
    <component
      :is="multiline ? 'textarea' : 'input'"
      :id="id"
      class="rich-proxy"
      tabindex="-1"
      aria-hidden="true"
      :value="model"
      :maxlength="maxlength"
      :required="required"
      @input="onProxy"
      @focus="editor?.focus()"
    />
    <EmojiPicker :emojis="emojis" @pick="pick" />
  </div>
</template>
