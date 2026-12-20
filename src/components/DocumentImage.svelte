<script lang="ts">
  import { flushSync, onMount } from 'svelte';
  import Minus from '@lucide/svelte/icons/minus';
  import Plus from '@lucide/svelte/icons/plus';

  let { src, alt, onerror }: { src: string; alt: string; onerror: () => void } = $props();

  const maxZoom = 8;
  const zoomStep = 1.25;
  let zoom = $state(1);
  let viewport: HTMLDivElement;
  let image: HTMLImageElement;
  let width = $state(0);
  let height = $state(0);
  let aspect = $state(0);
  let drag = $state<{ pointer: number; x: number; y: number; left: number; top: number }>();
  const imageWidth = $derived(Math.min(width, height * aspect) * zoom);

  onMount(() => {
    const element = viewport;
    element.addEventListener('wheel', wheelZoom, { passive: false });
    return () => element.removeEventListener('wheel', wheelZoom);
  });

  function changeZoom(next: number, x?: number, y?: number) {
    const level = Math.min(maxZoom, Math.max(1, next));
    if (!imageWidth || level === zoom) return;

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
    changeZoom(zoom * zoomStep ** -Math.max(-2, Math.min(2, delta)), event.clientX, event.clientY);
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

<div class="zoom-tools" role="group" aria-label="Zoom de la imagen">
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
    <img bind:this={image} {src} {alt} {onerror} referrerpolicy="no-referrer" draggable="false"
      style:width={imageWidth + 'px'} onload={() => { aspect = image.naturalWidth / image.naturalHeight; }} />
  </div>
</div>

<style>
  .zoom-tools { display: flex; align-items: center; gap: 4px; align-self: flex-end; }
  .reset-zoom { min-width: 62px; min-height: 32px; border-radius: 5px; font-size: 13px; font-variant-numeric: tabular-nums; }
  .reset-zoom:hover:not(:disabled) { background: var(--hover-warm); }
  .reset-zoom:disabled { opacity: 1; }
  .image-viewport {
    height: min(68dvh, 760px); min-height: min(30dvh, 180px); overflow: auto; overscroll-behavior: contain;
    border: 1px solid var(--line); border-radius: 8px; background: #f1f0e9;
  }
  .image-area { display: grid; place-items: center; width: max-content; min-width: 100%; min-height: 100%; }
  img { display: block; max-width: none; user-select: none; }
  .zoomed img { cursor: grab; }
  .dragging, .dragging img { cursor: grabbing; }
</style>
