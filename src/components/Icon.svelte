<script lang="ts">
  const paths = {
    book: "M5 20h14V3H7a3 3 0 0 0-3 3v13a2 2 0 0 1 2-2h13M9 3v14",
    library: "M4 4v16M8 4v16M13 5l5-1 3 15-5 1z",
    left: "m15 6-6 6 6 6",
    right: "m9 6 6 6-6 6",
    calendar: "M5 5h14q2 0 2 2v12q0 2-2 2H5q-2 0-2-2V7q0-2 2-2M7 3v4m10-4v4M3 10h18M8 14h1m5 0h1",
    plus: "M12 5v14M5 12h14",
    search: "M17 17l4 4M18 10.5a7.5 7.5 0 1 1-15 0 7.5 7.5 0 1 1 15 0",
    panel: "M5 4h14q2 0 2 2v12q0 2-2 2H5q-2 0-2-2V6q0-2 2-2M14 4v16",
    settings: "M3 7h4m4 0h10M3 17h10m4 0h4M11 7a2 2 0 1 1-4 0 2 2 0 1 1 4 0M17 17a2 2 0 1 1-4 0 2 2 0 1 1 4 0",
    pin: "m15 3 6 6-3 1-4 5v4l-9-9h4l5-4zM4 20l6-6",
    check: "m4 12 5 5L20 6",
    clock: "M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M12 7v5l3 2",
    eye: "M2 12Q12-3 22 12 12 27 2 12M15 12a3 3 0 1 1-6 0 3 3 0 1 1 6 0",
    more: "M5 12h.2M12 12h.2M19 12h.2",
    close: "m6 6 12 12M6 18 18 6",
    trash: "M4 6h16M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7m4-7v7",
    bold: "M7 5h6a3.5 3.5 0 0 1 0 7H7V5Zm0 7h7a3.5 3.5 0 0 1 0 7H7v-7Z",
    italic: "M10 5h8M6 19h8M14 5l-4 14",
    strike: "M5 12h14M16 7.5c0-1.7-1.8-2.5-4-2.5s-4 .8-4 2.5c0 1.4 1 2.2 3 2.7m4.8 4.3c0 1.9-1.9 3-4.3 3s-4.5-1.1-4.5-3",
    code: "m8 8-4 4 4 4m8-8 4 4-4 4m-3-10-2 12",
    heading: "M6 5v14M18 5v14M6 12h12",
    task: "M5 5h14a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2Zm3 7 2.5 2.5L16 9",
    list: "M9 7h11M9 12h11M9 17h11M4.5 7h.1M4.5 12h.1M4.5 17h.1",
    listOrdered: "M10 7h10M10 12h10M10 17h10M4 7h2v4M4 17h3l-3 3h3",
    quote: "M5 8h5v5H7a2 2 0 0 0 2 2M14 8h5v5h-3a2 2 0 0 0 2 2",
  };
  let { name }: { name: keyof typeof paths } = $props();
</script>
<svg width="16" height="16" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width={name === "more" ? 3.3 : name === "bold" ? 2.1 : 1.75} stroke-linecap="round" stroke-linejoin="round"><path d={paths[name]}/></svg>
