<script setup lang="ts">
import { onBeforeUnmount, ref, watch } from "vue";
import { useRouter } from "vue-router";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Search } from "@lucide/vue";
import { useYouTube } from "@/composables/useYouTube";

const router = useRouter();
const { getSearchSuggestions } = useYouTube();
const query = ref("");
const suggestions = ref<string[]>([]);
const suggestionsOpen = ref(false);
const activeSuggestion = ref(-1);
const searchFocused = ref(false);
const suggestionsId = "search-suggestions";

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

onBeforeUnmount(cancelSuggestionRequest);
</script>

<template>
  <form class="relative flex gap-0" @submit.prevent="handleSearch">
    <Input
      v-model="query"
      placeholder="Search"
      class="rounded-r-none border-r-0"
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
    <Button type="submit" variant="secondary" class="rounded-l-none" size="icon">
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
