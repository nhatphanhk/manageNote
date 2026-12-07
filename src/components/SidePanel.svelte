<script lang="ts">
  import CalendarBox from "./CalendarBox.svelte";
  import TaskPanel from "./TaskPanel.svelte";
  import { openModal, openNote, store } from "../lib/stores/appState.svelte";

  const standalone = $derived(store.notes.filter((k) => k.startsWith((store.config?.vault.notes_folder ?? "notes") + "/")));
  const name = (k: string) => k.split("/").pop()!.replace(/\.md$/, "");
</script>

<aside class="side" aria-label="Side Panel">
  <CalendarBox />
  <div class="notes-strip" aria-label="Ghi chú độc lập">
    <span class="muted">Notes:</span>
    {#each standalone as k (k)}
      <button class="chip" class:on={store.note?.fileKey === k} title={k} onclick={() => openNote(k)}>{name(k)}</button>
    {/each}
    <button class="chip add" title="Ghi chú mới (Ctrl+N)" onclick={() => openModal("newNote")}>+ Mới</button>
  </div>
  <TaskPanel />
</aside>
