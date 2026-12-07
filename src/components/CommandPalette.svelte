<script lang="ts">
  import Modal from "./Modal.svelte";
  import { COMMANDS } from "../lib/commands";
  import { parseDateQuery, weekdayVi } from "../lib/dates";
  import { fuzzyScore } from "../lib/fuzzy";
  import { isComposing } from "../lib/shortcuts";
  import { closeModal, openDaily, openNote, store } from "../lib/stores/appState.svelte";

  interface Item { id: string; label: string; hint: string; run: () => unknown }

  let q = $state("");
  let sel = $state(0);
  let listEl: HTMLUListElement;

  const items = $derived.by(() => {
    const scored: { item: Item; score: number }[] = [];
    const d = parseDateQuery(q);
    if (d) scored.push({ item: { id: "date:" + d, label: "Mở Daily Note " + d + " — " + weekdayVi(d), hint: "Ngày", run: () => openDaily(d) }, score: 1e6 });
    for (const c of COMMANDS) {
      const s = fuzzyScore(q, c.label);
      if (s !== null) scored.push({ item: { id: c.id, label: c.label, hint: c.keys ?? "", run: c.run }, score: s + (q ? 0 : 1) });
    }
    if (q.trim()) {
      for (const k of store.notes) {
        const s = fuzzyScore(q, k);
        if (s !== null) scored.push({ item: { id: "file:" + k, label: "Mở file: " + k, hint: "Vault", run: () => openNote(k) }, score: s - 0.5 });
      }
    }
    return scored.sort((a, b) => b.score - a.score).slice(0, 60).map((x) => x.item);
  });

  $effect(() => {
    void q;
    sel = 0;
  });

  $effect(() => {
    listEl?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: "nearest" });
  });

  function run(it: Item | undefined) {
    if (!it) return;
    closeModal();
    void it.run();
  }

  function onKey(e: KeyboardEvent) {
    if (isComposing(e)) return;
    if (e.key === "ArrowDown") {
      e.preventDefault();
      sel = Math.min(sel + 1, items.length - 1);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      sel = Math.max(sel - 1, 0);
    } else if (e.key === "Enter") {
      e.preventDefault();
      run(items[sel]);
    }
  }
</script>

<Modal label="Command Palette">
  <!-- svelte-ignore a11y_autofocus -->
  <input class="palette-input" placeholder="Gõ lệnh, tên note hoặc ngày (vd: 12-05, hôm qua, -3)…" bind:value={q} onkeydown={onKey} autofocus />
  <ul class="results" role="listbox" bind:this={listEl}>
    {#each items as it, i (it.id)}
      <li role="option" aria-selected={i === sel} class:sel={i === sel} onmousemove={() => (sel = i)} onclick={() => run(it)} onkeydown={() => {}}>
        <span>{it.label}</span><kbd>{it.hint}</kbd>
      </li>
    {:else}
      <li class="muted">Không có kết quả</li>
    {/each}
  </ul>
</Modal>
