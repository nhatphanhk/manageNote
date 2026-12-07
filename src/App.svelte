<script lang="ts">
  import { onMount } from "svelte";
  import NoteEditor from "./components/NoteEditor.svelte";
  import SidePanel from "./components/SidePanel.svelte";
  import CommandPalette from "./components/CommandPalette.svelte";
  import QuickCaptureDialog from "./components/QuickCaptureDialog.svelte";
  import SearchDialog from "./components/SearchDialog.svelte";
  import JumpDateDialog from "./components/JumpDateDialog.svelte";
  import NewNoteDialog from "./components/NewNoteDialog.svelte";
  import ShortcutsHelp from "./components/ShortcutsHelp.svelte";
  import SettingsDialog from "./components/SettingsDialog.svelte";
  import { commandForCombo } from "./lib/commands";
  import { comboFromEvent, isComposing } from "./lib/shortcuts";
  import {
    focusEditor, getEditor, goToday, init, openModal, shiftDay, store, toggleSidePanel, togglePreview,
  } from "./lib/stores/appState.svelte";

  onMount(() => {
    void init();
  });

  /** Bộ định tuyến phím tắt toàn cục (capture phase, IME-safe). */
  function onGlobalKey(e: KeyboardEvent) {
    if (isComposing(e)) return;
    if (store.modal) return; // modal tự xử lý phím của nó (Esc = đóng)
    if (e.key === "Escape") {
      const inEditor = (e.target as HTMLElement | null)?.closest?.(".cm-editor");
      if (!inEditor) {
        e.preventDefault();
        focusEditor();
      }
      return;
    }
    const cmd = commandForCombo(comboFromEvent(e));
    if (!cmd) return;
    e.preventDefault();
    e.stopPropagation();
    void cmd.run();
  }

  const saveState = $derived(
    store.saveError ? "⚠ Lỗi lưu" : store.saving ? "◌ Đang lưu…" : store.dirty ? "○ Chưa lưu" : store.note?.exists ? "● Đã lưu" : "○ Chưa tạo file",
  );
  const isToday = $derived(store.noteDate === store.today);
  const keepFocus = (e: MouseEvent) => e.preventDefault();
</script>

<svelte:window onkeydowncapture={onGlobalKey} />

<div class="app" style="--side-w: {store.config?.ui.side_panel_width ?? 372}px">
  <header class="topbar">
    <span class="brand">manageNote</span>
    <button class="icon" title="Ngày trước (Alt+←)" onclick={() => shiftDay(-1)}>◀</button>
    <button title="Hôm nay (Ctrl+T)" class:on={isToday} onclick={goToday}>Hôm nay</button>
    <button class="icon" title="Ngày sau (Alt+→)" onclick={() => shiftDay(1)}>▶</button>
    <span class="filekey" title={store.note?.fileKey}>{store.note?.fileKey ?? ""}</span>
    <span class="spacer"></span>
    <button class="search-btn" onclick={() => openModal("palette")}>Tìm lệnh <kbd>Ctrl+K</kbd></button>
    <button onclick={() => openModal("capture")} title="Ctrl+Shift+N">+ Ghi nhanh</button>
    <button class="icon" title="Ẩn / hiện Lịch & Tasks (Ctrl+B)" class:on={store.sidePanelOpen} onclick={toggleSidePanel}>▥</button>
    <button class="icon" title="Cài đặt (Ctrl+,)" onclick={() => openModal("settings")}>⚙</button>
  </header>

  <div class="main" class:no-side={!store.sidePanelOpen}>
    <section class="pane-editor">
      <div class="note-head">
        <div class="note-title">
          <strong>{store.note?.title ?? "…"}</strong>
          {#if isToday}<span class="pill">Hôm nay</span>{/if}
          <span class="save-state" class:warn={!!store.saveError}>{saveState}</span>
        </div>
        <div class="toolbar">
          <button onmousedown={keepFocus} onclick={() => getEditor()?.toggleTask()} title="Hoàn thành / mở lại task (Ctrl+Enter)">✓ Task</button>
          <span class="seg">
            <button class="p1" onmousedown={keepFocus} onclick={() => getEditor()?.setPriority("p1")} title="Alt+1">!P1</button>
            <button class="p2" onmousedown={keepFocus} onclick={() => getEditor()?.setPriority("p2")} title="Alt+2">!P2</button>
            <button class="p3" onmousedown={keepFocus} onclick={() => getEditor()?.setPriority("p3")} title="Alt+3">!P3</button>
            <button onmousedown={keepFocus} onclick={() => getEditor()?.setPriority("none")} title="Xóa ưu tiên (Alt+0)">×</button>
          </span>
          <button onmousedown={keepFocus} onclick={() => getEditor()?.insertTime()} title="Chèn giờ (Ctrl+Shift+T)">🕒 Giờ</button>
          <button class:on={store.previewOpen} onmousedown={keepFocus} onclick={togglePreview} title="Ctrl+M">Xem trước</button>
        </div>
      </div>
      <NoteEditor />
    </section>
    {#if store.sidePanelOpen}
      <SidePanel />
    {/if}
  </div>

  <footer class="statusbar">
    <span>Ln {store.cursor.line}, Col {store.cursor.col}</span>
    <span>Tasks: {store.noteStats.done}/{store.noteStats.total} xong</span>
    {#if store.isBrowserMock}<span class="warn" title="Đang chạy UI trên trình duyệt với mock backend (localStorage)">Chế độ trình duyệt (mock)</span>{/if}
    <span class="spacer"></span>
    <span class="hints">Ctrl+Enter Xong · Alt+1/2/3 Ưu tiên · Ctrl+K Lệnh · F1 Phím tắt</span>
  </footer>

  {#if store.modal === "palette"}<CommandPalette />{/if}
  {#if store.modal === "capture"}<QuickCaptureDialog />{/if}
  {#if store.modal === "search"}<SearchDialog />{/if}
  {#if store.modal === "jump"}<JumpDateDialog />{/if}
  {#if store.modal === "newNote"}<NewNoteDialog />{/if}
  {#if store.modal === "help"}<ShortcutsHelp />{/if}
  {#if store.modal === "settings" && store.config}<SettingsDialog />{/if}

  {#if store.toastMsg}
    <div class="toast" role="status">{store.toastMsg}</div>
  {/if}
</div>
