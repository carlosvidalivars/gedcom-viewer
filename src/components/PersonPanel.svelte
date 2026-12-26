<script lang="ts">
  import { tick } from 'svelte';
  import ArrowDown from '@lucide/svelte/icons/arrow-down';
  import ArrowLeft from '@lucide/svelte/icons/arrow-left';
  import ArrowRight from '@lucide/svelte/icons/arrow-right';
  import ArrowUp from '@lucide/svelte/icons/arrow-up';
  import CalendarDays from '@lucide/svelte/icons/calendar-days';
  import Crosshair from '@lucide/svelte/icons/crosshair';
  import FileText from '@lucide/svelte/icons/file-text';
  import Fingerprint from '@lucide/svelte/icons/fingerprint-pattern';
  import GitBranch from '@lucide/svelte/icons/git-branch';
  import MapPin from '@lucide/svelte/icons/map-pin';
  import X from '@lucide/svelte/icons/x';
  import Attachments from './Attachments.svelte';
  import SourceDocumentDialog from './SourceDocumentDialog.svelte';
  import { cardDate, displayName, eventNames, life, lifespanAge } from '../lib/format';
  import { externalMedia, fetchMedia, isImage } from '../lib/github';
  import type { RepositoryContext } from '../lib/github';
  import { describeKinship } from '../lib/kinship';
  import type { LocalMedia } from '../lib/photo-source';
  import type { Details, Direction, Evidence, Kinship, TreeNode } from '../lib/types';

  let { details, root, node, flags, context, path, findLocalMedia, canBack = false, canForward = false, goBack, goForward, select, focus, branch, calculate, close }: {
    details?: Details; root: string; node?: TreeNode; flags: Direction[]; context?: RepositoryContext;
    path?: Kinship; select: (id: string) => void; focus: () => void; branch: (direction: Direction) => void;
    findLocalMedia: LocalMedia; canBack?: boolean; canForward?: boolean; goBack?: () => void; goForward?: () => void;
    calculate: () => void; close: () => void;
  } = $props();

  type Source = Evidence['sources'][number];
  let openSource = $state.raw<Source>();
  let sourceButton: HTMLButtonElement | undefined;
  let portraitUrl = $state<string>();

  async function closeSource() {
    const opener = sourceButton;
    openSource = undefined;
    await tick();
    opener?.focus({ preventScroll: true });
  }

  const birth = $derived(details?.events.find(event => event.kind === 'BIRT'));
  const death = $derived(details?.events.find(event => event.kind === 'DEAT'));
  const otherEvents = $derived(details?.events.filter(event => event !== birth && event !== death) ?? []);
  const ageLabel = $derived(lifespanAge(birth?.date ?? '', death?.date ?? ''));
  const kinshipSummary = $derived(describeKinship(path));

  // Load a crisp avatar portrait for the profile header when available.
  $effect(() => {
    const primaryPath = node?.portraits?.[0] ?? details?.media.find(m => isImage(m.path))?.path;
    const repoContext = context;
    const localLookup = findLocalMedia;
    portraitUrl = undefined;
    if (!primaryPath) return;

    const remote = externalMedia(primaryPath);
    if (remote) {
      portraitUrl = remote;
      return;
    }

    const controller = new AbortController();
    let objectUrl: string | undefined;

    void (async () => {
      try {
        if (repoContext && (repoContext.repo.auth === 'anonymous' || repoContext.token)) {
          const result = await fetchMedia(repoContext, { path: primaryPath, title: '' }, controller.signal);
          if (controller.signal.aborted) return;
          objectUrl = URL.createObjectURL(result.blob);
          portraitUrl = objectUrl;
        } else {
          const file = localLookup(primaryPath);
          if (!file || controller.signal.aborted) return;
          objectUrl = URL.createObjectURL(file);
          portraitUrl = objectUrl;
        }
      } catch {
        // Ignore portrait load errors in profile header
      }
    })();

    return () => {
      controller.abort();
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  });

  let panelEl: HTMLElement | undefined;
  let dragY = $state(0);
  let draggingSheet = $state(false);
  let swipeStart: { x: number; y: number; at: number } | undefined;

  function portraitSheet() {
    return matchMedia('(max-width: 680px) and (orientation: portrait)').matches;
  }

  function beginSwipe(event: TouchEvent, requireScrollTop = false) {
    if (event.touches.length !== 1 || !portraitSheet()) {
      swipeStart = undefined;
      return;
    }
    if (requireScrollTop && (panelEl?.scrollTop ?? 0) > 2) {
      swipeStart = undefined;
      return;
    }
    const finger = event.touches[0];
    swipeStart = { x: finger.clientX, y: finger.clientY, at: event.timeStamp };
  }

  function moveSwipe(event: TouchEvent) {
    if (!swipeStart || event.touches.length !== 1) return;
    const finger = event.touches[0];
    const dx = finger.clientX - swipeStart.x;
    const dy = finger.clientY - swipeStart.y;
    if (!draggingSheet) {
      if (dy < 8) {
        if (dy < -8) swipeStart = undefined;
        return;
      }
      if (Math.abs(dx) > dy) {
        swipeStart = undefined;
        return;
      }
      draggingSheet = true;
    }
    if (event.cancelable) event.preventDefault();
    dragY = Math.max(0, dy);
  }

  function endSwipe(event: TouchEvent) {
    const start = swipeStart;
    swipeStart = undefined;
    if (!start || !draggingSheet) {
      draggingSheet = false;
      dragY = 0;
      return;
    }
    const finger = event.changedTouches[0];
    const down = finger ? finger.clientY - start.y : dragY;
    const elapsed = Math.max(16, event.timeStamp - start.at);
    const velocity = down / elapsed;
    draggingSheet = false;
    dragY = 0;
    if (down > 90 || (down > 36 && velocity > 0.45)) close();
  }
</script>

{#snippet sourceEntry(source: Source)}
  {@const links = [...new Set(source.links.map(externalMedia).filter(link => link !== undefined))]}
  <div class="source-entry">
    {#if source.media.length || links.length}
      <button class="link-row" type="button" aria-haspopup="dialog" onclick={(event) => {
        sourceButton = event.currentTarget;
        openSource = { ...source, links };
      }}>
        <FileText size={15} /><span>{source.title}</span><ArrowRight size={14} />
      </button>
    {:else}
      <p>{source.title}</p>
    {/if}
  </div>
{/snippet}

<aside
  bind:this={panelEl}
  class="person-panel"
  class:is-dragging={draggingSheet}
  aria-label="Ficha de persona"
  style={dragY > 0 ? `transform: translateY(${Math.round(dragY)}px)` : undefined}
>
  <div
    class="panel-bar"
    role="presentation"
    ontouchstart={(event) => beginSwipe(event, false)}
    ontouchmove={moveSwipe}
    ontouchend={endSwipe}
    ontouchcancel={() => { swipeStart = undefined; draggingSheet = false; dragY = 0; }}
  >
    <span><Fingerprint size={16} /> Ficha personal</span>
    <div class="panel-bar-actions">
      {#if goBack && goForward && (canBack || canForward)}
        <button type="button" class="icon-button" aria-label="Persona anterior (Alt+←)" title="Persona anterior (Alt+←)" disabled={!canBack} onclick={goBack}><ArrowLeft size={16} /></button>
        <button type="button" class="icon-button" aria-label="Persona siguiente (Alt+→)" title="Persona siguiente (Alt+→)" disabled={!canForward} onclick={goForward}><ArrowRight size={16} /></button>
      {/if}
      <button type="button" class="icon-button panel-close" aria-label="Cerrar ficha" onclick={close}><X size={17} /></button>
    </div>
  </div>
  {#if details}
    <div
      class="profile"
      role="presentation"
      ontouchstart={(event) => beginSwipe(event, true)}
      ontouchmove={moveSwipe}
      ontouchend={endSwipe}
      ontouchcancel={() => { swipeStart = undefined; draggingSheet = false; dragY = 0; }}
    >
      {#if portraitUrl}
        <img class="profile-avatar" src={portraitUrl} alt={displayName(details)} referrerpolicy="no-referrer" onerror={() => { portraitUrl = undefined; }} />
      {/if}
      <h2>{displayName(details)}</h2>
      {#if details.alternateNames?.length}<p class="profile-alternate-names">{details.alternateNames.join(' · ')}</p>{/if}
      {#if birth?.date || death?.date}
        <p class="profile-dates">
          {life(birth?.date ?? '', death?.date ?? '')}{#if ageLabel} · <span class="profile-age">{ageLabel}</span>{/if}
        </p>
      {/if}
      <div class="profile-actions">
        <button class="focus-button" type="button" onclick={focus} disabled={details.id === root}><Crosshair size={16} /> {details.id === root ? 'Persona central' : 'Centrar aquí'}</button>
        {#if node?.canUp}<button class="icon-button branch-button" type="button" title={(!node.upFamilies.length || flags.includes('up')) ? 'Expandir ascendencia' : 'Contraer ascendencia'} aria-label={(!node.upFamilies.length || flags.includes('up')) ? 'Expandir ascendencia' : 'Contraer ascendencia'} onclick={() => branch('up')}><ArrowUp size={16} class={(!node.upFamilies.length || flags.includes('up')) ? 'muted' : ''} /></button>{/if}
        {#if node?.canDown}<button class="icon-button branch-button" type="button" title={(!node.downFamilies.length || flags.includes('down')) ? 'Expandir descendencia' : 'Contraer descendencia'} aria-label={(!node.downFamilies.length || flags.includes('down')) ? 'Expandir descendencia' : 'Contraer descendencia'} onclick={() => branch('down')}><ArrowDown size={16} class={(!node.downFamilies.length || flags.includes('down')) ? 'muted' : ''} /></button>{/if}
      </div>
    </div>

    {#if birth || death || otherEvents.length}
      <section>
        <h3>Datos biográficos</h3>
        {#each [birth, death, ...otherEvents].filter(Boolean) as event}
          {#if event}
            <div class="event-row">
              <div class="event-icon">{#if event.place}<MapPin size={15} />{:else}<CalendarDays size={15} />{/if}</div>
              <div><strong>{eventNames[event.kind] ?? event.kind}</strong>
                <div>{[cardDate(event.date), event.value].filter(Boolean).join(' · ')}</div>
                {#if event.place}<div>{event.place}</div>{/if}
              </div>
            </div>
          {/if}
        {/each}
      </section>
    {/if}

    {#if details.families.length}
      <section>
        <h3>Familia</h3>
        {#each details.families as family (family.id + family.role)}
          <div class="family-group">
            {#if family.adults.length}
              <h4>{family.role === 'child' ? 'Progenitores' : 'Pareja'}</h4>
              {#each family.adults as person (person.id)}
                <button class="link-row" type="button" onclick={() => select(person.id)}><span>{displayName(person)}</span><ArrowRight size={14} /></button>
              {/each}
            {/if}
            {#each family.events as event}
              <p class="family-event">{[eventNames[event.kind] ?? event.kind, cardDate(event.date), event.place, event.value].filter(Boolean).join(' · ')}</p>
            {/each}
            {#if family.children.length}
              <h4>{family.role === 'child' ? 'Hermanos' : 'Hijos'}</h4>
              {#each family.children as person (person.id)}
                <button class="link-row" type="button" onclick={() => select(person.id)}><span>{displayName(person)}</span><ArrowRight size={14} /></button>
              {/each}
            {/if}
            {#if family.notes.length || family.sources.length || family.media.length}
              <details class="family-evidence"><summary>Notas y fuentes de la familia</summary>
                {#each family.notes as note}<p class="note">{note}</p>{/each}
                <Attachments media={family.media} {context} {findLocalMedia} />
                {#each family.sources as source (source.id)}
                  {@render sourceEntry(source)}
                {/each}
              </details>
            {/if}
          </div>
        {/each}
      </section>
    {/if}

    {#if details.id !== root}
      <section>
        <button class="focus-button kinship" type="button" onclick={calculate}><GitBranch size={16} /> Ver parentesco con la persona central</button>
        {#if path}
          {#if path.length}
            {#if kinshipSummary}
              <div class="kinship-badge">
                <strong>{kinshipSummary}</strong>
                <span>{path.length - 1} {path.length - 1 === 1 ? 'paso' : 'pasos'}</span>
              </div>
            {/if}
            <ol class="kinship-steps">
              {#each path as step (step.id)}
                <li><button class="link-row" type="button" onclick={() => select(step.id)}><span>{displayName(step)}</span><ArrowRight size={14} /></button><small>{step.relation}</small></li>
              {/each}
            </ol>
          {:else}<p class="quiet">No se encontró un vínculo familiar.</p>{/if}
        {/if}
      </section>
    {/if}

    {#if details.notes.length}
      <section><h3>Notas</h3>{#each details.notes as note}<p class="note">{note}</p>{/each}</section>
    {/if}
    {#if details.media.length}
      <section><h3>Fotografías y documentos</h3><Attachments media={details.media} {context} {findLocalMedia} /></section>
    {/if}
    {#if details.sources.length}
      <section><h3>Fuentes</h3>{#each details.sources as source (source.id)}
        {@render sourceEntry(source)}
      {/each}</section>
    {/if}
    <div class="panel-id">ID GEDCOM · {details.id}</div>
  {:else}
    <div class="panel-placeholder">Selecciona una persona en el árbol o en la búsqueda.</div>
  {/if}
</aside>

{#if openSource}
  <SourceDocumentDialog title={openSource.title} media={openSource.media} links={openSource.links}
    {context} {findLocalMedia} dismiss={closeSource} />
{/if}
