<script lang="ts">
  import Modal from "./Modal.svelte";
  import type { AppConfig } from "../lib/types";
  import { closeModal, saveSettings, store } from "../lib/stores/appState.svelte";

  let cfg = $state<AppConfig>($state.snapshot(store.config!) as AppConfig);

  function save(e: Event) {
    e.preventDefault();
    const snapshot = $state.snapshot(cfg) as AppConfig;
    closeModal();
    void saveSettings(snapshot);
  }
</script>

<Modal label="Cài đặt" wide>
  <form class="settings" onsubmit={save}>
    <div class="modal-title">Cài đặt</div>
    <fieldset>
      <legend>Vault</legend>
      <label>Thư mục Vault <input bind:value={cfg.vault.path} disabled={store.isBrowserMock} /></label>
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
    <div class="row">
      <span class="spacer"></span>
      <button type="button" onclick={closeModal}>Hủy</button>
      <button type="submit" class="primary">Lưu</button>
    </div>
  </form>
</Modal>
