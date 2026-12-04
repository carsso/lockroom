import { reactive } from "vue";

export interface ToastLink {
  url: string;
  label: string;
}

export const toasts = reactive<{ id: number; kind: "success" | "error"; text: string; link?: ToastLink }[]>([]);
let next = 1;

export function toast(text: string, kind: "success" | "error" = "success", link?: ToastLink): void {
  const id = next++;
  toasts.push({ id, kind, text, link });
  setTimeout(() => {
    const i = toasts.findIndex((t) => t.id === id);
    if (i >= 0) toasts.splice(i, 1);
  }, link ? 12000 : kind === "error" ? 6000 : 3500);
}

export function toastError(err: unknown): void {
  const fix = err && typeof err === "object" && "fix" in err ? (err.fix as ToastLink | undefined) : undefined;
  toast(err instanceof Error ? err.message : String(err), "error", fix);
}
