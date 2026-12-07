<script lang="ts">
  import Modal from "./Modal.svelte";
  import { parseDateQuery, weekdayVi } from "../lib/dates";
  import { isComposing } from "../lib/shortcuts";
  import { closeModal, openDaily, store } from "../lib/stores/appState.svelte";

  let q = $state("");
  const base = store.noteDate ?? store.today;
  const target = $derived(parseDateQuery(q, base));

  function onKey(e: KeyboardEvent) {
    if (isComposing(e) || e.key !== "Enter") return;
    e.preventDefault();
    if (!target) return;
    const d = target;
    closeModal();
    void openDaily(d);
  }
</script>

<Modal label="Nhảy tới ngày">
  <div class="modal-title">Nhảy tới ngày</div>
  <!-- svelte-ignore a11y_autofocus -->
  <input class="palette-input" placeholder="2026-12-05 · 12-05 · 5/12 · hôm qua · -3 · +2" bind:value={q} onkeydown={onKey} autofocus />
  <div class="muted small">
    {#if target}→ {target} — {weekdayVi(target)}{:else if q.trim()}Không hiểu ngày này{:else}Tương đối so với {base}{/if}
  </div>
</Modal>
