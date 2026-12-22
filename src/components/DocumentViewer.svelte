<script lang="ts">
  import { flushSync, onMount } from 'svelte';
  import type { PdfTask } from '../lib/pdf';
  import ChevronLeft from '@lucide/svelte/icons/chevron-left';
  import ChevronRight from '@lucide/svelte/icons/chevron-right';
  import Minus from '@lucide/svelte/icons/minus';
  import Plus from '@lucide/svelte/icons/plus';

  let { src, alt, onerror }: { src: string | Blob; alt: string; onerror: () => void } = $props();

  const maxZoom = 8;
  const zoomStep = 1.25;
  let zoom = $state(1);
  let viewport: HTMLDivElement;
  let image = $state<HTMLImageElement | HTMLCanvasElement>();
  let pdf = $state.raw<Awaited<PdfTask['promise']>>();
  let page = $state(1);
  let width = $state(0);
  let height = $state(0);
  let aspect = $state(0);
  let wheelFrame = 0;
  let wheelDelta = 0;
  let drag = $state<{ pointer: number; x: number; y: number; left: number; top: number }>();
  const imageWidth = $derived(Math.min(width, height * aspect) * zoom);

  onMount(() => {
    const element = viewport;
    element.addEventListener('wheel', wheelZoom, { passive: false });
    return () => {
      element.removeEventListener('wheel', wheelZoom);
      cancelAnimationFrame(wheelFrame);
    };
  });

  $effect(() => {
    const file = src;
    if (typeof file === 'string') return;
    let closed = false;
    let task: PdfTask | undefined;
    void Promise.all([import('../lib/pdf'), file.arrayBuffer()]).then(async ([reader, data]) => {
      if (closed) return;
      task = reader.openPdf(data, onerror);
      const document = await task.promise;
      if (!closed) pdf = document;
    }).catch(() => { if (!closed) onerror(); });
    return () => {
      closed = true;
      void task?.destroy();
    };
  });

  $effect(() => {
    const document = pdf;
    const number = page;
    if (!document || !(image instanceof HTMLCanvasElement)) return;
    const canvas = image;
    const controller = new AbortController();
    const { signal } = controller;
    zoom = 1;
    aspect = 0;
    viewport.scrollTo(0, 0);
    void document.render(number, canvas, signal)
      .then(ratio => { if (!signal.aborted) aspect = ratio; })
      .catch(() => { if (!signal.aborted) onerror(); });
    return () => controller.abort();
  });

  $effect(() => {
    if (aspect) return;
    const timer = setTimeout(onerror, 45_000);
    return () => clearTimeout(timer);
  });

  function changeZoom(next: number, x?: number, y?: number) {
    const level = Math.min(maxZoom, Math.max(1, next));
    if (!image || !imageWidth || level === zoom) return;

    const frame = viewport.getBoundingClientRect();
    const anchorX = x ?? frame.left + width / 2;
    const anchorY = y ?? frame.top + height / 2;
    const before = image.getBoundingClientRect();
    const relativeX = (anchorX - before.left) / before.width;
    const relativeY = (anchorY - before.top) / before.height;

    // Measure the resized image before restoring the point under the cursor.
    flushSync(() => { zoom = level; });
    const after = image.getBoundingClientRect();
    viewport.scrollLeft += after.left + relativeX * after.width - anchorX;
    viewport.scrollTop += after.top + relativeY * after.height - anchorY;
  }

  function wheelZoom(event: WheelEvent) {
    if (!event.deltaY) return;
    event.preventDefault();
    const delta = event.deltaMode === WheelEvent.DOM_DELTA_PIXEL ? event.deltaY / 100 : event.deltaY;
    // Trackpads can send several events per frame. Measure the layout only once.
    wheelDelta += Math.max(-2, Math.min(2, delta));
    if (wheelFrame) return;
    wheelFrame = requestAnimationFrame(() => {
      changeZoom(zoom * zoomStep ** -wheelDelta, event.clientX, event.clientY);
      wheelFrame = 0;
      wheelDelta = 0;
    });
  }

  function startDrag(event: PointerEvent) {
    if (zoom === 1 || event.pointerType !== 'mouse' || event.button !== 0 || event.target !== image) return;
    viewport.setPointerCapture(event.pointerId);
    drag = {
      pointer: event.pointerId, x: event.clientX, y: event.clientY,
      left: viewport.scrollLeft, top: viewport.scrollTop,
    };
  }

  function moveDrag(event: PointerEvent) {
    if (!drag || drag.pointer !== event.pointerId) return;
    viewport.scrollLeft = drag.left + drag.x - event.clientX;
    viewport.scrollTop = drag.top + drag.y - event.clientY;
  }
</script>

<div class="zoom-tools" role="group" aria-label="Vista del documento">
  {#if pdf && pdf.numPages > 1}
    <div class="page-tools">
      <button class="icon-button" type="button" aria-label="Página anterior" disabled={page === 1}
        onclick={() => page--}><ChevronLeft size={16} /></button>
      <span aria-live="polite">{page} / {pdf.numPages}</span>
      <button class="icon-button" type="button" aria-label="Página siguiente" disabled={page === pdf.numPages}
        onclick={() => page++}><ChevronRight size={16} /></button>
    </div>
  {/if}
  <button class="icon-button" type="button" aria-label="Alejar imagen" title="Alejar imagen"
    disabled={zoom === 1 || !imageWidth} onclick={() => changeZoom(zoom / zoomStep)}><Minus size={16} /></button>
  <button class="reset-zoom" type="button" aria-label="Ajustar imagen" title="Ajustar imagen"
    disabled={zoom === 1 || !imageWidth} onclick={() => changeZoom(1)}>{Math.round(zoom * 100)} %</button>
  <button class="icon-button" type="button" aria-label="Acercar imagen" title="Acercar imagen"
    disabled={zoom === maxZoom || !imageWidth} onclick={() => changeZoom(zoom * zoomStep)}><Plus size={16} /></button>
</div>
<div class="image-viewport" class:zoomed={zoom > 1} class:dragging={drag} role="region" aria-label="Imagen del documento"
  bind:this={viewport} bind:clientWidth={width} bind:clientHeight={height}
  onpointerdown={startDrag} onpointermove={moveDrag} onlostpointercapture={() => { drag = undefined; }}>
  <div class="image-area">
    {#if !aspect}<span class="quiet" role="status">Preparando vista previa…</span>{/if}
    {#if typeof src === 'string'}
      <img bind:this={image} {src} {alt} {onerror} referrerpolicy="no-referrer" draggable="false" decoding="async"
        style:width={imageWidth + 'px'} onload={() => { if (image instanceof HTMLImageElement) aspect = image.naturalWidth / image.naturalHeight; }} />
    {:else}
      <canvas bind:this={image} aria-label={alt} style:width={imageWidth + 'px'}></canvas>
    {/if}
  </div>
</div>

<style>
  .zoom-tools { display: flex; align-items: center; justify-content: flex-end; gap: 4px; flex-wrap: wrap; }
  .page-tools { display: flex; align-items: center; gap: 6px; margin-right: auto; font-size: 13px; font-variant-numeric: tabular-nums; }
  .reset-zoom { min-width: 62px; min-height: 32px; border-radius: 5px; font-size: 13px; font-variant-numeric: tabular-nums; }
  .reset-zoom:hover:not(:disabled) { background: var(--hover-warm); }
  .reset-zoom:disabled { opacity: 1; }
  .image-viewport {
    height: min(68dvh, 760px); min-height: min(30dvh, 180px); overflow: auto; overscroll-behavior: contain;
    border: 1px solid var(--line); border-radius: 8px; background: #f1f0e9;
  }
  .image-area { position: relative; display: grid; place-items: center; width: max-content; min-width: 100%; min-height: 100%; }
  .quiet { position: absolute; }
  img, canvas { display: block; max-width: none; user-select: none; }
  .zoomed :is(img, canvas) { cursor: grab; }
  .dragging, .dragging :is(img, canvas) { cursor: grabbing; }
</style>
