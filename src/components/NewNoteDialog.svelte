<script lang="ts">
  import Modal from "./Modal.svelte";
  import { isComposing } from "../lib/shortcuts";
  import { closeModal, createNote } from "../lib/stores/appState.svelte";

  let title = $state("");

  function onKey(e: KeyboardEvent) {
    if (isComposing(e) || e.key !== "Enter") return;
    e.preventDefault();
    if (!title.trim()) return;
    const t = title.trim();
    closeModal();
    void createNote(t);
  }
</script>

<Modal label="Ghi chú độc lập mới">
  <div class="modal-title">Ghi chú độc lập mới (notes/)</div>
  <!-- svelte-ignore a11y_autofocus -->
  <input class="palette-input" placeholder="Tiêu đề, vd: Ý tưởng kiến trúc" bind:value={title} onkeydown={onKey} autofocus />
  <div class="muted small">Enter để tạo · tên file được tạo tự động (không dấu)</div>
</Modal>
