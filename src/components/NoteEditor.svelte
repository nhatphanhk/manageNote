<script lang="ts">
  import { onMount } from "svelte";
  import { NoteEditorController, type SelectionBarState, type SlashMenuState } from "../lib/editor";
  import FloatingFormatBar from "./FloatingFormatBar.svelte";
  import SlashMenu from "./SlashMenu.svelte";
  import { flushSave, onEditorChange, registerEditor, store } from "../lib/stores/appState.svelte";

  let host: HTMLDivElement;
  let selectionBar = $state<SelectionBarState | null>(null);
  let slashMenu = $state<SlashMenuState | null>(null);
  let controller: NoteEditorController | null = null;

  onMount(() => {
    const cfg = store.config?.editor;
    const ed = new NoteEditorController(
      host,
      {
        onChange: onEditorChange,
        onCursor: (line, col) => (store.cursor = { line, col }),
        onSaveNow: () => void flushSave(),
        onSelectionBar: (s) => (selectionBar = s),
        onSlashMenu: (s) => (slashMenu = s),
      },
      {
        fontSize: cfg?.font_size ?? 15,
        tabSize: cfg?.tab_size ?? 2,
        lineNumbers: cfg?.show_line_numbers ?? false,
        visualMode: !store.rawMode,
      },
    );
    controller = ed;
    registerEditor(ed);
    return () => {
      controller = null;
      registerEditor(null);
      ed.destroy();
    };
  });

  $effect(() => {
    controller?.setVisualMode(!store.rawMode);
  });
</script>

<div class="editor-wrap" class:raw-mode={store.rawMode}>
  <div class="editor-host" bind:this={host}></div>
  {#if selectionBar && !store.modal}
    <FloatingFormatBar bar={selectionBar} onFormat={(fmt) => controller?.toggleFormat(fmt)} />
  {/if}
  {#if slashMenu && !store.modal}
    <SlashMenu
      menu={slashMenu}
      onSelect={(id) => controller?.applySlashItem(id)}
      onHover={(i) => controller?.selectSlashIndex(i)}
    />
  {/if}
</div>
