<script setup lang="ts">
import { ref, useTemplateRef, type HTMLAttributes } from "vue";
import { Upload } from "@lucide/vue";
import { Button, type ButtonVariants } from "@/components/ui/button";
import { useToast } from "@/composables/useToast";
import { type OpmlImportResult, useSubscriptionsStore } from "@/stores/subscriptions";

const props = withDefaults(
  defineProps<{
    label?: string;
    size?: ButtonVariants["size"];
    variant?: ButtonVariants["variant"];
    class?: HTMLAttributes["class"];
  }>(),
  { label: "Import OPML" },
);

const subscriptions = useSubscriptionsStore();
const toast = useToast();
const importing = ref(false);
const input = useTemplateRef<HTMLInputElement>("opmlInput");

/** Matches the backend's limit, so an oversized file fails before uploading. */
const MAX_OPML_BYTES = 1024 * 1024;

function importSummary(result: OpmlImportResult): string {
  const parts = [
    result.imported
      ? `Imported ${result.imported} channel${result.imported === 1 ? "" : "s"}`
      : "No new channels",
  ];
  if (result.skipped) parts.push(`${result.skipped} already subscribed`);
  if (result.invalid) parts.push(`${result.invalid} not a YouTube channel`);
  return parts.join(", ");
}

async function importOpml(event: Event): Promise<void> {
  const target = event.target as HTMLInputElement;
  const file = target.files?.[0];
  // Clearing the value lets the same file be picked again after a fix.
  target.value = "";
  if (!file) return;

  if (file.size > MAX_OPML_BYTES) {
    toast.show("OPML file is too large (max 1 MB)", "error");
    return;
  }

  importing.value = true;
  try {
    const result = await subscriptions.importOpml(await file.text());
    toast.show(importSummary(result));
  } catch (e: any) {
    toast.show(e?.message ?? "Could not import the OPML file", "error");
  } finally {
    importing.value = false;
  }
}
</script>

<template>
  <span class="contents">
    <input
      ref="opmlInput"
      type="file"
      accept=".opml,.xml,text/x-opml,application/xml,text/xml"
      class="hidden"
      @change="importOpml"
    />
    <Button
      :variant="variant"
      :size="size"
      :class="props.class"
      :disabled="importing"
      @click="input?.click()"
    >
      <Upload />
      {{ props.label }}
    </Button>
  </span>
</template>
