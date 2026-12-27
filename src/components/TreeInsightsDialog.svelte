<script lang="ts">
  import { onMount } from 'svelte';
  import AlertCircle from '@lucide/svelte/icons/circle-exclamation-point';
  import AlertTriangle from '@lucide/svelte/icons/triangle-exclamation-point';
  import ArrowDownAZ from '@lucide/svelte/icons/arrow-down-a-z';
  import ArrowUpDown from '@lucide/svelte/icons/arrow-up-down';
  import Award from '@lucide/svelte/icons/award';
  import BarChart3 from '@lucide/svelte/icons/chart-column';
  import BookOpen from '@lucide/svelte/icons/book-open';
  import CalendarDays from '@lucide/svelte/icons/calendar-days';
  import CheckCircle2 from '@lucide/svelte/icons/circle-check';
  import ChevronRight from '@lucide/svelte/icons/chevron-right';
  import Clock from '@lucide/svelte/icons/clock';
  import Compass from '@lucide/svelte/icons/compass';
  import Info from '@lucide/svelte/icons/info';
  import LoaderCircle from '@lucide/svelte/icons/loader-circle';
  import MapPin from '@lucide/svelte/icons/map-pin';
  import Search from '@lucide/svelte/icons/search';
  import ShieldCheck from '@lucide/svelte/icons/shield-check';
  import Users from '@lucide/svelte/icons/users';
  import X from '@lucide/svelte/icons/x';
  import { filterAndSortDirectory, type DirectorySort } from '../lib/deep-link';
  import { cardDate, displayName, eventNames, life } from '../lib/format';
  import type { PersonLabel, TreeDirectory, TreeInsights } from '../lib/types';

  type Tab = 'overview' | 'index' | 'coverage' | 'timeline' | 'audit';
  type TimelineFilter = 'all' | 'BIRT' | 'MARR' | 'DEAT';
  type IndexKind = 'surnames' | 'places';

  let { data, loading, error, directory, directoryLoading = false, directoryError = '', loadDirectory, select, dismiss }: {
    data?: TreeInsights;
    loading: boolean;
    error: string;
    directory?: TreeDirectory;
    directoryLoading?: boolean;
    directoryError?: string;
    loadDirectory?: () => void;
    select: (id: string) => void;
    dismiss: () => void;
  } = $props();

  const headingId = $props.id();
  const tabOrder: Tab[] = ['overview', 'index', 'coverage', 'timeline', 'audit'];
  let dialog: HTMLDialogElement;
  let tab = $state<Tab>('overview');
  let expandedGroup = $state<string | null>(null);
  let indexKind = $state<IndexKind>('surnames');
  let indexSort = $state<DirectorySort>('frequency');
  let indexQuery = $state('');
  let indexLimit = $state(80);
  let expandedDirectory = $state<string | null>(null);
  let timelineLineageOnly = $state(false);
  let timelineKind = $state<TimelineFilter>('all');

  function openIndex(kind: IndexKind) {
    indexKind = kind;
    indexQuery = '';
    indexLimit = 80;
    expandedDirectory = null;
    tab = 'index';
    loadDirectory?.();
  }

  $effect(() => {
    if (tab === 'index' && !directory && !directoryLoading && !directoryError) {
      loadDirectory?.();
    }
  });

  onMount(() => {
    const element = dialog;
    element.showModal();
    return () => { if (element.open) element.close(); };
  });

  function tabKeys(event: KeyboardEvent, current: Tab) {
    const index = tabOrder.indexOf(current);
    let nextIndex = -1;
    if (event.key === 'ArrowRight') nextIndex = (index + 1) % tabOrder.length;
    else if (event.key === 'ArrowLeft') nextIndex = (index - 1 + tabOrder.length) % tabOrder.length;
    else if (event.key === 'Home') nextIndex = 0;
    else if (event.key === 'End') nextIndex = tabOrder.length - 1;
    if (nextIndex < 0) return;
    event.preventDefault();
    tab = tabOrder[nextIndex];
    const list = (event.currentTarget as HTMLElement).parentElement;
    list?.querySelectorAll<HTMLButtonElement>('[role="tab"]')[nextIndex]?.focus();
  }

  function choose(id: string) {
    dialog.close();
    select(id);
  }

  function pct(part: number, total: number) {
    if (!total) return '0 %';
    return `${Math.round((part / total) * 100)} %`;
  }

  function generationTitle(gen: number): string {
    switch (gen) {
      case 0: return 'Persona central';
      case 1: return 'Padres';
      case 2: return 'Abuelos';
      case 3: return 'Bisabuelos';
      case 4: return 'Tatarabuelos';
      case 5: return 'Trastatarabuelos';
      default: return `Generación ${gen}`;
    }
  }

  const maxCenturyCount = $derived(
    data?.centuries.reduce((max, b) => Math.max(max, b.count), 1) ?? 1,
  );
  const maxSurnameCount = $derived(
    data?.surnames.reduce((max, g) => Math.max(max, g.count), 1) ?? 1,
  );
  const maxPlaceCount = $derived(
    data?.places.reduce((max, g) => Math.max(max, g.count), 1) ?? 1,
  );
  const activeDirectorySource = $derived(
    indexKind === 'surnames' ? (directory?.surnames ?? []) : (directory?.places ?? []),
  );
  const filteredDirectory = $derived(
    filterAndSortDirectory(activeDirectorySource, indexQuery, indexSort),
  );
  const visibleDirectory = $derived(filteredDirectory.slice(0, indexLimit));
  const maxDirectoryCount = $derived(
    activeDirectorySource.reduce((max, g) => Math.max(max, g.count), 1),
  );
  const filteredTimeline = $derived.by(() => {
    if (!data) return [];
    return data.timeline.filter(item => {
      if (timelineLineageOnly && !item.inLineage) return false;
      if (timelineKind === 'BIRT') return item.kind === 'BIRT' || item.kind === 'BAPM';
      if (timelineKind === 'MARR') return item.kind === 'MARR';
      if (timelineKind === 'DEAT') return item.kind === 'DEAT';
      return true;
    });
  });

  const issueCounts = $derived.by(() => {
    let errors = 0;
    let warnings = 0;
    let infos = 0;
    for (const issue of data?.issues ?? []) {
      if (issue.severity === 'error') errors++;
      else if (issue.severity === 'warning') warnings++;
      else infos++;
    }
    return { errors, warnings, infos, total: errors + warnings + infos };
  });

  function formatAdults(adults: PersonLabel[]) {
    return adults.length ? adults.map(displayName).join(' y ') : 'Familia sin progenitores registrados';
  }
</script>

<dialog class="insights-dialog" bind:this={dialog} aria-labelledby={headingId} onclose={dismiss}>
  <header class="insights-header">
    <div class="insights-title-group">
      <div class="insights-title-row">
        <span class="insights-badge"><BarChart3 size={19} /></span>
        <div>
          <h2 id={headingId}>Análisis del árbol</h2>
          {#if data}
            <p class="quiet">
              Enfoque en {displayName(data.root)}
              {#if data.summary.earliestYear !== null && data.summary.latestYear !== null}
                · {data.summary.earliestYear} – {data.summary.latestYear}
                ({data.summary.latestYear - data.summary.earliestYear} años)
              {/if}
            </p>
          {/if}
        </div>
      </div>

      <div class="insights-tabs" role="tablist" aria-label="Secciones del análisis">
        <button type="button" role="tab" id="insights-tab-overview" aria-controls="insights-panel"
          aria-selected={tab === 'overview'} tabindex={tab === 'overview' ? 0 : -1} class:active={tab === 'overview'}
          onclick={() => { tab = 'overview'; }} onkeydown={(event) => tabKeys(event, 'overview')}>
          <BarChart3 size={14} /> Resumen
        </button>
        <button type="button" role="tab" id="insights-tab-index" aria-controls="insights-panel"
          aria-selected={tab === 'index'} tabindex={tab === 'index' ? 0 : -1} class:active={tab === 'index'}
          onclick={() => { tab = 'index'; loadDirectory?.(); }} onkeydown={(event) => tabKeys(event, 'index')}>
          <BookOpen size={14} /> Índice
        </button>
        <button type="button" role="tab" id="insights-tab-coverage" aria-controls="insights-panel"
          aria-selected={tab === 'coverage'} tabindex={tab === 'coverage' ? 0 : -1} class:active={tab === 'coverage'}
          onclick={() => { tab = 'coverage'; }} onkeydown={(event) => tabKeys(event, 'coverage')}>
          <Compass size={14} /> Cobertura
          {#if data?.brickWalls.length}<span class="tab-pill">{data.brickWalls.length}</span>{/if}
        </button>
        <button type="button" role="tab" id="insights-tab-timeline" aria-controls="insights-panel"
          aria-selected={tab === 'timeline'} tabindex={tab === 'timeline' ? 0 : -1} class:active={tab === 'timeline'}
          onclick={() => { tab = 'timeline'; }} onkeydown={(event) => tabKeys(event, 'timeline')}>
          <Clock size={14} /> Cronología
        </button>
        <button type="button" role="tab" id="insights-tab-audit" aria-controls="insights-panel"
          aria-selected={tab === 'audit'} tabindex={tab === 'audit' ? 0 : -1} class:active={tab === 'audit'}
          onclick={() => { tab = 'audit'; }} onkeydown={(event) => tabKeys(event, 'audit')}>
          <ShieldCheck size={14} /> Auditoría
          {#if issueCounts.total > 0}
            <span class="tab-pill" class:is-error={issueCounts.errors > 0} class:is-warn={issueCounts.errors === 0 && issueCounts.warnings > 0}>
              {issueCounts.total}
            </span>
          {/if}
        </button>
      </div>
    </div>
    <button class="icon-button" type="button" aria-label="Cerrar análisis" onclick={() => dialog.close()}>
      <X size={20} />
    </button>
  </header>

  {#if error}
    <p class="inline-error insights-error" role="alert">{error}</p>
  {/if}

  <div class="insights-body" id="insights-panel" role="tabpanel" aria-labelledby={`insights-tab-${tab}`} tabindex="0">
    {#if loading || !data}
      <div class="insights-empty">
        <LoaderCircle size={24} class="spin" />
        <p>Analizando el árbol genealógico…</p>
      </div>
    {:else if tab === 'overview'}
      <section class="kpi-grid" aria-label="Indicadores generales">
        <article class="kpi-card">
          <span class="kpi-label">Personas y familias</span>
          <strong class="kpi-value">{data.summary.people.toLocaleString('es')}</strong>
          <small>{data.summary.families.toLocaleString('es')} familias · {data.summary.female} M / {data.summary.male} H{#if data.summary.unknownSex} / {data.summary.unknownSex} ?{/if}</small>
        </article>
        <article class="kpi-card">
          <span class="kpi-label">Cobertura documental</span>
          <strong class="kpi-value">{pct(data.summary.withSources, data.summary.people)}</strong>
          <small>{data.summary.withSources.toLocaleString('es')} con fuentes · {pct(data.summary.withPlaces, data.summary.people)} con lugares</small>
        </article>
        <article class="kpi-card">
          <span class="kpi-label">Longevidad media</span>
          <strong class="kpi-value">{data.summary.averageLifespan !== null ? `${data.summary.averageLifespan} años` : '—'}</strong>
          <small>{data.summary.lifespanSample > 0 ? `Muestra de ${data.summary.lifespanSample.toLocaleString('es')} personas` : 'Faltan fechas de nacimiento y defunción'}</small>
        </article>
        <article class="kpi-card">
          <span class="kpi-label">Linaje de {data.root.name.split(' ')[0]}</span>
          <strong class="kpi-value">{data.summary.maxAncestorGeneration} gen.</strong>
          <small>
            {data.summary.uniqueAncestors.toLocaleString('es')} antepasados · {data.summary.descendantCount.toLocaleString('es')} descendientes
            {#if data.summary.pedigreeCollapsePct > 0}
              · Implexo {data.summary.pedigreeCollapsePct} %
            {/if}
          </small>
        </article>
      </section>

      {#if data.records.earliestPerson || data.records.longestLived || data.records.largestFamily || data.records.mostDocumented}
        <section class="insights-section">
          <h3><Award size={16} /> Hitos y récords del árbol</h3>
          <div class="records-grid">
            {#if data.records.earliestPerson}
              {@const rec = data.records.earliestPerson}
              <button type="button" class="record-card" onclick={() => choose(rec.person.id)}>
                <span class="record-tag">Registro más antiguo</span>
                <strong>{displayName(rec.person)}</strong>
                <span class="record-detail">{cardDate(rec.detail)}</span>
                <ChevronRight size={15} class="record-arrow" />
              </button>
            {/if}
            {#if data.records.longestLived}
              {@const rec = data.records.longestLived}
              <button type="button" class="record-card" onclick={() => choose(rec.person.id)}>
                <span class="record-tag">Mayor longevidad</span>
                <strong>{displayName(rec.person)}</strong>
                <span class="record-detail">{rec.detail}</span>
                <ChevronRight size={15} class="record-arrow" />
              </button>
            {/if}
            {#if data.records.largestFamily}
              {@const fam = data.records.largestFamily}
              <button type="button" class="record-card"
                disabled={!fam.adults.length}
                onclick={() => { if (fam.adults[0]) choose(fam.adults[0].id); }}>
                <span class="record-tag">Familia más numerosa</span>
                <strong>{formatAdults(fam.adults)}</strong>
                <span class="record-detail">{fam.childrenCount} {fam.childrenCount === 1 ? 'hijo/a' : 'hijos'}</span>
                {#if fam.adults.length}<ChevronRight size={15} class="record-arrow" />{/if}
              </button>
            {/if}
            {#if data.records.mostDocumented}
              {@const rec = data.records.mostDocumented}
              <button type="button" class="record-card" onclick={() => choose(rec.person.id)}>
                <span class="record-tag">Persona más documentada</span>
                <strong>{displayName(rec.person)}</strong>
                <span class="record-detail">{rec.detail}</span>
                <ChevronRight size={15} class="record-arrow" />
              </button>
            {/if}
          </div>
        </section>
      {/if}

      {#if data.centuries.length > 0}
        <section class="insights-section">
          <h3><CalendarDays size={16} /> Nacimientos por siglo</h3>
          <div class="century-bars">
            {#each data.centuries as bucket (bucket.startYear)}
              <div class="century-col">
                <span class="century-count">{bucket.count}</span>
                <div class="century-track">
                  <div class="century-fill" style:height={`${Math.max(8, Math.round((bucket.count / maxCenturyCount) * 100))}%`}></div>
                </div>
                <span class="century-label">{bucket.label}</span>
              </div>
            {/each}
          </div>
        </section>
      {/if}

      <div class="two-col-grid">
        {#if data.surnames.length > 0}
          <section class="insights-section">
            <div class="section-heading-row">
              <h3><Users size={16} /> Apellidos frecuentes</h3>
              <button type="button" class="section-link-btn" onclick={() => openIndex('surnames')}>
                Ver todos <ChevronRight size={13} />
              </button>
            </div>
            <ul class="ranked-list">
              {#each data.surnames as group (group.label)}
                {@const key = `s:${group.label}`}
                <li>
                  <button type="button" class="ranked-row" aria-expanded={expandedGroup === key}
                    onclick={() => { expandedGroup = expandedGroup === key ? null : key; }}>
                    <div class="ranked-head">
                      <span>{group.label}</span>
                      <strong>{group.count}</strong>
                    </div>
                    <div class="ranked-bar"><span style:width={`${Math.max(4, Math.round((group.count / maxSurnameCount) * 100))}%`}></span></div>
                  </button>
                  {#if expandedGroup === key}
                    <div class="ranked-people">
                      {#each group.people as person (person.id)}
                        <button type="button" class="chip-person" onclick={() => choose(person.id)}>
                          {displayName(person)} <ChevronRight size={13} />
                        </button>
                      {/each}
                    </div>
                  {/if}
                </li>
              {/each}
            </ul>
          </section>
        {/if}

        {#if data.places.length > 0}
          <section class="insights-section">
            <div class="section-heading-row">
              <h3><MapPin size={16} /> Localidades frecuentes</h3>
              <button type="button" class="section-link-btn" onclick={() => openIndex('places')}>
                Ver todos <ChevronRight size={13} />
              </button>
            </div>
            <ul class="ranked-list">
              {#each data.places as group (group.label)}
                {@const key = `p:${group.label}`}
                <li>
                  <button type="button" class="ranked-row" aria-expanded={expandedGroup === key}
                    onclick={() => { expandedGroup = expandedGroup === key ? null : key; }}>
                    <div class="ranked-head">
                      <span>{group.label}</span>
                      <strong>{group.count}</strong>
                    </div>
                    <div class="ranked-bar place-bar"><span style:width={`${Math.max(4, Math.round((group.count / maxPlaceCount) * 100))}%`}></span></div>
                  </button>
                  {#if expandedGroup === key}
                    <div class="ranked-people">
                      {#each group.people as person (person.id)}
                        <button type="button" class="chip-person" onclick={() => choose(person.id)}>
                          {displayName(person)} <ChevronRight size={13} />
                        </button>
                      {/each}
                    </div>
                  {/if}
                </li>
              {/each}
            </ul>
          </section>
        {/if}
      </div>

    {:else if tab === 'index'}
      <div class="directory-controls">
        <div class="map-filters" role="group" aria-label="Elegir índice">
          <button type="button" class:active={indexKind === 'surnames'} aria-pressed={indexKind === 'surnames'}
            onclick={() => { indexKind = 'surnames'; indexLimit = 80; expandedDirectory = null; }}>
            <Users size={14} /> Apellidos
            {#if directory}<span class="dir-count-pill">{directory.surnames.length}</span>{/if}
          </button>
          <button type="button" class:active={indexKind === 'places'} aria-pressed={indexKind === 'places'}
            onclick={() => { indexKind = 'places'; indexLimit = 80; expandedDirectory = null; }}>
            <MapPin size={14} /> Lugares
            {#if directory}<span class="dir-count-pill">{directory.places.length}</span>{/if}
          </button>
        </div>

        <label class="dir-search">
          <Search size={14} aria-hidden="true" />
          <input type="search" bind:value={indexQuery}
            oninput={() => { indexLimit = 80; }}
            placeholder={indexKind === 'surnames' ? 'Filtrar apellido o persona…' : 'Filtrar localidad o persona…'}
            aria-label={indexKind === 'surnames' ? 'Filtrar índice de apellidos' : 'Filtrar índice de lugares'} />
          {#if indexQuery}
            <button type="button" class="icon-button dir-clear" aria-label="Borrar filtro"
              onclick={() => { indexQuery = ''; indexLimit = 80; }}>
              <X size={13} />
            </button>
          {/if}
        </label>

        <div class="map-filters" role="group" aria-label="Orden del índice">
          <button type="button" class:active={indexSort === 'frequency'} aria-pressed={indexSort === 'frequency'}
            title="Ordenar por frecuencia" onclick={() => { indexSort = 'frequency'; }}>
            <ArrowUpDown size={13} /> Frecuencia
          </button>
          <button type="button" class:active={indexSort === 'alpha'} aria-pressed={indexSort === 'alpha'}
            title="Ordenar alfabéticamente" onclick={() => { indexSort = 'alpha'; }}>
            <ArrowDownAZ size={13} /> A–Z
          </button>
        </div>
      </div>

      {#if directoryError}
        <div class="insights-empty">
          <p class="inline-error" role="alert">{directoryError}</p>
          {#if loadDirectory}
            <button type="button" class="secondary-button" onclick={() => loadDirectory?.()}>
              Reintentar
            </button>
          {/if}
        </div>
      {:else if directoryLoading || !directory}
        <div class="insights-empty">
          <LoaderCircle size={22} class="spin" />
          <p>Preparando el índice completo…</p>
        </div>
      {:else if filteredDirectory.length === 0}
        <div class="insights-empty">
          <BookOpen size={22} />
          <p>{indexQuery.trim() ? 'No hay coincidencias para este filtro.' : `No hay ${indexKind === 'surnames' ? 'apellidos' : 'lugares'} registrados en el árbol.`}</p>
        </div>
      {:else}
        <section class="insights-section">
          <div class="dir-summary-bar">
            <span>
              Mostrando <strong>{visibleDirectory.length}</strong> de <strong>{filteredDirectory.length}</strong>
              {indexKind === 'surnames'
                ? (filteredDirectory.length === 1 ? 'apellido' : 'apellidos')
                : (filteredDirectory.length === 1 ? 'lugar' : 'lugares')}
            </span>
            <span class="quiet">Pulsa cualquier entrada para ver todas las personas</span>
          </div>
          <ul class="ranked-list directory-list">
            {#each visibleDirectory as entry (`${indexKind}:${entry.normalized}`)}
              {@const key = `${indexKind}:${entry.normalized}`}
              {@const expanded = expandedDirectory === key}
              <li class="dir-item" class:is-expanded={expanded}>
                <button type="button" class="ranked-row dir-row" aria-expanded={expanded}
                  onclick={() => { expandedDirectory = expanded ? null : key; }}>
                  <div class="ranked-head">
                    <span class="dir-label">
                      <strong>{entry.label}</strong>
                      {#if entry.earliestYear !== undefined && entry.latestYear !== undefined}
                        <small>{entry.earliestYear === entry.latestYear ? entry.earliestYear : `${entry.earliestYear}–${entry.latestYear}`}</small>
                      {/if}
                    </span>
                    <span class="dir-count">{entry.count} {entry.count === 1 ? 'persona' : 'personas'}</span>
                  </div>
                  <div class="ranked-bar" class:place-bar={indexKind === 'places'}>
                    <span style:width={`${Math.max(4, Math.round((entry.count / maxDirectoryCount) * 100))}%`}></span>
                  </div>
                </button>
                {#if expanded}
                  <ul class="dir-people">
                    {#each entry.people as person (person.id)}
                      {@const years = life(person.birth ?? '', person.death ?? '')}
                      <li>
                        <button type="button" class="dir-person-btn" onclick={() => choose(person.id)}>
                          <span class="dir-person-name">{displayName(person)}</span>
                          {#if years}<span class="dir-person-years">{years}</span>{/if}
                          <ChevronRight size={13} />
                        </button>
                      </li>
                    {/each}
                  </ul>
                {/if}
              </li>
            {/each}
          </ul>
          {#if filteredDirectory.length > visibleDirectory.length}
            <div class="dir-more">
              <button type="button" class="secondary-button" onclick={() => { indexLimit += 100; }}>
                Mostrar más ({filteredDirectory.length - visibleDirectory.length} restantes)
              </button>
            </div>
          {/if}
        </section>
      {/if}

    {:else if tab === 'coverage'}
      <section class="insights-section">
        <h3><Compass size={16} /> Cobertura ancestral de {displayName(data.root)} (Ahnentafel)</h3>
        {#if data.completeness.length === 0}
          <p class="quiet">No hay progenitores registrados para {displayName(data.root)}.</p>
        {:else}
          <div class="coverage-list">
            {#each data.completeness as row (row.generation)}
              {@const ratio = Math.min(100, Math.round((row.known / row.possible) * 100))}
              <div class="coverage-row">
                <div class="coverage-meta">
                  <strong>Gen. {row.generation} · {generationTitle(row.generation)}</strong>
                  <span>
                    <b>{row.known}</b> / {row.possible} ({ratio} %)
                    {#if row.unique < row.known}
                      · <em>{row.unique} únicos</em>
                    {/if}
                  </span>
                </div>
                <div class="coverage-track">
                  <div class="coverage-fill" class:is-full={ratio === 100} style:width={`${ratio}%`}></div>
                </div>
              </div>
            {/each}
          </div>
          {#if data.summary.pedigreeCollapsePct > 0}
            <p class="collapse-note">
              <Info size={14} />
              <span>
                <strong>Implexo (endogamia) del {data.summary.pedigreeCollapsePct} %:</strong>
                {data.summary.ancestorSlotsFilled.toLocaleString('es')} puestos ancestrales están ocupados por
                {data.summary.uniqueAncestors.toLocaleString('es')} personas únicas debido a matrimonios entre parientes.
              </span>
            </p>
          {/if}
        {/if}
      </section>

      <section class="insights-section">
        <h3>Muros de investigación (ramas abiertas)</h3>
        <p class="quiet section-sub">Antepasados directos con uno o ambos progenitores aún sin identificar, ordenados por cercanía.</p>
        {#if data.brickWalls.length === 0}
          <p class="quiet">No se encontraron huecos en la ascendencia.</p>
        {:else}
          <ul class="brick-list">
            {#each data.brickWalls as wall (wall.person.id)}
              <li>
                <button type="button" class="brick-row" onclick={() => choose(wall.person.id)}>
                  <div class="brick-info">
                    <div class="brick-top">
                      <span class="gen-pill">Gen. {wall.generation}</span>
                      <strong>{displayName(wall.person)}</strong>
                    </div>
                    <small>
                      Falta {wall.missingParents === 2 ? 'padre y madre' : 'un progenitor'}
                      {#if wall.birth} · {cardDate(wall.birth)}{/if}
                      {#if wall.birthPlace} · {wall.birthPlace}{/if}
                    </small>
                  </div>
                  <ChevronRight size={15} />
                </button>
              </li>
            {/each}
          </ul>
        {/if}
      </section>

    {:else if tab === 'timeline'}
      <div class="timeline-controls">
        <div class="map-filters" role="group" aria-label="Filtrar eventos de la cronología">
          {#each [
            ['all', 'Todos'],
            ['BIRT', 'Nacimientos'],
            ['MARR', 'Matrimonios'],
            ['DEAT', 'Fallecimientos'],
          ] as [value, label] (value)}
            <button type="button" class:active={timelineKind === value} aria-pressed={timelineKind === value}
              onclick={() => { timelineKind = value as TimelineFilter; }}>
              {label}
            </button>
          {/each}
        </div>
        <label class="lineage-check">
          <input type="checkbox" bind:checked={timelineLineageOnly} />
          Solo linaje de {data.root.name.split(' ')[0]}
        </label>
        <span class="quiet timeline-count">{filteredTimeline.length} {filteredTimeline.length === 1 ? 'evento' : 'eventos'}</span>
      </div>

      {#if filteredTimeline.length === 0}
        <div class="insights-empty">
          <Clock size={22} />
          <p>No hay eventos fechados para este filtro.</p>
        </div>
      {:else}
        <ol class="timeline-list">
          {#each filteredTimeline as item, i (`${item.person.id}-${item.kind}-${item.year}-${i}`)}
            <li>
              <button type="button" class="timeline-row" onclick={() => choose(item.person.id)}>
                <span class="timeline-year">{item.year}</span>
                <span class="timeline-dot" class:is-birth={item.kind === 'BIRT' || item.kind === 'BAPM'}
                  class:is-marr={item.kind === 'MARR'} class:is-death={item.kind === 'DEAT'}></span>
                <div class="timeline-content">
                  <div class="timeline-main">
                    <strong>{displayName(item.person)}</strong>
                    <span class="timeline-kind">{eventNames[item.kind] ?? item.kind}</span>
                  </div>
                  <small>
                    {cardDate(item.date)}
                    {#if item.place} · {item.place}{/if}
                  </small>
                </div>
                <ChevronRight size={15} />
              </button>
            </li>
          {/each}
        </ol>
      {/if}

    {:else}
      <section class="insights-section">
        <div class="audit-banner" class:is-clean={issueCounts.total === 0}>
          {#if issueCounts.total === 0}
            <CheckCircle2 size={20} />
            <div>
              <strong>Sin inconsistencias cronológicas ni duplicados obvios</strong>
              <p class="quiet">Todas las fechas, edades y vínculos comprobados son coherentes.</p>
            </div>
          {:else}
            <ShieldCheck size={20} />
            <div>
              <strong>
                {issueCounts.total} {issueCounts.total === 1 ? 'hallazgo detectado' : 'hallazgos detectados'}
              </strong>
              <p class="quiet">
                {issueCounts.errors} {issueCounts.errors === 1 ? 'error' : 'errores'} ·
                {issueCounts.warnings} {issueCounts.warnings === 1 ? 'aviso' : 'avisos'} ·
                {issueCounts.infos} {issueCounts.infos === 1 ? 'sugerencia' : 'sugerencias'}
              </p>
            </div>
          {/if}
        </div>

        {#if data.issues.length > 0}
          <ul class="audit-list">
            {#each data.issues as issue, i (`${issue.code}-${i}`)}
              <li class={`audit-card is-${issue.severity}`}>
                <div class="audit-icon">
                  {#if issue.severity === 'error'}
                    <AlertCircle size={16} />
                  {:else if issue.severity === 'warning'}
                    <AlertTriangle size={16} />
                  {:else}
                    <Info size={16} />
                  {/if}
                </div>
                <div class="audit-content">
                  <p>{issue.message}</p>
                  <div class="ranked-people">
                    {#each issue.people as person (person.id)}
                      <button type="button" class="chip-person" onclick={() => choose(person.id)}>
                        {displayName(person)} <small>{person.id}</small> <ChevronRight size={13} />
                      </button>
                    {/each}
                  </div>
                </div>
              </li>
            {/each}
          </ul>
        {/if}
      </section>
    {/if}
  </div>
</dialog>

<style>
  .insights-dialog {
    width: min(1040px, calc(100% - var(--safe-left) - var(--safe-right) - 24px));
    height: min(86dvh, 790px);
    max-height: calc(100dvh - var(--safe-top) - var(--safe-bottom) - 24px);
    padding: 0;
    overflow: hidden;
  }
  .insights-dialog[open] {
    display: flex;
    flex-direction: column;
  }

  .insights-header {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 12px;
    padding: 14px 18px;
    border-bottom: 1px solid var(--line);
    background: #ffffff;
    flex: none;
  }
  .insights-title-group {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 10px 18px;
    flex: 1;
    min-width: 0;
  }
  .insights-title-row {
    display: flex;
    align-items: center;
    gap: 11px;
    min-width: 0;
  }
  .insights-badge {
    width: 38px;
    height: 38px;
    border-radius: 9px;
    background: var(--accent-soft);
    color: var(--accent-ink);
    border: 1px solid var(--accent-border);
    display: grid;
    place-items: center;
    flex: none;
  }
  .insights-title-row h2 {
    font: 650 clamp(22px, 2.4vw, 28px)/1.05 var(--font-display);
    margin: 0 0 2px;
  }
  .insights-title-row p { margin: 0; overflow-wrap: anywhere; }

  .insights-tabs {
    display: inline-flex;
    align-items: center;
    gap: 3px;
    padding: 3px;
    border: 1px solid var(--line);
    border-radius: 8px;
    background: var(--field);
    max-width: 100%;
    overflow-x: auto;
  }
  .insights-tabs button {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    min-height: 32px;
    padding: 0 10px;
    border-radius: 6px;
    font-size: 12px;
    font-weight: 740;
    color: var(--color-ink);
    white-space: nowrap;
  }
  .insights-tabs button:hover { background: var(--hover-warm); }
  .insights-tabs button.active { background: var(--accent); color: #ffffff; }

  .tab-pill {
    padding: 0 5px;
    min-width: 18px;
    height: 17px;
    border-radius: 999px;
    background: #d8ece4;
    color: var(--accent-ink);
    font-size: 10.5px;
    font-weight: 800;
    display: inline-grid;
    place-items: center;
  }
  .insights-tabs button.active .tab-pill { background: #ffffff33; color: #ffffff; }
  .tab-pill.is-error { background: #f5d8d6; color: #8c2f2d; }
  .tab-pill.is-warn { background: #f4e6c7; color: #7a5418; }

  .insights-error { margin: 10px 18px 0; }
  .insights-body {
    flex: 1;
    min-height: 0;
    overflow: auto;
    padding: 16px 18px 22px;
    background: #f8fbf9;
    display: flex;
    flex-direction: column;
    gap: 16px;
  }
  .insights-empty {
    flex: 1;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 10px;
    color: var(--muted);
    padding: 32px;
  }

  .kpi-grid {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(200px, 1fr));
    gap: 10px;
  }
  .kpi-card {
    background: var(--white);
    border: 1px solid var(--line);
    border-radius: 12px;
    padding: 13px 15px;
    display: flex;
    flex-direction: column;
    gap: 3px;
  }
  .kpi-label { font-size: 11px; font-weight: 750; color: var(--muted); text-transform: uppercase; letter-spacing: 0.03em; }
  .kpi-value { font: 650 26px/1.15 var(--font-display); color: var(--color-ink); }
  .kpi-card small { font-size: 11.5px; color: var(--muted); }

  .insights-section {
    background: var(--white);
    border: 1px solid var(--line);
    border-radius: 12px;
    padding: 14px 16px;
  }
  .insights-section h3 {
    display: flex;
    align-items: center;
    gap: 7px;
    margin: 0 0 11px;
    font: 650 18px/1.15 var(--font-display);
    color: #164941;
  }
  .section-sub { margin: -6px 0 11px; }

  .records-grid {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(210px, 1fr));
    gap: 9px;
  }
  .record-card {
    position: relative;
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 3px;
    padding: 11px 30px 11px 12px;
    border: 1px solid var(--line);
    border-radius: 9px;
    background: #fbfdfc;
    text-align: left;
  }
  .record-card:hover:not(:disabled) { border-color: var(--accent-border); background: var(--accent-soft); }
  .record-tag { font-size: 10.5px; font-weight: 800; color: var(--gold); text-transform: uppercase; letter-spacing: 0.03em; }
  .record-card strong { font-size: 13.5px; color: var(--color-ink); overflow-wrap: anywhere; }
  .record-detail { font-size: 12px; color: var(--muted); }
  .record-card :global(.record-arrow) { position: absolute; right: 10px; top: 50%; transform: translateY(-50%); color: var(--muted); }

  .century-bars {
    display: flex;
    align-items: flex-end;
    gap: 10px;
    height: 146px;
    padding-top: 12px;
    overflow-x: auto;
  }
  .century-col {
    flex: 1 0 44px;
    max-width: 82px;
    height: 100%;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 5px;
  }
  .century-count { font-size: 11px; font-weight: 800; color: var(--color-ink); font-variant-numeric: tabular-nums; }
  .century-track {
    flex: 1;
    width: 100%;
    max-width: 38px;
    display: flex;
    align-items: flex-end;
    background: #eef4f1;
    border-radius: 6px;
    overflow: hidden;
  }
  .century-fill {
    width: 100%;
    background: linear-gradient(180deg, #1b7d6f, #14685c);
    border-radius: 6px 6px 0 0;
  }
  .century-label { font-size: 11px; font-weight: 700; color: var(--muted); white-space: nowrap; }

  .two-col-grid {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(280px, 1fr));
    gap: 14px;
  }
  .ranked-list { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 6px; }
  .ranked-row {
    width: 100%;
    display: flex;
    flex-direction: column;
    gap: 4px;
    padding: 5px 7px;
    border-radius: 7px;
    text-align: left;
  }
  .ranked-row:hover { background: var(--hover-warm); }
  .ranked-head { display: flex; justify-content: space-between; align-items: baseline; gap: 8px; font-size: 12.5px; }
  .ranked-head strong { font-variant-numeric: tabular-nums; color: var(--accent-ink); }
  .ranked-bar { height: 5px; border-radius: 999px; background: #eaf2ee; overflow: hidden; }
  .ranked-bar span { display: block; height: 100%; border-radius: 999px; background: var(--accent); }
  .ranked-bar.place-bar span { background: #987037; }
  .ranked-people { display: flex; flex-wrap: wrap; gap: 5px; padding: 4px 6px 6px; }
  .chip-person {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    padding: 4px 8px;
    border-radius: 999px;
    border: 1px solid var(--accent-border);
    background: var(--accent-soft);
    color: var(--accent-ink);
    font-size: 11.5px;
    font-weight: 700;
  }
  .chip-person:hover { background: var(--accent-soft-hover); }
  .chip-person small { opacity: 0.72; font-weight: 600; }

  .coverage-list { display: flex; flex-direction: column; gap: 10px; }
  .coverage-row { display: flex; flex-direction: column; gap: 4px; }
  .coverage-meta { display: flex; justify-content: space-between; align-items: baseline; gap: 8px; font-size: 12.5px; }
  .coverage-meta span { color: var(--muted); font-variant-numeric: tabular-nums; }
  .coverage-meta b { color: var(--color-ink); }
  .coverage-track { height: 9px; border-radius: 999px; background: #e8f0ec; overflow: hidden; }
  .coverage-fill { height: 100%; border-radius: 999px; background: var(--accent); transition: width 0.25s ease; }
  .coverage-fill.is-full { background: #1e8765; }
  .collapse-note {
    display: flex;
    align-items: flex-start;
    gap: 7px;
    margin: 12px 0 0;
    padding: 9px 11px;
    border-radius: 8px;
    background: #f5efe2;
    color: #5b4420;
    font-size: 12px;
  }
  .collapse-note :global(svg) { flex: none; margin-top: 2px; }

  .brick-list { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 4px; }
  .brick-row {
    width: 100%;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    padding: 8px 10px;
    border: 1px solid #e6eee9;
    border-radius: 8px;
    text-align: left;
  }
  .brick-row:hover { background: var(--accent-soft); border-color: var(--accent-border); }
  .brick-info { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
  .brick-top { display: flex; align-items: center; gap: 7px; flex-wrap: wrap; }
  .brick-info small { color: var(--muted); font-size: 11.5px; }
  .gen-pill {
    padding: 1px 6px;
    border-radius: 999px;
    background: #e9f3ee;
    color: var(--accent-ink);
    font-size: 11px;
    font-weight: 800;
  }

  .timeline-controls {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 10px 14px;
  }
  .map-filters {
    display: inline-flex;
    align-items: center;
    gap: 3px;
    padding: 3px;
    border: 1px solid var(--line);
    border-radius: 7px;
    background: var(--white);
  }
  .map-filters button {
    min-height: 30px;
    padding: 0 9px;
    border-radius: 5px;
    font-size: 12px;
    font-weight: 740;
    color: var(--color-ink);
  }
  .map-filters button:hover { background: var(--hover-warm); }
  .map-filters button.active { background: var(--accent); color: #ffffff; }
  .lineage-check {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    font-size: 12.5px;
    font-weight: 700;
    cursor: pointer;
  }
  .lineage-check input { accent-color: var(--accent); }
  .timeline-count { margin-inline-start: auto; }

  .timeline-list {
    list-style: none;
    margin: 0;
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: 3px;
  }
  .timeline-row {
    width: 100%;
    display: grid;
    grid-template-columns: 52px 14px minmax(0, 1fr) 16px;
    align-items: center;
    gap: 10px;
    padding: 8px 11px;
    background: var(--white);
    border: 1px solid var(--line);
    border-radius: 8px;
    text-align: left;
  }
  .timeline-row:hover { background: var(--accent-soft); border-color: var(--accent-border); }
  .timeline-year { font-weight: 800; font-size: 13px; color: var(--accent-ink); font-variant-numeric: tabular-nums; }
  .timeline-dot { width: 9px; height: 9px; border-radius: 50%; background: var(--muted); justify-self: center; }
  .timeline-dot.is-birth { background: #1e8765; }
  .timeline-dot.is-marr { background: #b38a3e; }
  .timeline-dot.is-death { background: #8f4f4b; }
  .timeline-content { min-width: 0; display: flex; flex-direction: column; gap: 1px; }
  .timeline-main { display: flex; align-items: baseline; flex-wrap: wrap; gap: 6px; }
  .timeline-main strong { font-size: 13px; color: var(--color-ink); }
  .timeline-kind { font-size: 11px; font-weight: 750; color: var(--muted); }
  .timeline-content small { font-size: 11.5px; color: var(--muted); overflow-wrap: anywhere; }

  .audit-banner {
    display: flex;
    align-items: center;
    gap: 11px;
    padding: 11px 14px;
    border-radius: 10px;
    background: #f4f7f5;
    border: 1px solid var(--line);
    margin-bottom: 12px;
  }
  .audit-banner.is-clean { background: #e3f4ec; border-color: var(--accent-border); color: var(--accent-ink); }
  .audit-banner p { margin: 2px 0 0; }
  .audit-list { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 8px; }
  .audit-card {
    display: flex;
    gap: 10px;
    padding: 10px 12px;
    border-radius: 9px;
    border: 1px solid var(--line);
    background: #fcfefd;
  }
  .audit-card.is-error { border-color: #ebc9c6; background: #fff7f6; }
  .audit-card.is-warning { border-color: #ebdcb9; background: #fffbf0; }
  .audit-icon { flex: none; margin-top: 2px; color: var(--accent); }
  .audit-card.is-error .audit-icon { color: #a34342; }
  .audit-card.is-warning .audit-icon { color: #987037; }
  .audit-content { min-width: 0; flex: 1; }
  .audit-content p { margin: 0 0 6px; font-size: 13px; font-weight: 650; }

  .section-heading-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    margin-bottom: 11px;
  }
  .section-heading-row h3 { margin: 0; }
  .section-link-btn {
    display: inline-flex;
    align-items: center;
    gap: 3px;
    padding: 4px 8px;
    border-radius: 7px;
    font-size: 11.5px;
    font-weight: 750;
    color: var(--accent-ink);
  }
  .section-link-btn:hover { background: var(--accent-soft); }

  .directory-controls {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px 10px;
  }
  .directory-controls .map-filters button {
    display: inline-flex;
    align-items: center;
    gap: 5px;
  }
  .dir-count-pill {
    padding: 0 5px;
    min-width: 18px;
    height: 17px;
    border-radius: 999px;
    background: #e4f0eb;
    color: var(--accent-ink);
    font-size: 10.5px;
    font-weight: 800;
    display: inline-grid;
    place-items: center;
  }
  .map-filters button.active .dir-count-pill { background: #ffffff33; color: #ffffff; }
  .dir-search {
    flex: 1 1 200px;
    min-width: 0;
    display: flex;
    align-items: center;
    gap: 7px;
    padding: 0 10px;
    min-height: 36px;
    border: 1px solid var(--line);
    border-radius: 8px;
    background: var(--white);
    color: var(--muted);
  }
  .dir-search:focus-within { border-color: var(--accent-border); }
  .dir-search input {
    flex: 1;
    min-width: 0;
    height: 34px;
    background: transparent;
    font-size: 12.5px;
    color: var(--color-ink);
    outline: none;
  }
  .dir-clear { width: 24px; height: 24px; }
  .dir-summary-bar {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    justify-content: space-between;
    gap: 4px 12px;
    margin-bottom: 10px;
    font-size: 12px;
    color: var(--muted);
  }
  .dir-summary-bar strong { color: var(--color-ink); }
  .directory-list { gap: 4px; }
  .dir-item {
    border: 1px solid transparent;
    border-radius: 9px;
  }
  .dir-item.is-expanded {
    border-color: var(--accent-border);
    background: #fbfdfc;
  }
  .dir-row { padding: 7px 9px; }
  .dir-label {
    display: inline-flex;
    align-items: baseline;
    flex-wrap: wrap;
    gap: 6px;
    min-width: 0;
  }
  .dir-label strong { color: var(--color-ink); font-size: 13px; }
  .dir-label small { color: var(--muted); font-size: 11px; font-variant-numeric: tabular-nums; }
  .dir-count { font-size: 11.5px; font-weight: 750; color: var(--accent-ink); white-space: nowrap; }
  .dir-people {
    list-style: none;
    margin: 2px 0 0;
    padding: 4px 8px 8px;
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(220px, 1fr));
    gap: 5px;
    border-top: 1px solid #e7efeb;
  }
  .dir-person-btn {
    width: 100%;
    display: flex;
    align-items: center;
    gap: 6px;
    padding: 6px 8px;
    border-radius: 7px;
    border: 1px solid #e4ece8;
    background: var(--white);
    text-align: left;
    font-size: 12px;
    color: var(--color-ink);
  }
  .dir-person-btn:hover { background: var(--accent-soft); border-color: var(--accent-border); color: var(--accent-ink); }
  .dir-person-name { flex: 1; min-width: 0; font-weight: 700; overflow-wrap: anywhere; }
  .dir-person-years { flex: none; font-size: 11px; color: var(--muted); font-variant-numeric: tabular-nums; }
  .dir-person-btn :global(svg) { flex: none; color: var(--muted); }
  .dir-more { display: flex; justify-content: center; margin-top: 12px; }

  @media (max-width: 720px) {
    .insights-dialog { height: min(92dvh, 860px); }
    .insights-header { padding: 10px 12px; position: relative; }
    .insights-header > .icon-button { position: absolute; right: 8px; top: 8px; }
    .insights-title-row { padding-right: 36px; }
    .insights-body { padding: 12px; }
    .kpi-grid { grid-template-columns: 1fr 1fr; }
    .timeline-count { margin-inline-start: 0; }
  }
  @media (prefers-reduced-motion: reduce) {
    .coverage-fill, .century-fill, .ranked-bar span { transition: none; animation: none; }
  }
</style>
