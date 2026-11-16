import { reactive } from "vue";

export type ToastVariant = "info" | "error";

/** A button inside a toast, e.g. "Undo" after a SponsorBlock skip. */
export interface ToastAction {
  label: string;
  run: () => void;
}

export interface ToastItem {
  id: number;
  message: string;
  variant: ToastVariant;
  action?: ToastAction;
}

export interface ToastOptions {
  /** Overrides the default lifetime. Action toasts need time to be clicked. */
  durationMs?: number;
  action?: ToastAction;
}

const TOAST_TTL_MS = 5_000;
/** Long enough to notice the toast and reach for "Undo". */
const ACTION_TOAST_TTL_MS = 10_000;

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

function show(message: string, variant: ToastVariant = "info", options: ToastOptions = {}): number {
  const id = nextId++;
  items.push({ id, message, variant, action: options.action });
  const ttl = options.durationMs ?? (options.action ? ACTION_TOAST_TTL_MS : TOAST_TTL_MS);
  window.setTimeout(() => dismiss(id), ttl);
  return id;
}

export function useToast() {
  return { toasts: items, show, dismiss };
}
