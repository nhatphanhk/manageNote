<script lang="ts">
  const paths = {
    book:"M5 20h14V3H7a3 3 0 0 0-3 3v13a2 2 0 0 1 2-2h13M9 3v14",
    library:"M4 4v16M8 4v16M13 5l5-1 3 15-5 1z",
    left:"m15 6-6 6 6 6",right:"m9 6 6 6-6 6",
    calendar:"M5 5h14q2 0 2 2v12q0 2-2 2H5q-2 0-2-2V7q0-2 2-2M7 3v4m10-4v4M3 10h18M8 14h1m5 0h1",
    plus:"M12 5v14M5 12h14", search:"M17 17l4 4M18 10.5a7.5 7.5 0 1 1-15 0 7.5 7.5 0 1 1 15 0",
    panel:"M5 4h14q2 0 2 2v12q0 2-2 2H5q-2 0-2-2V6q0-2 2-2M14 4v16",
    settings:"M3 7h4m4 0h10M3 17h10m4 0h4M11 7a2 2 0 1 1-4 0 2 2 0 1 1 4 0M17 17a2 2 0 1 1-4 0 2 2 0 1 1 4 0",
    pin:"m15 3 6 6-3 1-4 5v4l-9-9h4l5-4zM4 20l6-6",
    check:"m4 12 5 5L20 6",clock:"M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M12 7v5l3 2",
    eye:"M2 12Q12-3 22 12 12 27 2 12M15 12a3 3 0 1 1-6 0 3 3 0 1 1 6 0",
    more:"M5 12h.2M12 12h.2M19 12h.2",close:"m6 6 12 12M6 18 18 6",
    trash:"M4 6h16M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7m4-7v7"
  };
  let {name}: {name:keyof typeof paths} = $props();
</script>
<svg width="17" height="17" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width={name==="more"?3.3:1.75} stroke-linecap="round" stroke-linejoin="round"><path d={paths[name]}/></svg>
