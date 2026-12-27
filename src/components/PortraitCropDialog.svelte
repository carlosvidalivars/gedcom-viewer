<script lang="ts">
  import { onMount } from 'svelte';
  import Crop from '@lucide/svelte/icons/crop';
  import Minus from '@lucide/svelte/icons/minus';
  import Plus from '@lucide/svelte/icons/plus';
  import RotateCcw from '@lucide/svelte/icons/rotate-ccw';
  import X from '@lucide/svelte/icons/x';
  import {
    clearManualPortraitFocus,
    frameFromManual,
    portraitImageCss,
    setManualPortraitFocus,
    type ManualPortraitFocus,
    type PortraitFrame,
  } from '../lib/portrait-framing';

  let {
    personId,
    personName,
    path,
    imageUrl,
    currentFrame,
    hasManualOverride,
    dismiss,
  }: {
    personId: string;
    personName: string;
    path: string;
    imageUrl: string;
    currentFrame: PortraitFrame;
    hasManualOverride: boolean;
    dismiss: () => void;
  } = $props();

  const sourceLabels: Record<PortraitFrame['source'], string> = {
    manual: 'Encuadre manual',
    gedcom: 'Recorte GEDCOM',
    face: 'Rostro detectado',
    saliency: 'Encuadre automático',
    'upper-portrait': 'Encuadre superior',
  };

  let dialogEl: HTMLDialogElement;
  let stageEl: HTMLDivElement;

  const naturalWidth = $derived(Math.max(1, currentFrame.naturalWidth));
  const naturalHeight = $derived(Math.max(1, currentFrame.naturalHeight));
  const initialZoom = $derived(
    Math.min(4, Math.max(1, Math.min(naturalWidth, naturalHeight) / Math.max(1, currentFrame.sSize))),
  );

  let focusX = $state(0.5);
  let focusY = $state(0.3);
  let zoom = $state(1);
  let dragging = $state(false);
  let dragOrigin: { clientX: number; clientY: number; focusX: number; focusY: number; sSize: number } | undefined;

  const previewFrame = $derived(frameFromManual(naturalWidth, naturalHeight, { x: focusX, y: focusY, zoom }));
  const previewCss = $derived(portraitImageCss(previewFrame));

  function clampFocus(x: number, y: number, nextZoom: number): ManualPortraitFocus {
    const minSide = Math.min(naturalWidth, naturalHeight);
    const sSize = minSide / Math.min(4, Math.max(1, nextZoom));
    const halfX = (sSize / 2) / naturalWidth;
    const halfY = (sSize / 2) / naturalHeight;
    return {
      x: Math.min(1 - halfX, Math.max(halfX, x)),
      y: Math.min(1 - halfY, Math.max(halfY, y)),
      zoom: Math.min(4, Math.max(1, nextZoom)),
    };
  }

  onMount(() => {
    const initial = clampFocus(currentFrame.focalX, currentFrame.focalY, initialZoom);
    focusX = initial.x;
    focusY = initial.y;
    zoom = initial.zoom;
    if (!dialogEl.open) dialogEl.showModal();
  });

  function onPointerDown(event: PointerEvent) {
    if (event.button !== 0 && event.pointerType === 'mouse') return;
    stageEl.setPointerCapture(event.pointerId);
    dragging = true;
    dragOrigin = {
      clientX: event.clientX,
      clientY: event.clientY,
      focusX: previewFrame.focalX,
      focusY: previewFrame.focalY,
      sSize: previewFrame.sSize,
    };
  }

  function onPointerMove(event: PointerEvent) {
    if (!dragging || !dragOrigin) return;
    const stageSize = Math.max(1, stageEl.clientWidth);
    const dx = event.clientX - dragOrigin.clientX;
    const dy = event.clientY - dragOrigin.clientY;
    const nextX = dragOrigin.focusX - (dx * dragOrigin.sSize) / (stageSize * naturalWidth);
    const nextY = dragOrigin.focusY - (dy * dragOrigin.sSize) / (stageSize * naturalHeight);
    const clamped = clampFocus(nextX, nextY, zoom);
    focusX = clamped.x;
    focusY = clamped.y;
  }

  function onPointerUp(event: PointerEvent) {
    if (dragging && stageEl.hasPointerCapture(event.pointerId)) {
      stageEl.releasePointerCapture(event.pointerId);
    }
    dragging = false;
    dragOrigin = undefined;
  }

  function updateZoom(next: number) {
    const clamped = clampFocus(previewFrame.focalX, previewFrame.focalY, next);
    focusX = clamped.x;
    focusY = clamped.y;
    zoom = clamped.zoom;
  }

  function onWheel(event: WheelEvent) {
    event.preventDefault();
    const factor = event.deltaY < 0 ? 1.08 : 1 / 1.08;
    updateZoom(zoom * factor);
  }

  function save() {
    setManualPortraitFocus(personId, path, {
      x: previewFrame.focalX,
      y: previewFrame.focalY,
      zoom,
    });
    dialogEl.close();
  }

  function resetToAuto() {
    clearManualPortraitFocus(personId, path);
    dialogEl.close();
  }
</script>

<dialog
  bind:this={dialogEl}
  class="portrait-crop-dialog"
  aria-labelledby="portrait-crop-title"
  onclose={dismiss}
  onclick={(event) => { if (event.target === dialogEl) dialogEl.close(); }}
>
  <div class="dialog-head">
    <div class="dialog-mark"><Crop size={20} /></div>
    <button type="button" class="icon-button" aria-label="Cerrar" onclick={() => dialogEl.close()}><X size={18} /></button>
  </div>

  <h2 id="portrait-crop-title">Encuadrar retrato</h2>
  <p class="quiet">
    Arrastra la foto para centrar el rostro de <strong>{personName}</strong>.
    <span class="portrait-source-pill">{sourceLabels[currentFrame.source]}</span>
  </p>

  <div class="crop-workspace">
    <div
      bind:this={stageEl}
      class="crop-stage"
      class:is-dragging={dragging}
      role="application"
      aria-label="Área de encuadre del retrato. Arrastra para mover y usa el control de zoom."
      onpointerdown={onPointerDown}
      onpointermove={onPointerMove}
      onpointerup={onPointerUp}
      onpointercancel={onPointerUp}
      onwheel={onWheel}
    >
      <img src={imageUrl} alt="" draggable="false" style={previewCss} />
      <div class="crop-guide" aria-hidden="true"></div>
    </div>

    <div class="crop-previews" aria-label="Vista previa en tarjeta y ficha">
      <div class="crop-preview-item">
        <div class="crop-preview-box is-card">
          <img src={imageUrl} alt="" draggable="false" style={previewCss} />
        </div>
        <span>Tarjeta</span>
      </div>
      <div class="crop-preview-item">
        <div class="crop-preview-box is-avatar">
          <img src={imageUrl} alt="" draggable="false" style={previewCss} />
        </div>
        <span>Ficha</span>
      </div>
    </div>
  </div>

  <div class="crop-zoom-row">
    <button type="button" class="icon-button" aria-label="Alejar retrato" disabled={zoom <= 1} onclick={() => updateZoom(zoom - 0.2)}>
      <Minus size={15} />
    </button>
    <input
      type="range"
      min="1"
      max="4"
      step="0.05"
      aria-label="Ampliación del retrato"
      value={zoom}
      oninput={(event) => updateZoom(Number(event.currentTarget.value))}
    />
    <button type="button" class="icon-button" aria-label="Acercar retrato" disabled={zoom >= 4} onclick={() => updateZoom(zoom + 0.2)}>
      <Plus size={15} />
    </button>
    <span class="crop-zoom-val">{Math.round(zoom * 100)}%</span>
  </div>

  <div class="dialog-actions">
    {#if hasManualOverride}
      <button type="button" class="secondary-button crop-reset-btn" onclick={resetToAuto}>
        <RotateCcw size={14} /> Automático
      </button>
    {/if}
    <button type="button" class="secondary-button" onclick={() => dialogEl.close()}>Cancelar</button>
    <button type="button" class="primary-button" onclick={save}>Guardar encuadre</button>
  </div>
</dialog>
