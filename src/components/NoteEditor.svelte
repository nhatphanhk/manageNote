<script lang="ts">
  import { onMount } from "svelte";
  import { NoteEditorController } from "../lib/editor";
  import { flushSave, onEditorChange, registerEditor, store } from "../lib/stores/appState.svelte";

  let host: HTMLDivElement;

  onMount(() => {
    const cfg = store.config?.editor;
    const ed = new NoteEditorController(
      host,
      {
        onChange: onEditorChange,
        onCursor: (line, col) => (store.cursor = { line, col }),
        onSaveNow: () => void flushSave(),
      },
      { fontSize: cfg?.font_size ?? 14, tabSize: cfg?.tab_size ?? 2, lineNumbers: cfg?.show_line_numbers ?? false },
    );
    registerEditor(ed);
    return () => {
      registerEditor(null);
      ed.destroy();
    };
  });
</script>

<div class="editor-wrap" class:split={store.previewOpen}>
  <div class="editor-host" bind:this={host}></div>
  {#if store.previewOpen}
    <article class="preview" aria-label="Xem trước Markdown">
      {@html store.previewHtml}
    </article>
  {/if}
</div>
