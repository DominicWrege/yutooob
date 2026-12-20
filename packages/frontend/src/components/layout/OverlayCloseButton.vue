<script setup lang="ts">
import { X } from "@lucide/vue";
import { useRouter } from "vue-router";
import { Button } from "@/components/ui/button";
import { leavePage } from "@/lib/navigation";

const router = useRouter();
</script>

<template>
  <Button
    variant="ghost"
    size="icon-lg"
    class="absolute right-3 top-3 z-20 rounded-full text-muted-foreground hover:text-foreground"
    aria-label="Close"
    @click="leavePage(router)"
  >
    <X class="size-5" />
  </Button>
</template>
