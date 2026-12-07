<script lang="ts">
  import Modal from "./Modal.svelte";
  import { api, errorText } from "../lib/ipc";
  import type { SearchHit } from "../lib/types";
  import { isComposing } from "../lib/shortcuts";
  import { closeModal, openNote } from "../lib/stores/appState.svelte";

  let q = $state("");
  let hits = $state<SearchHit[]>([]);
  let sel = $state(0);
  let busy = $state(false);
  let err = $state<string | null>(null);
  let ms = $state(0);
  let listEl: HTMLUListElement;
  let seq = 0;

  $effect(() => {
    const query = q.trim();
    const my = ++seq;
    if (!query) {
      hits = [];
      return;
    }
    const timer = setTimeout(async () => {
      busy = true;
      const t0 = performance.now();
      try {
        const r = await api.searchVault(query, 50);
        if (my === seq) {
          hits = r;
          sel = 0;
          err = null;
          ms = Math.round(performance.now() - t0);
        }
      } catch (e) {
        err = errorText(e);
      } finally {
        busy = false;
      }
    }, 120);
    return () => clearTimeout(timer);
  });

  $effect(() => {
    void sel;
    listEl?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: "nearest" });
  });

  function open(h: SearchHit | undefined) {
    if (!h) return;
    closeModal();
    void openNote(h.fileKey, h.lineIndex);
  }

  function onKey(e: KeyboardEvent) {
    if (isComposing(e)) return;
    if (e.key === "ArrowDown") { e.preventDefault(); sel = Math.min(sel + 1, hits.length - 1); }
    else if (e.key === "ArrowUp") { e.preventDefault(); sel = Math.max(sel - 1, 0); }
    else if (e.key === "Enter") { e.preventDefault(); open(hits[sel]); }
  }
</script>

<Modal label="Tìm kiếm toàn Vault" wide>
  <!-- svelte-ignore a11y_autofocus -->
  <input class="palette-input" placeholder="Tìm trong mọi file .md (không phân biệt dấu)…" bind:value={q} onkeydown={onKey} autofocus />
  <div class="muted small">
    {#if err}<span class="error">{err}</span>{:else if busy}Đang tìm…{:else if q.trim()}{hits.length} kết quả · {ms} ms{:else}Enter để mở file tại dòng khớp{/if}
  </div>
  <ul class="results" role="listbox" bind:this={listEl}>
    {#each hits as h, i (h.fileKey + ":" + h.lineIndex)}
      <li role="option" aria-selected={i === sel} class:sel={i === sel} onmousemove={() => (sel = i)} onclick={() => open(h)} onkeydown={() => {}}>
        <span class="hit-line">{h.linePreview}</span>
        <kbd>{h.fileKey}:{h.lineIndex + 1}</kbd>
      </li>
    {/each}
  </ul>
</Modal>
