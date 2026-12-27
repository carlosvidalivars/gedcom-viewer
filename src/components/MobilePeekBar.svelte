<script lang="ts">
  import ArrowDown from '@lucide/svelte/icons/arrow-down';
  import ArrowUp from '@lucide/svelte/icons/arrow-up';
  import ChevronUp from '@lucide/svelte/icons/chevron-up';
  import Crosshair from '@lucide/svelte/icons/crosshair';
  import FileText from '@lucide/svelte/icons/file-text';
  import Heart from '@lucide/svelte/icons/heart';
  import X from '@lucide/svelte/icons/x';
  import { displayName, life, lifespanAge } from '../lib/format';
  import { shortPersonName, type ConnectedRelatives } from '../lib/mobile-tree';
  import type { Details, Direction, TreeNode } from '../lib/types';

  let {
    node,
    details,
    root,
    flags,
    relatives,
    expand,
    focus,
    branch,
    jump,
    close,
  }: {
    node?: TreeNode;
    details?: Details;
    root: string;
    flags: Direction[];
    relatives: ConnectedRelatives;
    expand: () => void;
    focus: () => void;
    branch: (direction: Direction) => void;
    jump: (target: TreeNode) => void;
    close: () => void;
  } = $props();

  const person = $derived(details ?? node);
  const birthDate = $derived(details?.events.find(e => e.kind === 'BIRT')?.date ?? node?.birth ?? '');
  const deathDate = $derived(details?.events.find(e => e.kind === 'DEAT')?.date ?? node?.death ?? '');
  const lifeSummary = $derived(life(birthDate, deathDate));
  const ageLabel = $derived(lifespanAge(birthDate, deathDate));
  const isFocus = $derived((person?.id ?? '') === root);
  const hasJumps = $derived(relatives.parents.length > 0 || relatives.partners.length > 0 || relatives.children.length > 0);

  let dragY = $state(0);
  let dragging = $state(false);
  let swipe: { x: number; y: number; at: number } | undefined;

  function beginSwipe(event: TouchEvent) {
    if (event.touches.length !== 1) {
      swipe = undefined;
      return;
    }
    const finger = event.touches[0];
    swipe = { x: finger.clientX, y: finger.clientY, at: event.timeStamp };
  }

  function moveSwipe(event: TouchEvent) {
    if (!swipe || event.touches.length !== 1) return;
    const finger = event.touches[0];
    const dx = finger.clientX - swipe.x;
    const dy = finger.clientY - swipe.y;
    if (!dragging && Math.abs(dy) < 8) return;
    if (!dragging && Math.abs(dx) > Math.abs(dy)) {
      swipe = undefined;
      return;
    }
    dragging = true;
    if (event.cancelable) event.preventDefault();
    dragY = dy < 0 ? Math.max(-56, dy * 0.65) : Math.min(220, dy);
  }

  function endSwipe(event: TouchEvent) {
    const start = swipe;
    swipe = undefined;
    if (!start || !dragging) {
      dragging = false;
      dragY = 0;
      return;
    }
    const finger = event.changedTouches[0];
    const dy = finger ? finger.clientY - start.y : dragY;
    const elapsed = Math.max(16, event.timeStamp - start.at);
    const velocity = dy / elapsed;
    dragging = false;
    dragY = 0;
    if (dy < -36 || velocity < -0.45) {
      expand();
    } else if (dy > 48 || velocity > 0.45) {
      close();
    }
  }

  function swipeAction(node: HTMLElement) {
    const cancel = () => { swipe = undefined; dragging = false; dragY = 0; };
    node.addEventListener('touchstart', beginSwipe, { passive: true });
    node.addEventListener('touchmove', moveSwipe, { passive: false });
    node.addEventListener('touchend', endSwipe, { passive: true });
    node.addEventListener('touchcancel', cancel, { passive: true });
    return {
      destroy() {
        node.removeEventListener('touchstart', beginSwipe);
        node.removeEventListener('touchmove', moveSwipe);
        node.removeEventListener('touchend', endSwipe);
        node.removeEventListener('touchcancel', cancel);
      },
    };
  }
</script>

{#if person}
  <section
    class="mobile-peek"
    class:is-dragging={dragging}
    aria-label="Resumen de persona seleccionada"
    style={dragY !== 0 ? `transform: translateY(${Math.round(dragY)}px)` : undefined}
  >
    <div
      class="peek-drag-zone"
      role="presentation"
      use:swipeAction
    >
      <span class="peek-handle" aria-hidden="true"></span>
      <div class="peek-head">
        <button type="button" class="peek-identity" onclick={expand}>
          <strong>{displayName(person)}</strong>
          {#if lifeSummary || ageLabel}
            <small>{lifeSummary}{#if ageLabel}{lifeSummary ? ' · ' : ''}{ageLabel}{/if}</small>
          {/if}
        </button>
        <div class="peek-head-actions">
          <button type="button" class="icon-button peek-expand-btn" aria-label="Abrir ficha completa" title="Abrir ficha completa" onclick={expand}>
            <ChevronUp size={18} />
          </button>
          <button type="button" class="icon-button peek-close-btn" aria-label="Cerrar resumen" onclick={close}>
            <X size={17} />
          </button>
        </div>
      </div>
    </div>

    <div class="peek-actions">
      <button type="button" class="focus-button peek-action-btn" onclick={focus} disabled={isFocus}>
        <Crosshair size={15} /> {isFocus ? 'Persona central' : 'Centrar aquí'}
      </button>
      <button type="button" class="secondary-button peek-action-btn" onclick={expand}>
        <FileText size={15} /> Ver ficha
      </button>
      {#if node?.canUp}
        <button
          type="button"
          class="icon-button branch-button peek-branch-btn"
          title={(!node.upFamilies.length || flags.includes('up')) ? 'Expandir ascendencia' : 'Contraer ascendencia'}
          aria-label={(!node.upFamilies.length || flags.includes('up')) ? 'Expandir ascendencia' : 'Contraer ascendencia'}
          aria-expanded={flags.includes('up')}
          onclick={() => branch('up')}
        >
          <ArrowUp size={16} class={(!node.upFamilies.length || flags.includes('up')) ? 'muted' : ''} />
        </button>
      {/if}
      {#if node?.canDown}
        <button
          type="button"
          class="icon-button branch-button peek-branch-btn"
          title={(!node.downFamilies.length || flags.includes('down')) ? 'Expandir descendencia' : 'Contraer descendencia'}
          aria-label={(!node.downFamilies.length || flags.includes('down')) ? 'Expandir descendencia' : 'Contraer descendencia'}
          aria-expanded={flags.includes('down')}
          onclick={() => branch('down')}
        >
          <ArrowDown size={16} class={(!node.downFamilies.length || flags.includes('down')) ? 'muted' : ''} />
        </button>
      {/if}
    </div>

    {#if hasJumps}
      <div class="peek-jumps" role="group" aria-label="Saltar a familiar conectado">
        {#each relatives.parents as parent (parent.key)}
          <button type="button" class="peek-chip is-parent" onclick={() => jump(parent)}>
            <ArrowUp size={12} /><span>{shortPersonName(displayName(parent))}</span>
          </button>
        {/each}
        {#each relatives.partners as partner (partner.key)}
          <button type="button" class="peek-chip is-partner" onclick={() => jump(partner)}>
            <Heart size={12} /><span>{shortPersonName(displayName(partner))}</span>
          </button>
        {/each}
        {#each relatives.children as child (child.key)}
          <button type="button" class="peek-chip is-child" onclick={() => jump(child)}>
            <ArrowDown size={12} /><span>{shortPersonName(displayName(child))}</span>
          </button>
        {/each}
      </div>
    {/if}
  </section>
{/if}
