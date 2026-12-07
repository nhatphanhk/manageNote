<script lang="ts">
  import { open } from "@tauri-apps/plugin-dialog";
  import Modal from "./Modal.svelte";
  import { errorText } from "../lib/ipc";
  import type { AppConfig } from "../lib/types";
  import { closeModal, saveSettings, store } from "../lib/stores/appState.svelte";

  let cfg = $state<AppConfig>($state.snapshot(store.config!) as AppConfig);
  let picking = $state(false);
  let saving = $state(false);
  let error = $state("");

  async function chooseFolder() {
    picking = true;
    error = "";
    try {
      const folder = await open({
        title: "Chọn thư mục lưu ghi chú",
        directory: true,
        defaultPath: store.config?.vault.path || undefined,
      });
      if (folder !== null) cfg.vault.path = folder;
    } catch (e) {
      error = errorText(e);
    } finally {
      picking = false;
    }
  }

  async function save(e: Event) {
    e.preventDefault();
    if (picking || saving) return;
    saving = true;
    error = "";
    try {
      await saveSettings($state.snapshot(cfg) as AppConfig);
      if (store.modal === "settings") closeModal();
    } catch (e) {
      error = errorText(e);
    } finally {
      saving = false;
    }
  }
</script>

<Modal label="Cài đặt" wide dismissible={!saving && !picking}>
  <form class="settings" onsubmit={save}>
    <div class="modal-title">Cài đặt</div>
    <fieldset>
      <legend>Vault</legend>
      <div class="vault-folder">
        <label>Thư mục lưu ghi chú <input bind:value={cfg.vault.path} disabled={store.isBrowserMock || saving || picking} /></label>
        {#if !store.isBrowserMock}
          <button type="button" onclick={chooseFolder} disabled={saving || picking}>Chọn thư mục</button>
        {/if}
      </div>
      {#if !store.isBrowserMock && cfg.vault.path.trim() && cfg.vault.path.trim() !== store.config?.vault.path}
        <small>Ghi chú cũ vẫn ở thư mục trước. Hãy chọn lại thư mục đó nếu muốn mở chúng.</small>
      {/if}
      <label>Thư mục Daily <input bind:value={cfg.vault.daily_folder} /></label>
      <label>Thư mục Notes <input bind:value={cfg.vault.notes_folder} /></label>
    </fieldset>
    <fieldset>
      <legend>Trình soạn thảo</legend>
      <label>Autosave debounce (ms) <input type="number" min="100" max="5000" bind:value={cfg.editor.autosave_debounce_ms} /></label>
      <label>Cỡ chữ <input type="number" min="9" max="32" bind:value={cfg.editor.font_size} /></label>
      <label>Tab size <input type="number" min="1" max="8" bind:value={cfg.editor.tab_size} /></label>
      <label class="toggle"><input type="checkbox" bind:checked={cfg.editor.show_line_numbers} /> Hiện số dòng</label>
    </fieldset>
    <fieldset>
      <legend>Hành vi & Giao diện</legend>
      <label>Giao diện
        <select bind:value={cfg.ui.theme}>
          <option value="system">Theo hệ thống</option>
          <option value="light">Sáng</option>
          <option value="dark">Tối</option>
        </select>
      </label>
      <label>Global hotkey Quick Capture <input bind:value={cfg.behavior.global_quick_capture_hotkey} placeholder="Ctrl+Alt+N" /></label>
      <label class="toggle"><input type="checkbox" bind:checked={cfg.behavior.close_to_tray} /> Đóng cửa sổ = thu xuống System Tray</label>
      <label class="toggle"><input type="checkbox" bind:checked={cfg.behavior.auto_open_today} /> Tự tạo Daily Note hôm nay khi mở</label>
      <label class="toggle"><input type="checkbox" bind:checked={cfg.behavior.prompt_carry_over_on_launch} /> Nhắc Carry-over khi khởi động</label>
    </fieldset>
    {#if error}<p role="alert">{error}</p>{/if}
    <div class="row">
      <span class="spacer"></span>
      <button type="button" onclick={closeModal} disabled={saving || picking}>Hủy</button>
      <button type="submit" class="primary" disabled={picking || saving}>{saving ? "Đang lưu…" : "Lưu"}</button>
    </div>
  </form>
</Modal>

<style>
  .vault-folder { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
  .vault-folder label { flex: 1 1 360px; min-width: 0; }
  .vault-folder input { min-width: 0; }
</style>
