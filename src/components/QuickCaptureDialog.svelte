<script lang="ts">
  import Modal from "./Modal.svelte";
  import type { Priority } from "../lib/types";
  import { isComposing } from "../lib/shortcuts";
  import { closeModal, quickCapture, store } from "../lib/stores/appState.svelte";

  let text = $state("");
  let asTask = $state(false);
  let priority = $state<Priority>("none");
  const PRIOS: [Priority, string][] = [["p1", "P1"], ["p2", "P2"], ["p3", "P3"], ["none", "×"]];

  async function submit() {
    if (!text.trim()) return;
    const t = text;
    if (await quickCapture(t, asTask, asTask ? priority : "none")) closeModal();
  }

  function onKey(e: KeyboardEvent) {
    if (isComposing(e)) return;
    if (e.key === "Enter") {
      e.preventDefault();
      submit();
    } else if (e.altKey && e.code === "KeyT") {
      e.preventDefault();
      asTask = !asTask;
    } else if (e.altKey && /^Digit[0-3]$/.test(e.code)) {
      e.preventDefault();
      const n = e.code.slice(5);
      priority = n === "0" ? "none" : (("p" + n) as Priority);
      if (n !== "0") asTask = true;
    }
  }
</script>

<Modal label="Ghi chú nhanh">
  <div class="modal-title">Ghi nhanh · {store.note?.title}</div>
  <!-- svelte-ignore a11y_autofocus -->
  <input class="palette-input" placeholder={asTask ? "Tên công việc…" : "Ghi chú (sẽ kèm giờ HH:mm)…"} bind:value={text} onkeydown={onKey} autofocus />
  {#if store.actionError}<div role="alert" class="error">{store.actionError}</div>{/if}
  <div class="row">
    <label class="toggle"><input type="checkbox" bind:checked={asTask} /> Công việc <kbd>Alt+T</kbd></label>
    {#if asTask}
      <div class="chips">
        {#each PRIOS as [p, l] (p)}
          <button class="chip {p}" class:on={priority === p} onclick={() => (priority = p)}>{l}</button>
        {/each}
        <kbd>Alt+1/2/3/0</kbd>
      </div>
    {/if}
    <span class="spacer"></span>
    <button class="primary" onclick={submit} disabled={!text.trim()}>Ghi <kbd>Enter</kbd></button>
  </div>
</Modal>
