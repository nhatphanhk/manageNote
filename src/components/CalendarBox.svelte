<script lang="ts">
  import { monthCells } from "../lib/dates";
  import type { DaySummary } from "../lib/types";
  import { openDaily, shiftMonth, store, toggleCalendar, goToday } from "../lib/stores/appState.svelte";

  const HEAD = ["T2", "T3", "T4", "T5", "T6", "T7", "CN"];
  let hovered = $state<string | null>(null);
  let grid = $state<HTMLDivElement>();

  const cells = $derived(monthCells(store.viewYear, store.viewMonth));
  const byDate = $derived(new Map(store.monthDays.map((d) => [d.date, d])));
  const shownDate = $derived(hovered ?? store.noteDate ?? store.today);
  const shown = $derived(byDate.get(shownDate));

  function indicator(d: DaySummary | undefined): { text: string; cls: string } | null {
    if (!d || !d.exists) return null;
    const notes = d.noteLineCount > 0;
    if (d.pendingTasks > 0) {
      const cls = d.p1Count ? "p1" : d.p2Count ? "p2" : "p3";
      return { text: d.pendingTasks + (notes ? "·¶" : ""), cls };
    }
    if (d.totalTasks > 0) return { text: "✓" + (notes ? "·¶" : ""), cls: "ok" };
    if (notes) return { text: "¶" + d.noteLineCount, cls: "note" };
    return null;
  }

  function onCellKey(e: KeyboardEvent, date: string) {
    const delta = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 }[e.key];
    if (delta === undefined) return;
    e.preventDefault();
    const day = +date.slice(8, 10) + delta;
    const target = grid?.querySelector<HTMLButtonElement>('[data-day="' + day + '"]');
    if (target) target.focus();
    else {
      shiftMonth(delta > 0 ? 1 : -1);
      setTimeout(() => {
        const days = grid?.querySelectorAll<HTMLButtonElement>("[data-day]") ?? [];
        (delta > 0 ? days[0] : days[days.length - 1])?.focus();
      }, 60);
    }
  }

  function label(d: string) {
    return d === store.today ? d + " · Hôm nay" : d;
  }
</script>

<section class="calendar" aria-label="Lịch Daily Notes">
  <header class="cal-head">
    <button class="link" onclick={toggleCalendar} aria-expanded={!store.calendarCollapsed}>
      {store.calendarCollapsed ? "▸" : "▾"} Lịch Daily Notes · {String(store.viewMonth).padStart(2, "0")}/{store.viewYear}
    </button>
    <span class="spacer"></span>
    <button class="icon" title="Tháng trước" onclick={() => shiftMonth(-1)}>‹</button>
    <button class="icon" title="Hôm nay (Ctrl+T)" onclick={goToday}>●</button>
    <button class="icon" title="Tháng sau" onclick={() => shiftMonth(1)}>›</button>
  </header>

  {#if !store.calendarCollapsed}
    <div class="cal-grid" bind:this={grid} role="group" onmouseleave={() => (hovered = null)}>
      {#each HEAD as h (h)}<div class="cal-dow" role="columnheader">{h}</div>{/each}
      {#each cells as date, i (date ?? "blank" + i)}
        {#if date}
          {@const d = byDate.get(date)}
          {@const ind = indicator(d)}
          <button
            class="cal-day"
            class:exists={d?.exists}
            class:today={date === store.today}
            class:active={date === store.noteDate}
            data-day={+date.slice(8, 10)}
            aria-label={date + (d?.exists ? ", " + d.pendingTasks + " việc chưa xong" : ", chưa có ghi chú")}
            onclick={() => openDaily(date)}
            onmouseenter={() => (hovered = date)}
            onfocus={() => (hovered = date)}
            onblur={() => (hovered = null)}
            onkeydown={(e) => onCellKey(e, date)}
          >
            <span class="num">{+date.slice(8, 10)}</span>
            <span class="ind {ind?.cls ?? ''}">{ind?.text ?? ""}</span>
          </button>
        {:else}
          <div class="cal-blank"></div>
        {/if}
      {/each}
    </div>

    <div class="day-card" aria-live="polite">
      <div class="dc-head">
        <strong>{label(shownDate)}</strong>
        {#if shown?.exists}<span class="muted">{shown.pendingTasks} chưa xong / {shown.doneTasks} xong</span>{/if}
      </div>
      {#if shown?.exists}
        <div class="dc-row">
          {#if shown.p1Count}<span class="badge p1">P1:{shown.p1Count}</span>{/if}
          {#if shown.p2Count}<span class="badge p2">P2:{shown.p2Count}</span>{/if}
          {#if shown.p3Count}<span class="badge p3">P3:{shown.p3Count}</span>{/if}
          <span class="muted">{shown.noteLineCount} ghi chú · {shown.wordCount} từ</span>
        </div>
        {#if shown.tags.length}
          <div class="dc-row">{#each shown.tags as t (t)}<span class="tag">#{t}</span>{/each}</div>
        {/if}
        {#if shown.snippet}<div class="dc-snippet">↳ {shown.snippet}</div>{/if}
      {:else}
        <div class="muted">Chưa có ghi chú cho ngày này — nhấn để tạo.</div>
      {/if}
    </div>
  {/if}
</section>
