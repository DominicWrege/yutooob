<script setup lang="ts">
import { X } from "@lucide/vue";
import { useToast, type ToastItem } from "@/composables/useToast";

const { toasts, dismiss } = useToast();

/** Run an action (e.g. undo a skip), then close its toast. */
function runAction(toast: ToastItem): void {
  toast.action?.run();
  dismiss(toast.id);
}
</script>

<template>
  <div
    class="pointer-events-none fixed bottom-4 right-4 z-50 flex w-80 max-w-[calc(100vw-2rem)] flex-col gap-2"
    role="status"
    aria-live="polite"
  >
    <TransitionGroup
      enter-active-class="transition duration-150 ease-out"
      enter-from-class="translate-y-2 opacity-0"
      leave-active-class="transition duration-150 ease-in"
      leave-to-class="opacity-0"
    >
      <div
        v-for="toast in toasts"
        :key="toast.id"
        :class="[
          'pointer-events-auto flex items-start gap-2 rounded-lg border p-3 text-sm shadow-lg',
          toast.variant === 'error'
            ? 'border-destructive/40 bg-destructive/10 text-destructive'
            : 'border-border bg-background text-foreground',
        ]"
      >
        <span class="flex-1 break-words">{{ toast.message }}</span>
        <button
          v-if="toast.action"
          type="button"
          class="shrink-0 rounded px-1.5 py-0.5 text-xs font-medium hover:bg-foreground/10"
          @click="runAction(toast)"
        >
          {{ toast.action.label }}
        </button>
        <button
          type="button"
          class="shrink-0 rounded p-0.5 hover:bg-foreground/10"
          aria-label="Dismiss notification"
          @click="dismiss(toast.id)"
        >
          <X :size="14" />
        </button>
      </div>
    </TransitionGroup>
  </div>
</template>
