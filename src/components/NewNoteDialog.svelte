<script lang="ts">
  import Modal from "./Modal.svelte";
  import { isComposing } from "../lib/shortcuts";
  import { closeModal, createNote, store } from "../lib/stores/appState.svelte";

  let title = $state("");

  async function onKey(e: KeyboardEvent) {
    if (isComposing(e) || e.key !== "Enter") return;
    e.preventDefault();
    if (!title.trim()) return;
    const t = title.trim();
    if (await createNote(t)) closeModal();
  }
</script>

<Modal label="Ghi chú độc lập mới">
  <div class="modal-title">Ghi chú độc lập mới (notes/)</div>
  <!-- svelte-ignore a11y_autofocus -->
  <input class="palette-input" placeholder="Tiêu đề, vd: Ý tưởng kiến trúc" bind:value={title} onkeydown={onKey} autofocus />
  <div class="muted small">Enter để tạo · tên file được tạo tự động (không dấu)</div>
  {#if store.actionError}<div class="error">{store.actionError}</div>{/if}
  <button class="primary" disabled={!title.trim() || store.busy} onclick={async()=>{if(await createNote(title.trim())) closeModal()}}>Tạo ghi chú</button>
</Modal>
