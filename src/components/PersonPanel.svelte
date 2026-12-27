<script lang="ts">
  import { onDestroy, tick } from 'svelte';
  import ArrowDown from '@lucide/svelte/icons/arrow-down';
  import ArrowLeft from '@lucide/svelte/icons/arrow-left';
  import ArrowRight from '@lucide/svelte/icons/arrow-right';
  import ArrowUp from '@lucide/svelte/icons/arrow-up';
  import CalendarDays from '@lucide/svelte/icons/calendar-days';
  import Check from '@lucide/svelte/icons/check';
  import Crop from '@lucide/svelte/icons/crop';
  import Crosshair from '@lucide/svelte/icons/crosshair';
  import FileText from '@lucide/svelte/icons/file-text';
  import Fingerprint from '@lucide/svelte/icons/fingerprint-pattern';
  import GitBranch from '@lucide/svelte/icons/git-branch';
  import GitCompare from '@lucide/svelte/icons/git-compare';
  import Link2 from '@lucide/svelte/icons/link-2';
  import MapPin from '@lucide/svelte/icons/map-pin';
  import Printer from '@lucide/svelte/icons/printer';
  import Search from '@lucide/svelte/icons/search';
  import X from '@lucide/svelte/icons/x';
  import Attachments from './Attachments.svelte';
  import PortraitCropDialog from './PortraitCropDialog.svelte';
  import SourceDocumentDialog from './SourceDocumentDialog.svelte';
  import { cardDate, displayName, eventNames, formatEventAge, life, lifespanAge } from '../lib/format';
  import { externalMedia, fetchMedia, isImage } from '../lib/github';
  import type { RepositoryContext } from '../lib/github';
  import { describeKinship } from '../lib/kinship';
  import type { LocalMedia } from '../lib/photo-source';
  import {
    detectPortraitFrame,
    getManualPortraitFocus,
    onManualPortraitFocusChange,
    portraitImageCss,
    type PortraitFrame,
  } from '../lib/portrait-framing';
  import type { Details, Direction, Evidence, Kinship, PersonLabel, SearchResult, TreeNode } from '../lib/types';

  let { details, root, node, flags, context, path, findLocalMedia, searchPeople, compare, canBack = false, canForward = false, goBack, goForward, copyLink, select, focus, branch, calculate, close }: {
    details?: Details; root: string; node?: TreeNode; flags: Direction[]; context?: RepositoryContext;
    path?: Kinship; select: (id: string) => void; focus: () => void; branch: (direction: Direction) => void;
    searchPeople: (query: string) => Promise<SearchResult[]>;
    compare: (otherId: string, personId: string) => Promise<Kinship | undefined>;
    findLocalMedia: LocalMedia; canBack?: boolean; canForward?: boolean; goBack?: () => void; goForward?: () => void;
    copyLink?: () => Promise<boolean> | void;
    calculate: () => void; close: () => void;
  } = $props();

  type Source = Evidence['sources'][number];
  let openSource = $state.raw<Source>();
  let sourceButton: HTMLButtonElement | undefined;
  let linkCopied = $state(false);
  let copyTimer: ReturnType<typeof setTimeout> | undefined;
  let portraitUrl = $state<string>();
  let portraitUseCors = $state(true);
  let portraitImgEl = $state<HTMLImageElement>();
  let portraitFrame = $state<PortraitFrame>();
  let portraitFrameRequest = 0;
  let portraitFocusTick = $state(0);
  let cropDialogOpen = $state(false);
  let cropButton = $state<HTMLButtonElement>();
  let portraitController: AbortController | undefined;
  let portraitObjectUrl: string | undefined;
  let loadedPortraitKey = '';

  const stopPortraitFocusSync = onManualPortraitFocusChange(() => {
    portraitFocusTick++;
  });

  async function closeCropDialog() {
    const opener = cropButton;
    cropDialogOpen = false;
    await tick();
    opener?.focus({ preventScroll: true });
  }

  async function closeSource() {
    const opener = sourceButton;
    openSource = undefined;
    await tick();
    opener?.focus({ preventScroll: true });
  }

  const birth = $derived(details?.events.find(event => event.kind === 'BIRT'));
  const death = $derived(details?.events.find(event => event.kind === 'DEAT'));
  const otherEvents = $derived(details?.events.filter(event => event !== birth && event !== death) ?? []);
  const timelineEvents = $derived(details?.timeline ?? []);
  const datedTimeline = $derived(timelineEvents.filter(event => event.year !== undefined));
  const undatedTimeline = $derived(timelineEvents.filter(event => event.year === undefined));
  const hasBiographical = $derived(Boolean(timelineEvents.length || birth || death || otherEvents.length));
  const ageLabel = $derived(lifespanAge(birth?.date ?? '', death?.date ?? ''));

  async function handleCopyLink() {
    if (!copyLink) return;
    const ok = await copyLink();
    if (ok !== false) {
      linkCopied = true;
      clearTimeout(copyTimer);
      copyTimer = setTimeout(() => { linkCopied = false; }, 2200);
    }
  }

  function timelineDotClass(kind: string): string {
    if (kind === 'BIRT' || kind === 'BAPM' || kind === 'CHR') return 'is-birth';
    if (kind === 'MARR' || kind === 'ENGA' || kind === 'CHIL_BIRT' || kind === 'DIV') return 'is-family';
    if (kind === 'DEAT' || kind === 'BURI' || kind === 'CREM') return 'is-death';
    return '';
  }
  const kinshipSummary = $derived(describeKinship(path));
  const primaryPath = $derived(node?.portraits?.[0] ?? details?.media.find(m => isImage(m.path))?.path ?? '');
  const primaryGedcomCrop = $derived(
    primaryPath
      ? (node?.portraitCrops?.[primaryPath] ?? details?.media.find(m => m.path === primaryPath)?.crop)
      : undefined,
  );
  const manualFocus = $derived.by(() => {
    void portraitFocusTick;
    return details?.id && primaryPath ? getManualPortraitFocus(details.id, primaryPath) : undefined;
  });

  async function refreshPortraitFrame(img: HTMLImageElement | undefined) {
    if (!img || !img.complete || !img.naturalWidth || !img.naturalHeight) return;
    const ticket = ++portraitFrameRequest;
    const frame = await detectPortraitFrame(img, {
      manual: manualFocus,
      gedcomCrop: primaryGedcomCrop,
    });
    if (ticket === portraitFrameRequest) {
      portraitFrame = frame;
    }
  }

  $effect(() => {
    void manualFocus;
    void primaryGedcomCrop;
    const img = portraitImgEl;
    if (img && img.complete && img.naturalWidth > 0) {
      void refreshPortraitFrame(img);
    }
  });

  // Load a crisp avatar portrait for the profile header when available.
  // The key prevents layout/branch refreshes from blanking or re-fetching the avatar.
  $effect(() => {
    const path = primaryPath;
    const repoContext = context;
    const localLookup = findLocalMedia;
    const key = `${path}|${repoContext?.commit ?? ''}|${repoContext?.token ? '1' : '0'}`;
    if (key === loadedPortraitKey) return;
    loadedPortraitKey = key;
    portraitController?.abort();
    portraitController = undefined;
    if (portraitObjectUrl) {
      URL.revokeObjectURL(portraitObjectUrl);
      portraitObjectUrl = undefined;
    }
    portraitUrl = undefined;
    portraitUseCors = true;
    portraitFrame = undefined;
    portraitFrameRequest++;
    if (!path) return;

    const remote = externalMedia(path);
    if (remote) {
      portraitUrl = remote;
      return;
    }

    const controller = new AbortController();
    portraitController = controller;

    void (async () => {
      try {
        if (repoContext && (repoContext.repo.auth === 'anonymous' || repoContext.token)) {
          const result = await fetchMedia(repoContext, { path, title: '' }, controller.signal);
          if (controller.signal.aborted) return;
          const objectUrl = URL.createObjectURL(result.blob);
          portraitObjectUrl = objectUrl;
          portraitUrl = objectUrl;
        } else {
          const file = localLookup(path);
          if (!file || controller.signal.aborted) return;
          const objectUrl = URL.createObjectURL(file);
          portraitObjectUrl = objectUrl;
          portraitUrl = objectUrl;
        }
      } catch {
        // Ignore portrait load errors in profile header
      }
    })();
  });

  onDestroy(() => {
    stopPortraitFocusSync();
    portraitController?.abort();
    if (portraitObjectUrl) URL.revokeObjectURL(portraitObjectUrl);
    clearTimeout(compareTimer);
    clearTimeout(copyTimer);
  });

  let compareOpen = $state(false);
  let compareQuery = $state('');
  let compareResults = $state<SearchResult[]>([]);
  let compareSearching = $state(false);
  let compareBusy = $state(false);
  let compareTarget = $state<PersonLabel>();
  let compareError = $state('');
  let compareTimer: ReturnType<typeof setTimeout> | undefined;
  let compareRequest = 0;
  let lastDetailsId = '';

  $effect(() => {
    const id = details?.id ?? '';
    if (id === lastDetailsId) return;
    lastDetailsId = id;
    clearTimeout(compareTimer);
    clearTimeout(copyTimer);
    linkCopied = false;
    compareRequest++;
    compareOpen = false;
    compareQuery = '';
    compareResults = [];
    compareSearching = false;
    compareBusy = false;
    compareTarget = undefined;
    compareError = '';
  });

  function onCompareInput() {
    clearTimeout(compareTimer);
    const query = compareQuery.trim();
    const ticket = ++compareRequest;
    compareError = '';
    compareTarget = undefined;
    if (!query) {
      compareResults = [];
      compareSearching = false;
      return;
    }
    compareSearching = true;
    compareTimer = setTimeout(async () => {
      try {
        const found = await searchPeople(query);
        if (ticket !== compareRequest) return;
        compareResults = found.filter(person => person.id !== details?.id).slice(0, 7);
      } catch (error) {
        if (ticket !== compareRequest) return;
        compareError = error instanceof Error ? error.message : String(error);
      } finally {
        if (ticket === compareRequest) compareSearching = false;
      }
    }, 140);
  }

  async function chooseCompare(person: SearchResult) {
    if (!details?.id) return;
    clearTimeout(compareTimer);
    compareRequest++;
    compareQuery = '';
    compareResults = [];
    compareTarget = person;
    compareError = '';
    compareBusy = true;
    try {
      const result = await compare(person.id, details.id);
      if (!result) compareError = 'No se pudo calcular el parentesco.';
    } catch (error) {
      compareError = error instanceof Error ? error.message : String(error);
    } finally {
      compareBusy = false;
    }
  }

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

  function dragZone(node: HTMLElement, options: { requireScrollTop?: boolean } = {}) {
    let requireScrollTop = options.requireScrollTop ?? false;
    const start = (event: TouchEvent) => beginSwipe(event, requireScrollTop);
    const cancel = () => { swipeStart = undefined; draggingSheet = false; dragY = 0; };
    node.addEventListener('touchstart', start, { passive: true });
    node.addEventListener('touchmove', moveSwipe, { passive: false });
    node.addEventListener('touchend', endSwipe, { passive: true });
    node.addEventListener('touchcancel', cancel, { passive: true });
    return {
      update(next: { requireScrollTop?: boolean } = {}) {
        requireScrollTop = next.requireScrollTop ?? false;
      },
      destroy() {
        node.removeEventListener('touchstart', start);
        node.removeEventListener('touchmove', moveSwipe);
        node.removeEventListener('touchend', endSwipe);
        node.removeEventListener('touchcancel', cancel);
      },
    };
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
    use:dragZone={{ requireScrollTop: false }}
  >
    <span><Fingerprint size={16} /> Ficha personal</span>
    <div class="panel-bar-actions">
      {#if goBack && goForward && (canBack || canForward)}
        <button type="button" class="icon-button" aria-label="Persona anterior (Alt+←)" title="Persona anterior (Alt+←)" disabled={!canBack} onclick={goBack}><ArrowLeft size={16} /></button>
        <button type="button" class="icon-button" aria-label="Persona siguiente (Alt+→)" title="Persona siguiente (Alt+→)" disabled={!canForward} onclick={goForward}><ArrowRight size={16} /></button>
      {/if}
      {#if copyLink && details}
        <button type="button" class="icon-button copy-link-btn" class:is-copied={linkCopied}
          aria-label={linkCopied ? 'Enlace copiado' : 'Copiar enlace directo a esta persona'}
          title={linkCopied ? 'Enlace copiado' : 'Copiar enlace directo'}
          onclick={() => void handleCopyLink()}>
          {#if linkCopied}<Check size={15} />{:else}<Link2 size={15} />{/if}
        </button>
      {/if}
      <button type="button" class="icon-button print-button" aria-label="Imprimir ficha" title="Imprimir ficha" onclick={() => window.print()}><Printer size={15} /><span>Imprimir ficha</span></button>
      <button type="button" class="icon-button panel-close" aria-label="Cerrar ficha" onclick={close}><X size={17} /></button>
    </div>
  </div>
  {#if details}
    <div
      class="profile"
      role="presentation"
      use:dragZone={{ requireScrollTop: true }}
    >
      {#if portraitUrl}
        <div class="profile-avatar-wrap">
          <div class="profile-avatar-frame">
            <img
              bind:this={portraitImgEl}
              class="profile-avatar-img"
              class:is-framed={Boolean(portraitFrame)}
              src={portraitUrl}
              alt=""
              crossorigin={externalMedia(primaryPath) && portraitUseCors ? 'anonymous' : undefined}
              referrerpolicy="no-referrer"
              style={portraitFrame ? portraitImageCss(portraitFrame) : undefined}
              onload={(event) => void refreshPortraitFrame(event.currentTarget as HTMLImageElement)}
              onerror={() => {
                if (externalMedia(primaryPath) && portraitUseCors) {
                  portraitUseCors = false;
                  return;
                }
                portraitUrl = undefined;
                portraitFrame = undefined;
              }}
            />
          </div>
          {#if portraitFrame}
            <button
              bind:this={cropButton}
              type="button"
              class="profile-avatar-edit"
              title="Encuadrar rostro del retrato"
              aria-label="Encuadrar rostro del retrato"
              onclick={() => { cropDialogOpen = true; }}
            >
              <Crop size={12} />
            </button>
          {/if}
        </div>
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
        {#if node?.canUp}<button class="icon-button branch-button" type="button" title={(!node.upFamilies.length || flags.includes('up')) ? 'Expandir ascendencia' : 'Contraer ascendencia'} aria-label={(!node.upFamilies.length || flags.includes('up')) ? 'Expandir ascendencia' : 'Contraer ascendencia'} aria-expanded={flags.includes('up')} onclick={() => branch('up')}><ArrowUp size={16} class={(!node.upFamilies.length || flags.includes('up')) ? 'muted' : ''} /></button>{/if}
        {#if node?.canDown}<button class="icon-button branch-button" type="button" title={(!node.downFamilies.length || flags.includes('down')) ? 'Expandir descendencia' : 'Contraer descendencia'} aria-label={(!node.downFamilies.length || flags.includes('down')) ? 'Expandir descendencia' : 'Contraer descendencia'} aria-expanded={flags.includes('down')} onclick={() => branch('down')}><ArrowDown size={16} class={(!node.downFamilies.length || flags.includes('down')) ? 'muted' : ''} /></button>{/if}
      </div>
    </div>

    {#if hasBiographical}
      <section>
        <h3>{datedTimeline.length ? 'Línea temporal' : 'Datos biográficos'}</h3>
        {#if datedTimeline.length}
          <ol class="life-timeline" aria-label="Línea temporal de eventos vitales">
            {#each datedTimeline as event, i (`${event.kind}-${event.date ?? ''}-${i}`)}
              {@const evAge = formatEventAge(event.ageYears, event.ageApprox)}
              {@const dateAndValue = [cardDate(event.date ?? ''), event.value].filter(Boolean).join(' · ')}
              <li class="life-item">
                <span class={`life-dot ${timelineDotClass(event.kind)}`} aria-hidden="true"></span>
                <div class="life-card">
                  <div class="life-head">
                    <strong>{eventNames[event.kind] ?? event.kind}</strong>
                    {#if evAge}<span class="life-age">{evAge}</span>{/if}
                  </div>
                  {#if dateAndValue}<div class="life-meta">{dateAndValue}</div>{/if}
                  {#if event.place}<div class="life-place"><MapPin size={12} aria-hidden="true" /><span>{event.place}</span></div>{/if}
                  {#if event.related?.length}
                    <div class="life-related">
                      {#each event.related as person (person.id)}
                        <button type="button" class="life-related-chip" onclick={() => select(person.id)}>
                          <span>{displayName(person)}</span><ArrowRight size={11} />
                        </button>
                      {/each}
                    </div>
                  {/if}
                </div>
              </li>
            {/each}
          </ol>
          {#if undatedTimeline.length}
            <div class="undated-facts">
              <h4>Otros datos sin fecha</h4>
              {#each undatedTimeline as event, i (`u-${event.kind}-${i}`)}
                <div class="event-row">
                  <div class="event-icon">{#if event.place}<MapPin size={15} />{:else}<CalendarDays size={15} />{/if}</div>
                  <div>
                    <strong>{eventNames[event.kind] ?? event.kind}</strong>
                    {#if event.date || event.value}<div>{[cardDate(event.date ?? ''), event.value].filter(Boolean).join(' · ')}</div>{/if}
                    {#if event.place}<div>{event.place}</div>{/if}
                    {#if event.related?.length}
                      <div class="life-related">
                        {#each event.related as person (person.id)}
                          <button type="button" class="life-related-chip" onclick={() => select(person.id)}>
                            <span>{displayName(person)}</span><ArrowRight size={11} />
                          </button>
                        {/each}
                      </div>
                    {/if}
                  </div>
                </div>
              {/each}
            </div>
          {/if}
        {:else}
          {#each (undatedTimeline.length ? undatedTimeline : [birth, death, ...otherEvents].filter(Boolean)) as event}
            {#if event}
              <div class="event-row">
                <div class="event-icon">{#if event.place}<MapPin size={15} />{:else}<CalendarDays size={15} />{/if}</div>
                <div><strong>{eventNames[event.kind] ?? event.kind}</strong>
                  <div>{[cardDate(event.date ?? ''), event.value].filter(Boolean).join(' · ')}</div>
                  {#if event.place}<div>{event.place}</div>{/if}
                  {#if 'related' in event && event.related?.length}
                    <div class="life-related">
                      {#each event.related as person (person.id)}
                        <button type="button" class="life-related-chip" onclick={() => select(person.id)}>
                          <span>{displayName(person)}</span><ArrowRight size={11} />
                        </button>
                      {/each}
                    </div>
                  {/if}
                </div>
              </div>
            {/if}
          {/each}
        {/if}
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

    <section class="kinship-section">
      {#if details.id !== root}
        <button class="focus-button kinship" type="button" onclick={() => { compareTarget = undefined; calculate(); }}><GitBranch size={16} /> Ver parentesco con la persona central</button>
      {/if}
      <button class="secondary-button kinship-compare-toggle" type="button" aria-expanded={compareOpen}
        aria-controls="kinship-compare-panel"
        onclick={() => {
          compareOpen = !compareOpen;
          compareError = '';
          if (!compareOpen) { clearTimeout(compareTimer); compareRequest++; compareQuery = ''; compareResults = []; compareSearching = false; compareTarget = undefined; }
        }}>
        <GitCompare size={16} /> Comparar con otra persona…
      </button>
      {#if compareOpen}
        <div class="kinship-compare" id="kinship-compare-panel">
          <label class="compare-label" for={`kinship-compare-input-${details.id}`}>Buscar otra persona</label>
          <div class="compare-field">
            <Search size={15} />
            <input id={`kinship-compare-input-${details.id}`} type="search" bind:value={compareQuery} oninput={onCompareInput}
              placeholder="Nombre, mote, lugar o ID…" autocomplete="off" />
          </div>
          {#if compareSearching}<p class="quiet" role="status">Buscando…</p>{/if}
          {#if compareResults.length}
            <ul class="compare-results" aria-label="Personas para comparar">
              {#each compareResults as person (person.id)}
                <li>
                  <button type="button" class="link-row" onclick={() => void chooseCompare(person)}>
                    <span class="compare-person">
                      <strong>{displayName(person)}</strong>
                      {#if life(person.birth ?? '', person.death ?? '')}<small>{life(person.birth ?? '', person.death ?? '')}</small>{/if}
                    </span>
                    <ArrowRight size={14} />
                  </button>
                </li>
              {/each}
            </ul>
          {:else if compareQuery.trim() && !compareSearching}
            <p class="quiet">Sin coincidencias.</p>
          {/if}
          {#if compareTarget}
            <p class="quiet compare-target">
              {#if compareBusy}Calculando parentesco con <strong>{compareTarget.name}</strong>…{:else}Comparando con <strong>{compareTarget.name}</strong>{/if}
            </p>
          {/if}
          {#if compareError}<p class="inline-error" role="alert">{compareError}</p>{/if}
        </div>
      {/if}
      {#if path}
        {#if path.length}
          {#if kinshipSummary}
            <div class="kinship-badge">
              <strong>{kinshipSummary}</strong>
              <span>{path.length - 1} {path.length - 1 === 1 ? 'paso' : 'pasos'}</span>
            </div>
          {/if}
          <ol class="kinship-steps">
            {#each path as step, index (step.id + '-' + index)}
              <li><button class="link-row" type="button" onclick={() => select(step.id)}><span>{displayName(step)}</span><ArrowRight size={14} /></button><small>{step.relation}</small></li>
            {/each}
          </ol>
        {:else}<p class="quiet">No se encontró un vínculo familiar.</p>{/if}
      {/if}
    </section>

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

{#if cropDialogOpen && details && portraitUrl && portraitFrame && primaryPath}
  <PortraitCropDialog
    personId={details.id}
    personName={displayName(details)}
    path={primaryPath}
    imageUrl={portraitUrl}
    currentFrame={portraitFrame}
    hasManualOverride={Boolean(manualFocus)}
    dismiss={closeCropDialog}
  />
{/if}
