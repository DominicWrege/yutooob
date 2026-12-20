<script setup lang="ts">
import { onBeforeUnmount, ref, useTemplateRef, watch } from "vue";
import { useRouter } from "vue-router";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Search, X } from "@lucide/vue";
import { useYouTube } from "@/composables/useYouTube";

const router = useRouter();
const { getSearchSuggestions } = useYouTube();
const query = ref("");
const suggestions = ref<string[]>([]);
const suggestionsOpen = ref(false);
const activeSuggestion = ref(-1);
const searchFocused = ref(false);
const suggestionsId = "search-suggestions";
const form = useTemplateRef<HTMLFormElement>("form");

let suggestionTimer: ReturnType<typeof setTimeout> | null = null;
let suggestionToken = 0;
let suppressNextSuggestion = false;

function cancelSuggestionRequest(): void {
  if (suggestionTimer !== null) {
    clearTimeout(suggestionTimer);
    suggestionTimer = null;
  }
  suggestionToken += 1;
}

function closeSuggestions(): void {
  suggestionsOpen.value = false;
  activeSuggestion.value = -1;
}

async function loadSuggestions(text: string, token: number): Promise<void> {
  try {
    const list = await getSearchSuggestions(text);
    if (token !== suggestionToken || query.value.trim() !== text) return;
    suggestions.value = list;
    activeSuggestion.value = -1;
    suggestionsOpen.value = searchFocused.value && list.length > 0;
  } catch {
    if (token !== suggestionToken) return;
    suggestions.value = [];
    closeSuggestions();
  }
}

watch(query, (value) => {
  if (suppressNextSuggestion) {
    suppressNextSuggestion = false;
    return;
  }

  cancelSuggestionRequest();
  const text = value.trim();
  if (!text) {
    suggestions.value = [];
    closeSuggestions();
    return;
  }

  const token = suggestionToken;
  suggestionTimer = setTimeout(() => {
    suggestionTimer = null;
    void loadSuggestions(text, token);
  }, 150);
});

function onSearchFocus(): void {
  searchFocused.value = true;
  if (suggestions.value.length > 0 && query.value.trim()) suggestionsOpen.value = true;
}

function onSearchBlur(): void {
  searchFocused.value = false;
  closeSuggestions();
}

function selectSuggestion(suggestion: string): void {
  cancelSuggestionRequest();
  closeSuggestions();
  suggestions.value = [];
  if (query.value !== suggestion) {
    suppressNextSuggestion = true;
    query.value = suggestion;
  }
  void router.push({ name: "search", query: { q: suggestion } });
}

function onSearchKeydown(event: KeyboardEvent): void {
  if (event.key === "ArrowDown") {
    if (suggestions.value.length === 0) return;
    event.preventDefault();
    suggestionsOpen.value = true;
    activeSuggestion.value = (activeSuggestion.value + 1) % suggestions.value.length;
    return;
  }
  if (event.key === "ArrowUp") {
    if (suggestions.value.length === 0) return;
    event.preventDefault();
    suggestionsOpen.value = true;
    activeSuggestion.value =
      activeSuggestion.value <= 0 ? suggestions.value.length - 1 : activeSuggestion.value - 1;
    return;
  }
  if (event.key === "Escape" && suggestionsOpen.value) {
    event.preventDefault();
    closeSuggestions();
    return;
  }
  if (
    event.key === "Enter" &&
    suggestionsOpen.value &&
    activeSuggestion.value >= 0 &&
    suggestions.value[activeSuggestion.value]
  ) {
    event.preventDefault();
    selectSuggestion(suggestions.value[activeSuggestion.value]!);
  }
}

function handleSearch(): void {
  const text = query.value.trim();
  if (text) {
    cancelSuggestionRequest();
    closeSuggestions();
    void router.push({ name: "search", query: { q: text } });
  }
}

function clearSearch(): void {
  cancelSuggestionRequest();
  query.value = "";
  suggestions.value = [];
  closeSuggestions();
  form.value?.querySelector<HTMLInputElement>("input")?.focus();
}

onBeforeUnmount(cancelSuggestionRequest);
</script>

<template>
  <form
    ref="form"
    class="relative flex rounded-lg border border-input dark:bg-input/30 motion-safe:transition-colors focus-within:border-foreground/50 dark:focus-within:border-ring dark:focus-within:ring-1 dark:focus-within:ring-ring"
    @submit.prevent="handleSearch"
  >
    <div class="relative min-w-0 flex-1">
      <Input
        v-model="query"
        placeholder="Search"
        class="rounded-r-none border-0 bg-transparent pr-9 shadow-none focus-visible:shadow-none dark:bg-transparent"
        aria-autocomplete="list"
        :aria-expanded="suggestionsOpen"
        :aria-controls="suggestionsOpen ? suggestionsId : undefined"
        :aria-activedescendant="
          activeSuggestion >= 0 ? `${suggestionsId}-${activeSuggestion}` : undefined
        "
        @focus="onSearchFocus"
        @blur="onSearchBlur"
        @keydown="onSearchKeydown"
      />
      <button
        v-if="query"
        type="button"
        class="absolute top-1/2 right-1 flex size-7 -translate-y-1/2 items-center justify-center rounded-full text-muted-foreground outline-hidden hover:bg-accent hover:text-foreground focus-visible:bg-foreground/15 focus-visible:text-foreground"
        aria-label="Clear search"
        @mousedown.prevent
        @click="clearSearch"
      >
        <X :size="16" />
      </button>
    </div>
    <Button
      type="submit"
      variant="secondary"
      class="rounded-l-none rounded-r-[calc(var(--radius-lg)-1px)] border-0 focus-visible:shadow-none"
      size="icon"
    >
      <Search :size="18" />
    </Button>
    <ul
      v-if="suggestionsOpen"
      :id="suggestionsId"
      role="listbox"
      class="absolute left-0 right-0 top-full z-50 mt-1 max-h-72 overflow-y-auto rounded-md border bg-popover p-1 text-popover-foreground shadow-md"
      @mousedown.prevent
    >
      <li
        v-for="(suggestion, index) in suggestions"
        :id="`${suggestionsId}-${index}`"
        :key="suggestion"
        role="option"
        :aria-selected="index === activeSuggestion"
        class="cursor-pointer rounded px-2 py-1.5 text-sm"
        :class="index === activeSuggestion ? 'bg-accent text-accent-foreground' : 'hover:bg-accent'"
        @click="selectSuggestion(suggestion)"
        @mouseenter="activeSuggestion = index"
      >
        {{ suggestion }}
      </li>
    </ul>
  </form>
</template>
