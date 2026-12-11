import { reactive } from "vue";

export type ToastKind = "success" | "error" | "warn" | "info";

export interface ToastItem {
  id: number;
  kind: ToastKind;
  title: string;
  text?: string;
}

let seed = 0;
const toasts = reactive<ToastItem[]>([]);

export function pushToast(kind: ToastKind, title: string, text?: string): void {
  const id = (seed += 1);
  toasts.push({ id, kind, title, text });
  const duration = kind === "error" ? 6000 : kind === "warn" ? 5000 : 3200;
  window.setTimeout(() => dismissToast(id), duration);
}

export function dismissToast(id: number): void {
  const index = toasts.findIndex((item) => item.id === id);
  if (index >= 0) toasts.splice(index, 1);
}

export function useToasts() {
  return { toasts, pushToast, dismissToast };
}
