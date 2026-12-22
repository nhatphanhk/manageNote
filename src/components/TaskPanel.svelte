<script lang="ts">
  import { tick } from "svelte";
  import Icon from "./Icon.svelte";
  import { draftFor, taskGroups } from "../lib/planner";
  import { shortDate } from "../lib/dates";
  import { isComposing } from "../lib/shortcuts";
  import type { Priority, TaskEntry, TaskFilter } from "../lib/types";
  import { openNote, removeItem, saveTask, setTaskFilter, setTaskPriority, store, toggleTask } from "../lib/stores/appState.svelte";

  const filters: [TaskFilter,string][] = [["context","Theo ngày"],["all","Tất cả"],["old","Chưa đặt hạn"],["done","Đã xong"],["p1","Ưu tiên cao"],["p2","Ưu tiên vừa"],["p3","Ưu tiên thấp"]];
  let draft = $state(draftFor());
  let editing = $state<TaskEntry | undefined>();
  let nameInput: HTMLInputElement;
  let planInput = $state<HTMLInputElement>();
  let expanded = $state(false);
  let list: HTMLDivElement;
  let menu = $state("");
  let overdueOpen = $state(true);
  const active = $derived(store.note?.fileKey ?? "");
  const tasks = $derived(store.taskFilter === "done" ? store.completed : store.tasks);
  const groups = $derived(taskGroups(tasks,store.taskFilter,active,store.noteDate,store.today,store.tagsFilter));
  const tags = $derived([...new Set([...store.tasks,...store.completed].flatMap(t=>t.tags))].sort());
  const count = $derived(groups.reduce((sum,[,items])=>sum+items.length,0));
  const origin = (t: TaskEntry) => t.fileDate ? shortDate(t.fileDate,true) : store.titles[t.fileKey] ?? t.fileKey;

  $effect(() => { overdueOpen = store.noteDate === store.today; });
  $effect(() => { void active; reset(); });
  function reset() {
    draft=draftFor(); editing=undefined; expanded=false; menu="";
  }

  async function edit(t: TaskEntry, plan=false) {
    editing=t;
    menu="";
    draft=draftFor(t);
    expanded=true;
    await tick();
    if (plan) planInput?.focus();
    else { nameInput.focus(); nameInput.select(); }
  }

  async function submit(e: SubmitEvent) {
    e.preventDefault();
    if (!draft.name.trim() || store.busy) return;
    const adding = !editing;
    if (await saveTask(draft,editing)) {
      reset();
      if (adding) {
        setTaskFilter("context");
        nameInput.focus();
      }
    }
  }

  async function keyAction(e: KeyboardEvent,t:TaskEntry) {
    if (isComposing(e)) return;
    const rows = [...list.querySelectorAll<HTMLButtonElement>(".task-item")];
    const i = rows.indexOf(e.currentTarget as HTMLButtonElement);
    const prio:Record<string,Priority>={"0":"none","1":"p1","2":"p2","3":"p3"};
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault(); rows[i+(e.key==="ArrowDown"?1:-1)]?.focus();
    } else if ((e.key==="Enter" && e.shiftKey) || e.key.toLowerCase()==="o") {
      e.preventDefault(); await openNote(t.fileKey,t.lineIndex);
    } else if (prio[e.key]) {
      e.preventDefault(); await setTaskPriority(t,prio[e.key]);
    } else if (e.key==="Enter" || e.key===" ") {
      e.preventDefault(); await toggleTask(t);
      const next = list.querySelectorAll<HTMLButtonElement>(".task-item");
      (next[Math.min(i,next.length-1)] ?? nameInput).focus();
    }
  }
</script>

<svelte:window onkeydown={e=>{if(e.key==="Escape" && !store.modal){if(menu) menu="";else if(expanded) reset();}}}
  onclick={e=>{if(!(e.target as HTMLElement)?.closest(".actions"))menu="";}}/>

<section class="tasks" aria-label="Công việc">
  <div class="tasks-head"><h2>Công việc <span class="counter">{count}</span></h2>
    <select aria-label="Lọc công việc" value={store.taskFilter} onchange={e=>setTaskFilter(e.currentTarget.value as TaskFilter)}>
      {#each filters as [id,label]}<option value={id}>{id==="context" && !store.noteDate?"Ghi chú này":label}</option>{/each}
    </select>
  </div>
  <form class="task-form" class:expanded onsubmit={submit}>
    {#if editing}<div class="meta">Sửa trong {origin(editing)}</div>{/if}
    <div class="task-input"><Icon name={editing?"check":"plus"}/>
      <input aria-label="Tên công việc" bind:this={nameInput} bind:value={draft.name} onfocus={()=>expanded=true} oninput={()=>expanded=true}
        disabled={!store.ready} placeholder="Thêm công việc…"/>
      {#if expanded}<button type="button" title="Hủy" aria-label="Hủy sửa" onclick={reset}><Icon name="close"/></button>{/if}
    </div>
    {#if expanded}
      <div class="task-details">
        <label>Ngày làm<input aria-label="Ngày làm" type="date" bind:this={planInput} bind:value={draft.plan}/></label>
        <label>Hạn hoàn thành<input aria-label="Hạn hoàn thành" type="date" bind:value={draft.due}/></label>
        <select aria-label="Mức ưu tiên" bind:value={draft.priority}>
          <option value="none">Ưu tiên</option><option value="p1">P1 · Cao</option><option value="p2">P2 · Vừa</option><option value="p3">P3 · Thấp</option>
        </select>
        <button class="primary" disabled={!draft.name.trim() || store.busy}>{editing?"Lưu":"Thêm việc"}</button>
      </div>
      <div class="meta">{editing?"":"Lưu vào " + (store.note?.title ?? "")} · #thẻ</div>
    {/if}
  </form>
  {#if tags.length}
    <div class="tags"><select aria-label="Lọc theo thẻ" bind:value={store.tagsFilter}><option value="">Tất cả thẻ</option>
      {#each tags as tag}<option value={tag}>#{tag}</option>{/each}
    </select></div>
  {/if}
  <div class="task-list" bind:this={list}>
    {#each groups as [label,items] (label)}
      {@const late = label==="Quá hạn"}
      <div class="group-title" class:late>
        {#if late}
          <button aria-expanded={overdueOpen} onclick={()=>overdueOpen=!overdueOpen}>{overdueOpen?"▾":"▸"} Quá hạn ({items.length})</button>
        {:else}{label} <span>{items.length}</span>{/if}
      </div>
      {#if !late || overdueOpen}
        {#each items as t (t.id)}
          <div class="task-row" class:done={t.status==="done"} class:editing={editing?.id===t.id}>
            <button class="task-item" role="checkbox" aria-checked={t.status==="done"} aria-label={t.text || "Công việc"} onkeydown={e=>keyAction(e,t)} onclick={()=>toggleTask(t)}>
              {#if t.status==="done"}<Icon name="check"/>{/if}
            </button>
            <div class="task-body">
              <button class="task-name" title="Sửa công việc" onclick={()=>edit(t)}>{t.text || "Chưa đặt tên"}</button>
              <div class="meta">
                {#if t.priority!=="none"}<span class={"badge "+t.priority}>{t.priority.toUpperCase()}</span>{/if}
                {#if t.plannedDate}<span>Làm {shortDate(t.plannedDate)}</span>{/if}
                {#if t.dueDate}<span class:late={t.dueDate<store.today && t.status==="pending"}>Hạn {shortDate(t.dueDate)}</span>{/if}
                {#each t.tags as tag}<button class="tag" onclick={()=>store.tagsFilter=tag}>#{tag}</button>{/each}
                {#if t.fileKey!==active}<button class="source" onclick={()=>openNote(t.fileKey,t.lineIndex)}>{origin(t)}</button>{/if}
              </div>
              {#if menu===t.id}
                <div class="actions links">
                  <button onclick={()=>edit(t,true)}>Lên lịch</button>
                  <button onclick={()=>{menu="";void openNote(t.fileKey,t.lineIndex)}}>Mở gốc</button>
                  <button class="error" onclick={async()=>{menu="";if(await removeItem(t.fileKey,t))reset();}}>Xóa</button>
                </div>
              {/if}
            </div>
            <button class="actions" aria-label={"Tùy chọn "+t.text} aria-expanded={menu===t.id} onclick={()=>menu=menu===t.id?"":t.id}><Icon name="more"/></button>
          </div>
        {/each}
      {/if}
    {:else}
      <div class="empty"><Icon name="check"/><p>{store.taskFilter==="context"&&!store.tagsFilter?"Chưa có việc cần làm":"Không có việc phù hợp"}</p></div>
    {/each}
  </div>
</section>
