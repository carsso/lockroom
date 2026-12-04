<script setup lang="ts">
import { computed } from "vue";
import { discordText, lang as uiLang, type Lang } from "../i18n";

const props = defineProps<{ title: string; caseSensitive: boolean; lang?: Lang }>();
const dt = computed(() => discordText(props.lang ?? uiLang.value));
</script>

<template>
  <div class="modal">
    <div class="modal-head">
      <span>{{ title }}</span><span class="x" aria-hidden="true">✕</span>
    </div>
    <div class="modal-body">
      <div>
        <div class="label">{{ dt.code }} <span class="req">*</span></div>
        <div class="desc">{{ caseSensitive ? dt.caseOn : dt.caseOff }}</div>
      </div>
      <div class="fake-input">••••••</div>
    </div>
    <div class="modal-foot"><span class="cancel">{{ dt.cancel }}</span><span class="submit">{{ dt.submit }}</span></div>
  </div>
</template>

<style scoped>
.modal {
  max-width: 440px;
  border-radius: 12px;
  overflow: hidden;
  background: #313338;
  color: #dbdee1;
  font-family: "gg sans", "Noto Sans", "Helvetica Neue", Helvetica, Arial, sans-serif;
  font-size: 14px;
  box-shadow: 0 16px 40px -18px rgba(0, 0, 0, 0.7);
}
.modal-head {
  display: flex;
  justify-content: space-between;
  padding: 18px 18px 6px;
  font-size: 19px;
  font-weight: 700;
  color: #f2f3f5;
}
.x {
  color: #b5bac1;
  font-size: 15px;
}
.modal-body {
  display: grid;
  gap: 10px;
  padding: 10px 18px 20px;
}
.label {
  font-weight: 600;
  color: #f2f3f5;
}
.req {
  color: #f23f42;
}
.desc {
  font-size: 13px;
  color: #b5bac1;
}
.fake-input {
  padding: 10px;
  border-radius: 8px;
  background: #1e1f22;
  color: #6d6f78;
  letter-spacing: 0.15em;
}
.modal-foot {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
  padding: 14px 18px;
  background: #2b2d31;
}
.cancel,
.submit {
  padding: 8px 16px;
  border-radius: 8px;
  font-weight: 500;
}
.submit {
  background: #5865f2;
  color: #fff;
}
</style>
