<script lang="ts">
  import Icon from "./Icon.svelte";
  import type { SlashMenuState } from "../lib/editor";
  import type { SlashIconName } from "../lib/slashCommands";

  interface Props {
    menu: SlashMenuState;
    onSelect: (id: string) => void;
    onHover: (index: number) => void;
  }

  let { menu, onSelect, onHover }: Props = $props();
  let menuEl = $state<HTMLDivElement | null>(null);

  const ICON_MAP: Record<SlashIconName, "heading" | "task" | "list" | "listOrdered" | "quote"> = {
    h1: "heading",
    h2: "heading",
    h3: "heading",
    task: "task",
    bullet: "list",
    ordered: "listOrdered",
    quote: "quote",
  };

  const BADGE_MAP: Record<SlashIconName, string> = {
    h1: "H1",
    h2: "H2",
    h3: "H3",
    task: "☑",
    bullet: "•",
    ordered: "1.",
    quote: "❝",
  };

  const posStyle = $derived.by(() => {
    const w = menuEl?.offsetWidth ?? 256;
    const h = menuEl?.offsetHeight ?? Math.min(menu.items.length * 42 + 12, 310);
    const vw = typeof window !== "undefined" ? window.innerWidth : 1200;
    const vh = typeof window !== "undefined" ? window.innerHeight : 800;
    const gap = 6;
    const left = Math.max(12, Math.min(menu.left, vw - w - 12));
    const fitsBelow = menu.bottom + h + gap <= vh - 28;
    const top = fitsBelow ? menu.bottom + gap : Math.max(48, menu.top - h - gap);
    return `left:${Math.round(left)}px;top:${Math.round(top)}px`;
  });

  $effect(() => {
    void menu.selectedIndex;
    menuEl?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: "nearest" });
  });

  function keepEditorFocus(e: MouseEvent) {
    e.preventDefault();
  }
</script>

<div
  bind:this={menuEl}
  class="slash-menu"
  role="listbox"
  tabindex="-1"
  aria-label="Chèn nhanh định dạng"
  style={posStyle}
  onmousedown={keepEditorFocus}
>
  {#each menu.items as item, i (item.id)}
    <button
      type="button"
      role="option"
      class="slash-item"
      aria-selected={i === menu.selectedIndex}
      class:sel={i === menu.selectedIndex}
      onmousedown={keepEditorFocus}
      onmousemove={() => onHover(i)}
      onclick={() => onSelect(item.id)}
    >
      <span class="slash-badge" aria-hidden="true">
        {#if item.icon === "h1" || item.icon === "h2" || item.icon === "h3"}
          {BADGE_MAP[item.icon]}
        {:else}
          <Icon name={ICON_MAP[item.icon]} />
        {/if}
      </span>
      <span class="slash-text">
        <strong>{item.label}</strong>
        <small>{item.description}</small>
      </span>
    </button>
  {/each}
</div>
