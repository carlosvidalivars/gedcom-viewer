<script lang="ts">
  import { flushSync, onMount } from 'svelte';
  import type { PdfTask } from '../lib/pdf';
  import ChevronLeft from '@lucide/svelte/icons/chevron-left';
  import ChevronRight from '@lucide/svelte/icons/chevron-right';
  import Minus from '@lucide/svelte/icons/minus';
  import Plus from '@lucide/svelte/icons/plus';
  import RotateCw from '@lucide/svelte/icons/rotate-cw';

  let { src, alt, onerror }: { src: string | Blob; alt: string; onerror: () => void } = $props();

  const maxZoom = 8;
  const zoomStep = 1.25;
  let zoom = $state(1);
  let rotation = $state(0);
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
  const rotated = $derived(rotation % 180 !== 0);
  const imageWidth = $derived.by(() => {
    if (!width || !height || !aspect) return 0;
    const fit = rotated ? Math.min(height, width * aspect) : Math.min(width, height * aspect);
    return fit * zoom;
  });
  const imageHeight = $derived(aspect ? imageWidth / aspect : 0);
  const stageWidth = $derived(rotated ? imageHeight : imageWidth);
  const stageHeight = $derived(rotated ? imageWidth : imageHeight);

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
    // Plain wheel/trackpad scrolling pans the document; Ctrl/Cmd + wheel (or
    // trackpad pinch) zooms around the pointer.
    if (!event.ctrlKey && !event.metaKey) return;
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

  function viewportKeys(event: KeyboardEvent) {
    if (!pdf || pdf.numPages <= 1) return;
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    if (event.key === 'ArrowLeft' && page > 1) {
      event.preventDefault();
      page--;
    } else if (event.key === 'ArrowRight' && page < pdf.numPages) {
      event.preventDefault();
      page++;
    }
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
  <button class="icon-button" type="button" aria-label="Rotar 90°" title="Rotar 90°"
    disabled={!imageWidth} onclick={() => { rotation = (rotation + 90) % 360; }}><RotateCw size={16} /></button>
</div>
<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
<div class="image-viewport" class:zoomed={zoom > 1} class:dragging={drag} role="region" tabindex="0"
  aria-label="Imagen del documento. Usa las flechas para cambiar de página y Ctrl o Cmd más rueda para ampliar."
  bind:this={viewport} bind:clientWidth={width} bind:clientHeight={height}
  onkeydown={viewportKeys}
  onpointerdown={startDrag} onpointermove={moveDrag} onlostpointercapture={() => { drag = undefined; }}>
  <div class="image-area">
    {#if !aspect}<span class="quiet" role="status">Preparando vista previa…</span>{/if}
    <div class="image-stage"
      style:width={stageWidth ? stageWidth + 'px' : undefined}
      style:height={stageHeight ? stageHeight + 'px' : undefined}>
      {#if typeof src === 'string'}
        <img bind:this={image} {src} {alt} {onerror} referrerpolicy="no-referrer" draggable="false" decoding="async"
          style:width={imageWidth + 'px'}
          style:height={imageHeight ? imageHeight + 'px' : undefined}
          style:transform={`rotate(${rotation}deg)`}
          onload={() => { if (image instanceof HTMLImageElement) aspect = image.naturalWidth / image.naturalHeight; }} />
      {:else}
        <canvas bind:this={image} aria-label={alt}
          style:width={imageWidth + 'px'}
          style:height={imageHeight ? imageHeight + 'px' : undefined}
          style:transform={`rotate(${rotation}deg)`}></canvas>
      {/if}
    </div>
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
  .image-stage { position: relative; display: grid; place-items: center; flex: none; }
  .quiet { position: absolute; }
  img, canvas { display: block; max-width: none; user-select: none; transform-origin: center center; }
  .zoomed :is(img, canvas) { cursor: grab; }
  .dragging, .dragging :is(img, canvas) { cursor: grabbing; }
</style>
