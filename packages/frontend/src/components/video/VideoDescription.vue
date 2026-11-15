<script setup lang="ts">
import { computed, ref } from "vue";
import { ChevronDown, ChevronUp } from "@lucide/vue";
import { Button } from "@/components/ui/button";

const props = defineProps<{ description: string | null }>();

const expanded = ref(false);

/** Only offer the toggle when collapsing would actually hide something. */
const collapsible = computed(() => {
  const text = props.description ?? "";
  return text.length > 320 || text.split("\n").length > 3;
});

// YouTube descriptions are plain text with bare URLs. Split on them so they
// become real links without ever handing the text to `v-html`.
const URL_PATTERN = /(https?:\/\/[^\s<>"']+)/g;
const parts = computed(() =>
  (props.description ?? "").split(URL_PATTERN).map((text, index) => ({
    text,
    // `split` with a capture group puts the matches at the odd indices.
    href: index % 2 === 1 ? text : null,
  })),
);
</script>

<template>
  <div v-if="description" class="mt-4 rounded-lg bg-muted/50 p-3" data-testid="video-description">
    <p
      class="text-sm whitespace-pre-wrap break-words"
      :class="!expanded && collapsible ? 'line-clamp-3' : ''"
    >
      <template v-for="(part, index) in parts" :key="index">
        <a
          v-if="part.href"
          :href="part.href"
          target="_blank"
          rel="noopener noreferrer nofollow"
          class="text-primary hover:underline"
        >
          {{ part.text }}
        </a>
        <template v-else>{{ part.text }}</template>
      </template>
    </p>

    <Button
      v-if="collapsible"
      variant="ghost"
      size="sm"
      class="-mb-1 mt-1 h-7 px-1 text-xs text-muted-foreground"
      :aria-expanded="expanded"
      @click="expanded = !expanded"
    >
      {{ expanded ? "Show less" : "Show more" }}
      <ChevronUp v-if="expanded" :size="14" />
      <ChevronDown v-else :size="14" />
    </Button>
  </div>
</template>
