<script lang="ts">
  import Modal from "./Modal.svelte";
  import Icon from "./Icon.svelte";
  import { fold } from "../lib/taskSyntax";
  import { dateFromKey, shortDate } from "../lib/dates";
  import { closeModal, openModal, openNote, removeItem, renameNote, restoreItem, store, togglePin } from "../lib/stores/appState.svelte";

  let query = $state("");
  let menu = $state("");
  let editing = $state("");
  let title = $state("");
  const trash = $derived(store.modal === "trash");
  const daily = (key:string) => dateFromKey(key,store.dailyFolder);
  const display = (k:string) => store.titles[k] ?? (daily(k) ? shortDate(daily(k)!,true) : k);
  const groups = $derived.by(()=>{
    const keys = [...new Set([...store.pinned.filter(k=>daily(k)),...store.notes])].filter(k=>fold(display(k)+" "+k).includes(fold(query.trim())));
    return [
      { title:"Đã ghim", items:keys.filter(k=>store.pinned.includes(k)) },
      { title:"Ghi chú riêng", items:keys.filter(k=>!daily(k)&&!store.pinned.includes(k)) },
      { title:"Theo ngày", items:keys.filter(k=>daily(k)&&!store.pinned.includes(k)) }
    ].filter(g=>g.items.length);
  });

  async function rename(e:SubmitEvent){
    e.preventDefault();
    if(await renameNote(editing,title)) editing="";
  }
</script>
<Modal label={trash?"Thùng rác":"Ghi chú"}>
  <div class="modal-title">
    <strong>{trash?"Thùng rác":"Ghi chú"}</strong><span class="spacer"></span>
    <button onclick={()=>{menu="";editing="";openModal(trash?"library":"trash")}}><Icon name={trash?"library":"trash"}/>{trash?"Ghi chú":"Thùng rác"}</button>
    {#if !trash}<button class="primary" onclick={()=>openModal("newNote")}>+ Mới</button>{/if}
    <button aria-label="Đóng" onclick={closeModal}><Icon name="close"/></button>
  </div>
  {#if store.actionError}<div role="alert" class="error">{store.actionError}</div>{/if}
  {#if trash}
    {#each store.deleted as item (item.id)}
      <div class="lib-row"><div class="lib-name">{item.title}
        <div class="meta">{item.lineIndex===null?"Ghi chú":"Công việc"} · {item.fileKey} · {new Date(item.deletedAt).toLocaleDateString("vi-VN")}</div></div>
        <button onclick={()=>restoreItem(item)}>Khôi phục</button>
      </div>
    {:else}<div class="empty">Thùng rác trống</div>{/each}
  {:else}
    <input class="palette-input" placeholder="Tìm theo tên hoặc ngày…" aria-label="Tìm ghi chú" bind:value={query}/>
    <div class="lib-list">
      {#each groups as g}
        <div class="group-title">{g.title} · {g.items.length}</div>
        {#each g.items as key (key)}
          <div class="lib-row" class:current={store.note?.fileKey===key}>
            {#if editing===key}
              <form class="row" onsubmit={rename}>
                <input aria-label="Tên ghi chú" bind:value={title}/><button class="primary">Lưu</button><button type="button" onclick={()=>editing=""}>Hủy</button>
              </form>
            {:else}
              <button class="lib-name" title={key} onclick={async()=>{if(await openNote(key))closeModal()}}>{display(key)}</button>
              <button class:on={store.pinned.includes(key)} aria-label={store.pinned.includes(key)?"Bỏ ghim":"Ghim"} onclick={()=>togglePin(key)}><Icon name="pin"/></button>
              <button aria-label={"Tùy chọn "+display(key)} onclick={()=>menu=menu===key?"":key}><Icon name="more"/></button>
            {/if}
          </div>
          {#if menu===key}
            <div class="row links">
              {#if !daily(key)}<button onclick={()=>{editing=key;title=display(key);menu="";}}>Đổi tên</button>{/if}
              <button class="error" onclick={async()=>{if(await removeItem(key))closeModal()}}>Xóa ghi chú</button>
            </div>
          {/if}
        {/each}
      {:else}<div class="empty">Không có ghi chú phù hợp</div>{/each}
    </div>
  {/if}
</Modal>
