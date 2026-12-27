<script lang="ts">
  import Icon from "./Icon.svelte";
  import type { SelectionBarState } from "../lib/editor";
  import type { InlineFormat } from "../lib/markdownFormat";

  interface Props {
    bar: SelectionBarState;
    onFormat: (fmt: InlineFormat) => void;
  }

  let { bar, onFormat }: Props = $props();
  let barEl = $state<HTMLDivElement | null>(null);

  const buttons: { fmt: InlineFormat; label: string; title: string; icon: "bold" | "italic" | "strike" | "code" }[] = [
    { fmt: "bold", label: "In đậm", title: "In đậm (Ctrl+B)", icon: "bold" },
    { fmt: "italic", label: "In nghiêng", title: "In nghiêng (Ctrl+I)", icon: "italic" },
    { fmt: "strike", label: "Gạch ngang", title: "Gạch ngang", icon: "strike" },
    { fmt: "code", label: "Mã nội dòng", title: "Mã nội dòng", icon: "code" },
  ];

  const posStyle = $derived.by(() => {
    const w = barEl?.offsetWidth ?? 148;
    const h = barEl?.offsetHeight ?? 36;
    const vw = typeof window !== "undefined" ? window.innerWidth : 1200;
    const vh = typeof window !== "undefined" ? window.innerHeight : 800;
    const gap = 8;
    const left = Math.max(12, Math.min(bar.left - w / 2, vw - w - 12));
    const placeAbove = bar.top - h - gap >= 48;
    const top = placeAbove ? bar.top - h - gap : Math.min(bar.bottom + gap, vh - h - 12);
    return `left:${Math.round(left)}px;top:${Math.round(top)}px`;
  });

  function keepSelection(e: MouseEvent) {
    e.preventDefault();
  }
</script>

<div
  bind:this={barEl}
  class="floating-format-bar"
  role="toolbar"
  tabindex="-1"
  aria-label="Định dạng văn bản"
  style={posStyle}
  onmousedown={keepSelection}
>
  {#each buttons as b (b.fmt)}
    <button
      type="button"
      class="fmt-btn"
      aria-label={b.label}
      aria-pressed={bar.formats[b.fmt]}
      title={b.title}
      onmousedown={keepSelection}
      onclick={() => onFormat(b.fmt)}
    >
      <Icon name={b.icon} />
    </button>
  {/each}
</div>
