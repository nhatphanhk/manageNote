<script lang="ts">
  import { tick } from "svelte";
  import type { Priority, TaskEntry, TaskFilter } from "../lib/types";
  import { isComposing } from "../lib/shortcuts";
  import { carryOver, openNote, setTaskFilter, setTaskPriority, store, toggleTask } from "../lib/stores/appState.svelte";

  const FILTERS: [TaskFilter, string][] = [
    ["all", "Tất cả"], ["p1", "P1"], ["p2", "P2"], ["p3", "P3"], ["old", "Ngày cũ"], ["done", "Xong"],
  ];
  const GROUPS: [Priority, string][] = [
    ["p1", "ƯU TIÊN CAO (P1)"], ["p2", "ƯU TIÊN TRUNG BÌNH (P2)"], ["p3", "ƯU TIÊN THẤP (P3)"], ["none", "THƯỜNG"],
  ];

  let list: HTMLDivElement;

  const groups = $derived(
    store.taskFilter === "done"
      ? [{ key: "done", title: "ĐÃ HOÀN THÀNH", items: store.tasks }]
      : GROUPS.map(([p, title]) => ({ key: p, title, items: store.tasks.filter((t) => t.priority === p) })).filter((g) => g.items.length),
  );

  function where(t: TaskEntry): string {
    if (!t.fileDate) return t.fileKey.split("/").pop()!.replace(/\.md$/, "");
    if (t.fileDate === store.today) return "Hôm nay";
    return t.fileDate.slice(5);
  }

  async function act(fn: () => Promise<unknown> | unknown, idx: number) {
    await fn();
    await tick();
    const items = list?.querySelectorAll<HTMLElement>(".task-item");
    items?.[Math.min(idx, items.length - 1)]?.focus();
  }

  function onKey(e: KeyboardEvent, t: TaskEntry) {
    if (isComposing(e) || e.ctrlKey || e.altKey || e.metaKey) return;
    const items = Array.from(list.querySelectorAll<HTMLElement>(".task-item"));
    const idx = items.indexOf(e.currentTarget as HTMLElement);
    const prio: Record<string, Priority> = { "1": "p1", "2": "p2", "3": "p3", "0": "none" };
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      items[Math.max(0, Math.min(items.length - 1, idx + (e.key === "ArrowDown" ? 1 : -1)))]?.focus();
    } else if ((e.key === "Enter" && e.shiftKey) || e.key === "o" || e.key === "O") {
      e.preventDefault();
      void openNote(t.fileKey, t.lineIndex);
    } else if (e.key === " " || e.key === "Enter") {
      e.preventDefault();
      void act(() => toggleTask(t), idx);
    } else if (e.key in prio) {
      e.preventDefault();
      void act(() => setTaskPriority(t, prio[e.key]), idx);
    }
  }
</script>

<section class="tasks" aria-label="Công việc">
  <header class="tasks-head">
    <strong>Công việc</strong>
    <span class="spacer"></span>
    <button class="carry" disabled={!store.oldPendingCount} title="Chuyển việc tồn đọng sang hôm nay (Ctrl+Shift+C)" onclick={carryOver}>
      ↪ Carry ({store.oldPendingCount})
    </button>
  </header>
  <div class="chips" role="tablist">
    {#each FILTERS as [f, label] (f)}
      <button role="tab" aria-selected={store.taskFilter === f} class="chip" class:on={store.taskFilter === f} onclick={() => setTaskFilter(f)}>{label}</button>
    {/each}
  </div>

  <div class="task-list" bind:this={list}>
    {#each groups as g (g.key)}
      <div class="group-title">{g.title} <span class="muted">{g.items.length}</span></div>
      {#each g.items as t (t.id)}
        <div
          class="task-item"
          class:done={t.status === "done"}
          class:old={t.isOldUnfinished}
          tabindex="0"
          role="checkbox"
          aria-checked={t.status === "done"}
          onkeydown={(e) => onKey(e, t)}
        >
          <button class="box" tabindex="-1" aria-label="Đổi trạng thái" onclick={() => toggleTask(t)}>{t.status === "done" ? "☑" : "☐"}</button>
          <button class="text" tabindex="-1" title={t.fileKey + ":" + (t.lineIndex + 1)} onclick={() => openNote(t.fileKey, t.lineIndex)}>
            {t.text || "(trống)"}
            {#each t.tags as tag (tag)}<span class="tag">#{tag}</span>{/each}
          </button>
          {#if t.dueDate}
            <span class="due" class:overdue={t.status === "pending" && t.dueDate < store.today}>⏰{t.dueDate.slice(5)}</span>
          {/if}
          {#if t.priority !== "none"}<span class="badge {t.priority}">{t.priority.toUpperCase()}</span>{/if}
          <span class="where" class:old={t.isOldUnfinished}>{where(t)}</span>
        </div>
      {/each}
    {:else}
      <div class="empty muted">Không có công việc nào{store.taskFilter === "all" ? " — tuyệt vời! 🎉" : "."}</div>
    {/each}
  </div>
</section>
