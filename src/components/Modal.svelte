<script lang="ts">
  import type { Snippet } from "svelte";
  import { closeModal } from "../lib/stores/appState.svelte";

  let { label, children, wide = false, dismissible = true }: {
    label: string; children: Snippet; wide?: boolean; dismissible?: boolean;
  } = $props();
  let dlg: HTMLDialogElement;

  $effect(() => {
    dlg.showModal();
    return () => {
      if (dlg.open) dlg.close();
    };
  });

  function cancel(e: Event) {
    e.preventDefault();
    if (dismissible) closeModal();
  }
</script>

<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_noninteractive_element_interactions -->
<dialog
  bind:this={dlg}
  class="modal"
  class:wide
  aria-label={label}
  oncancel={cancel}
  onclick={(e) => {
    if (e.target === dlg) cancel(e);
  }}
>
  <div class="modal-body">
    {@render children()}
  </div>
</dialog>
