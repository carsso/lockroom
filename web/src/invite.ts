import { onBeforeUnmount, onMounted } from "vue";

/** Invite links open in a new tab; reload once the user comes back to this one. */
export function reloadOnReturn(reload: () => unknown) {
  let pending = false;
  const back = () => {
    if (!pending || document.visibilityState !== "visible") return;
    pending = false;
    reload();
  };
  onMounted(() => {
    window.addEventListener("focus", back);
    document.addEventListener("visibilitychange", back);
  });
  onBeforeUnmount(() => {
    window.removeEventListener("focus", back);
    document.removeEventListener("visibilitychange", back);
  });
  return () => (pending = true);
}
