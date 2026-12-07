<script lang="ts">
  import Modal from "./Modal.svelte";
  import { SHORTCUT_GROUPS } from "../lib/shortcuts";
  import { closeModal } from "../lib/stores/appState.svelte";
</script>

<Modal label="Bảng tra cứu phím tắt" wide>
  <!-- svelte-ignore a11y_autofocus -->
  <div class="modal-title">Phím tắt <span class="spacer"></span><button class="icon" onclick={closeModal} autofocus>✕</button></div>
  <div class="help-grid">
    {#each SHORTCUT_GROUPS as g (g.title)}
      <section>
        <h3>{g.title}</h3>
        <table>
          <tbody>
            {#each g.items as [k, label] (k)}
              <tr><td><kbd>{k}</kbd></td><td>{label}</td></tr>
            {/each}
          </tbody>
        </table>
      </section>
    {/each}
  </div>
</Modal>
