<script lang="ts">
  import Modal from "./Modal.svelte";
  import type { Priority } from "../lib/types";
  import { isComposing } from "../lib/shortcuts";
  import { closeModal, quickCapture, store, type CaptureTarget } from "../lib/stores/appState.svelte";

  let text = $state("");
  let asTask = $state(false);
  let priority = $state<Priority>("none");
  let target = $state<CaptureTarget>("today");

  const PRIOS: [Priority, string][] = [["p1", "P1"], ["p2", "P2"], ["p3", "P3"], ["none", "×"]];
  const isEditingToday = $derived(store.noteDate === store.today);
  const canChooseCurrent = $derived(!isEditingToday && !!store.note);
  const effectiveTarget = $derived<CaptureTarget>(canChooseCurrent ? target : "today");
  const targetLabel = $derived(effectiveTarget === "today" ? "Nhật ký hôm nay" : (store.note?.title ?? "Ghi chú đang mở"));

  async function submit() {
    if (!text.trim() || store.busy) return;
    const t = text;
    if (await quickCapture(t, asTask, asTask ? priority : "none", effectiveTarget)) closeModal();
  }

  function onKey(e: KeyboardEvent) {
    if (isComposing(e)) return;
    if (e.key === "Enter") {
      e.preventDefault();
      void submit();
    } else if (e.altKey && e.code === "KeyD" && canChooseCurrent) {
      e.preventDefault();
      target = target === "today" ? "current" : "today";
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
  <div class="modal-title">
    <span>Ghi nhanh</span>
    <span class="muted small">· {targetLabel}</span>
  </div>
  {#if canChooseCurrent && store.note}
    <div class="capture-dest" role="group" aria-label="Nơi lưu ghi nhanh">
      <span class="muted small">Lưu vào:</span>
      <button
        type="button"
        class="chip"
        aria-pressed={target === "today"}
        class:on={target === "today"}
        onclick={() => (target = "today")}
      >
        Hôm nay
      </button>
      <button
        type="button"
        class="chip dest-note"
        aria-pressed={target === "current"}
        class:on={target === "current"}
        title={store.note.title}
        onclick={() => (target = "current")}
      >
        {store.note.title}
      </button>
      <kbd title="Đổi nơi lưu">Alt+D</kbd>
    </div>
  {/if}
  <!-- svelte-ignore a11y_autofocus -->
  <input
    class="palette-input"
    placeholder={asTask ? "Tên công việc…" : "Ý tưởng hoặc ghi chú nhanh (kèm giờ HH:mm)…"}
    bind:value={text}
    onkeydown={onKey}
    autofocus
  />
  {#if store.actionError}<div role="alert" class="error">{store.actionError}</div>{/if}
  <div class="row">
    <label class="toggle"><input type="checkbox" bind:checked={asTask} /> Công việc <kbd>Alt+T</kbd></label>
    {#if asTask}
      <div class="chips">
        {#each PRIOS as [p, l] (p)}
          <button type="button" class="chip {p}" class:on={priority === p} onclick={() => (priority = p)}>{l}</button>
        {/each}
        <kbd>Alt+1/2/3/0</kbd>
      </div>
    {/if}
    <span class="spacer"></span>
    <button type="button" class="primary" onclick={submit} disabled={!text.trim() || store.busy}>
      Lưu vào {effectiveTarget === "today" ? "hôm nay" : "ghi chú này"} <kbd>Enter</kbd>
    </button>
  </div>
</Modal>
