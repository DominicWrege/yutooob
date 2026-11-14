import { reactive } from "vue";

export type ToastVariant = "info" | "error";

export interface ToastItem {
  id: number;
  message: string;
  variant: ToastVariant;
}

const TOAST_TTL_MS = 5_000;

/**
 * A single toast queue for the whole app. Module scope keeps it shared without
 * pulling a toast library in; toasts are for failed actions, while page-level
 * load errors stay inline next to the content they belong to.
 */
const items = reactive<ToastItem[]>([]);
let nextId = 1;

function dismiss(id: number): void {
  const index = items.findIndex((item) => item.id === id);
  if (index >= 0) items.splice(index, 1);
}

function show(message: string, variant: ToastVariant = "info"): number {
  const id = nextId++;
  items.push({ id, message, variant });
  window.setTimeout(() => dismiss(id), TOAST_TTL_MS);
  return id;
}

export function useToast() {
  return { toasts: items, show, dismiss };
}
