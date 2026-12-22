<script lang="ts">
  import { onMount } from "svelte";
  import NoteEditor from "./components/NoteEditor.svelte";
  import TaskPanel from "./components/TaskPanel.svelte";
  import CalendarBox from "./components/CalendarBox.svelte";
  import Library from "./components/Library.svelte";
  import Icon from "./components/Icon.svelte";
  import { shortDate } from "./lib/dates";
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
    focusEditor, restoreItem, togglePin, getEditor, goToday, init, openModal, shiftDay, store, toggleSidePanel, togglePreview,
  } from "./lib/stores/appState.svelte";

  onMount(() => {
    void init();
  });

  /** Bộ định tuyến phím tắt toàn cục (capture phase, IME-safe). */
  function onGlobalKey(e: KeyboardEvent) {
    if (isComposing(e)) return;
    if (store.modal || store.busy) return; // modal tự xử lý phím của nó (Esc = đóng)
    if (e.key === "Escape") {
      const inEditor = (e.target as HTMLElement | null)?.closest?.(".cm-editor");
      if (!inEditor && !(e.target as HTMLElement)?.closest(".tasks")) {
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
    store.saveError ? "Lỗi lưu" : store.saving ? "Đang lưu…" : store.dirty ? "Chưa lưu" : store.note?.exists ? "Đã lưu" : "Ghi chú mới",
  );
  const isToday = $derived(store.noteDate === store.today);
  const keepFocus = (e: MouseEvent) => e.preventDefault();
</script>

<svelte:window onkeydowncapture={onGlobalKey} />

<div class="app" style="--side-w: {store.config?.ui.side_panel_width ?? 372}px">
  <header class="topbar">
    <strong class="brand"><span><Icon name="book" /></span>manageNote</strong>
    <button onclick={() => openModal("library")}><Icon name="library"/> Ghi chú</button>
    <div class="date-nav">
      <button aria-label="Ngày trước" onclick={() => shiftDay(-1)}><Icon name="left"/></button>
      <button onclick={() => openModal("calendar")} aria-label="Mở lịch" title="Chọn ngày"><Icon name="calendar"/> {shortDate(store.noteDate ?? store.today,true)}</button>
      <button aria-label="Ngày sau" onclick={() => shiftDay(1)}><Icon name="right"/></button>
    </div>
    <button class:on={isToday} onclick={goToday} title="Hôm nay (Ctrl+T)">Hôm nay</button>
    <span class="spacer"></span>
    <button aria-label="Tìm kiếm" title="Tìm ghi chú và việc (Ctrl+Shift+F)" onclick={() => openModal("search")}><Icon name="search"/><span class="long">Tìm kiếm</span></button>
    <button class="primary" onclick={() => openModal("capture")} disabled={!store.ready} title="Ctrl+Shift+N"><Icon name="plus"/>Ghi nhanh</button>
    <button aria-label="Ẩn hoặc hiện công việc" title="Bảng việc (Ctrl+B)" class:on={store.sidePanelOpen} onclick={toggleSidePanel}><Icon name="panel"/></button>
    <button aria-label="Cài đặt" onclick={() => openModal("settings")}><Icon name="settings"/></button>
  </header>
  <div class="main" class:no-side={!store.sidePanelOpen}>
    <section class="pane-editor" inert={!store.ready || store.busy}>
      <div class="note-head">
        <button aria-label="Ghim ghi chú" title="Ghim hoặc bỏ ghim" class:on={store.pinned.includes(store.note?.fileKey ?? "")} onclick={()=>store.note && togglePin(store.note.fileKey)}><Icon name="pin"/></button>
        <strong title={store.note?.fileKey}>{store.note?.title ?? "…"}</strong>
        <div class="toolbar">
          <button title="Đánh dấu việc (Ctrl+Enter)" onmousedown={keepFocus} onclick={() => getEditor()?.toggleTask()}><Icon name="check"/></button>
          <button title="Chèn giờ" onmousedown={keepFocus} onclick={() => getEditor()?.insertTime()}><Icon name="clock"/></button>
          <button title="Xem trước Markdown" class:on={store.previewOpen} onmousedown={keepFocus} onclick={togglePreview}><Icon name="eye"/></button>
          <button title="Tất cả lệnh (Ctrl+K)" aria-label="Tất cả lệnh" onclick={()=>openModal("palette")}><Icon name="more"/></button>
        </div>
      </div>
      <NoteEditor/>
    </section>
    {#if store.sidePanelOpen}
      <aside class="side"><TaskPanel /></aside>
    {/if}
  </div>
  <footer class="statusbar">
    <span class:warn={!!store.saveError} title={store.saveError ?? ""}>{saveState}</span>
    <span>Dòng {store.cursor.line}, cột {store.cursor.col}</span>
    <span>{store.noteStats.done}/{store.noteStats.total} việc xong</span>
    <span class="spacer"></span>
    {#if store.isBrowserMock}<span class="muted">Dữ liệu thử trên trình duyệt</span>{/if}
    <button onclick={()=>openModal("palette")}>Ctrl K · Lệnh</button>
    <button onclick={()=>openModal("help")}>F1 · Phím tắt</button>
  </footer>
  {#if store.modal === "library" || store.modal === "trash"}<Library />{/if}
  {#if store.modal === "calendar"}<CalendarBox />{/if}
  {#if store.modal === "palette"}<CommandPalette />{/if}
  {#if store.modal === "capture"}<QuickCaptureDialog />{/if}
  {#if store.modal === "search"}<SearchDialog />{/if}
  {#if store.modal === "jump"}<JumpDateDialog />{/if}
  {#if store.modal === "newNote"}<NewNoteDialog />{/if}
  {#if store.modal === "help"}<ShortcutsHelp />{/if}
  {#if store.modal === "settings" && store.config}<SettingsDialog />{/if}

  {#if store.toastMsg}
    <div class="toast" role="status">{store.toastMsg}
      {#if store.undo}<button onclick={() => store.undo && restoreItem(store.undo)}>Hoàn tác</button>{/if}</div>
  {/if}
</div>
