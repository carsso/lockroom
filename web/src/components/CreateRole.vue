<script setup lang="ts">
import { ref } from "vue";
import { api, type GuildDetail, type Role } from "../api";
import { t } from "../i18n";
import { toast, toastError } from "../toast";

/** Creates a bare role from a popup and adds it to the server's list. */
const props = defineProps<{ d: GuildDetail; suggest: string }>();
const emit = defineEmits<{ created: [role: Role] }>();
const dialog = ref<HTMLDialogElement>();
const name = ref("");
const busy = ref(false);
const uid = `new-role-${Math.random().toString(36).slice(2, 8)}`;

function open() {
  name.value = props.suggest;
  dialog.value?.showModal();
}

async function create() {
  if (busy.value || !name.value.trim()) return;
  busy.value = true;
  try {
    const { role } = await api<{ role: Role }>(`/guilds/${props.d.guild.id}/roles`, { method: "POST", body: { name: name.value } });
    props.d.roles.push(role);
    props.d.roles.sort((a, b) => b.position - a.position);
    emit("created", role);
    toast(t.value.code.roleCreated(role.name));
    dialog.value?.close();
  } catch (err) {
    toastError(err);
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <button type="button" class="btn new-role" @click="open">{{ t.code.newRole }}</button>
  <dialog ref="dialog" class="role-dialog" :aria-labelledby="`${uid}-title`">
    <h1 :id="`${uid}-title`">{{ t.code.newRoleTitle }}</h1>
    <div class="field">
      <label :for="`${uid}-name`">{{ t.code.newRoleName }}</label>
      <!-- No inner <form>: this sits inside the button form. -->
      <input :id="`${uid}-name`" v-model="name" class="input" maxlength="100" autofocus @keydown.enter.prevent="create" />
      <p class="help">{{ t.code.newRoleHelp }}</p>
    </div>
    <div class="actions">
      <button type="button" class="btn" @click="dialog?.close()">{{ t.common.cancel }}</button>
      <button type="button" class="btn btn-primary" :disabled="busy || !name.trim()" @click="create">{{ busy ? "…" : t.code.newRoleCreate }}</button>
    </div>
  </dialog>
</template>

<style scoped>
.new-role {
  flex: none;
  min-height: 40px;
}
.role-dialog {
  width: min(420px, calc(100vw - 32px));
  padding: 22px;
  border: 1px solid var(--border);
  border-radius: var(--radius);
  background: var(--surface);
  color: var(--text);
  box-shadow: var(--shadow);
}
.role-dialog:modal {
  overscroll-behavior: contain;
}
.role-dialog::backdrop {
  background: rgba(0, 0, 0, 0.55);
  overflow: hidden;
  overscroll-behavior: contain;
}
h1 {
  margin: 0 0 14px;
  font-size: 1.15rem;
}
.actions {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
  margin-top: 18px;
}
</style>
