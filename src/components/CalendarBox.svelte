<script lang="ts">
  import { monthCells } from "../lib/dates";
  import Modal from "./Modal.svelte";
  import { dueCounts } from "../lib/planner";
  import { openDaily, shiftMonth, store, closeModal } from "../lib/stores/appState.svelte";

  const HEAD = ["T2", "T3", "T4", "T5", "T6", "T7", "CN"];
  let hovered = $state<string | null>(null);
  let grid = $state<HTMLDivElement>();

  const cells = $derived(monthCells(store.viewYear, store.viewMonth));
  const byDate = $derived(new Map(store.monthDays.map((d) => [d.date, d])));
  const shownDate = $derived(hovered ?? store.noteDate ?? store.today);
  const shown = $derived(byDate.get(shownDate));

  const counts = $derived(dueCounts(store.tasks));
  async function choose(date: string) {
    if (await openDaily(date)) closeModal();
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

<Modal label="Chọn ngày">
  <section class="calendar">
    <header class="cal-head">
      <strong>Tháng {store.viewMonth} / {store.viewYear}</strong><span class="spacer"></span>
      <button aria-label="Tháng trước" onclick={()=>shiftMonth(-1)}>‹</button>
      <button onclick={()=>choose(store.today)}>Hôm nay</button>
      <button aria-label="Tháng sau" onclick={()=>shiftMonth(1)}>›</button>
      <button aria-label="Đóng" onclick={closeModal}>×</button>
    </header>
    <div class="cal-grid" bind:this={grid} role="group" onmouseleave={()=>hovered=null}>
      {#each HEAD as h}<div class="cal-dow">{h}</div>{/each}
      {#each cells as date,i (date ?? "empty"+i)}
        {#if date}
          {@const d=byDate.get(date)}
          {@const n=counts.get(date) ?? 0}
          <button class="cal-day" class:exists={d?.exists} class:today={date===store.today} class:active={date===store.noteDate}
            data-day={+date.slice(8)} aria-label={date+", "+n+" việc đến hạn"} onclick={()=>choose(date)}
            onmouseenter={()=>hovered=date} onfocus={()=>hovered=date} onblur={()=>hovered=null} onkeydown={e=>onCellKey(e,date)}>
            {+date.slice(8)}<span class="ind">{n || ""}{d?.noteLineCount?" •":""}</span>
          </button>
        {:else}<div></div>{/if}
      {/each}
    </div>
    <div class="day-card" aria-live="polite">
      <strong>{label(shownDate)} · {counts.get(shownDate) ?? 0} việc đến hạn</strong>
      <div class="dc-snippet">{shown?.snippet || "Số dưới ngày là việc đến hạn, dấu • là ghi chú."}</div>
    </div>
  </section>
</Modal>
