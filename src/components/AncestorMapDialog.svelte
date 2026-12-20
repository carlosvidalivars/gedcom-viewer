<script lang="ts">
  import { onMount, tick } from 'svelte';
  import L from 'leaflet';
  import 'leaflet/dist/leaflet.css';
  import { mapBackground } from '../lib/map-background';
  import AlertCircle from '@lucide/svelte/icons/circle-exclamation-point';
  import ChevronRight from '@lucide/svelte/icons/chevron-right';
  import LoaderCircle from '@lucide/svelte/icons/loader-circle';
  import MapPin from '@lucide/svelte/icons/map-pin';
  import Maximize from '@lucide/svelte/icons/maximize';
  import Route from '@lucide/svelte/icons/route';
  import X from '@lucide/svelte/icons/x';
  import { cardDate, displayName, eventNames, life } from '../lib/format';
  import { geocodePlace, getCachedPlace } from '../lib/geocoding';
  import type { GeoPoint } from '../lib/geocoding';
  import type { AncestorEventPlace, AncestorLocation, AncestorLocations } from '../lib/types';

  type Filter = 'primary' | 'birth' | 'death' | 'all';

  type MappedEntry = {
    person: AncestorLocation;
    event: AncestorEventPlace;
    lat: number;
    lng: number;
    approx: boolean;
  };

  type LocationCluster = {
    key: string;
    lat: number;
    lng: number;
    title: string;
    entries: MappedEntry[];
    peopleCount: number;
    ancestorCount: number;
    hasCentral: boolean;
    minGeneration: number;
  };

  let { data, loading, error, select, dismiss }: {
    data?: AncestorLocations;
    loading: boolean;
    error: string;
    select: (id: string) => void;
    dismiss: () => void;
  } = $props();

  const headingId = $props.id();
  let dialog: HTMLDialogElement;
  let mapHost: HTMLDivElement;
  let map: L.Map | undefined;
  let basic = $state(false);
  let background: ReturnType<typeof mapBackground> | undefined;
  let markerLayer: L.LayerGroup | undefined;
  let routeLayer: L.LayerGroup | undefined;
  let markers = new Map<string, L.Marker>();

  let filter = $state<Filter>('primary');
  let showRoutes = $state(false);
  let resolved = $state<Record<string, GeoPoint>>({});
  let unresolved = $state<string[]>([]);
  let geocoding = $state(false);
  let geocodingDone = $state(0);
  let geocodingTotal = $state(0);
  let geocodeError = $state('');
  let activeClusterKey = $state<string | null>(null);
  let hasFitted = false;

  const filters: { value: Filter; label: string }[] = [
    { value: 'primary', label: 'Principal' },
    { value: 'birth', label: 'Nacimiento' },
    { value: 'death', label: 'Fallecimiento' },
    { value: 'all', label: 'Todos' },
  ];

  function generationLabel(generation: number, sex: string): string {
    const f = sex === 'F';
    const m = sex === 'M';
    switch (generation) {
      case 0: return 'Persona central';
      case 1: return f ? 'Madre' : m ? 'Padre' : 'Progenitor/a';
      case 2: return f ? 'Abuela' : m ? 'Abuelo' : 'Abuelo/a';
      case 3: return f ? 'Bisabuela' : m ? 'Bisabuelo' : 'Bisabuelo/a';
      case 4: return f ? 'Tatarabuela' : m ? 'Tatarabuelo' : 'Tatarabuelo/a';
      default: return `Generación ${generation}`;
    }
  }

  function eventPriority(kind: string): number {
    switch (kind) {
      case 'BIRT': return 0;
      case 'BAPM':
      case 'CHR': return 1;
      case 'RESI':
      case 'CENS': return 2;
      case 'MARR': return 3;
      case 'DEAT': return 4;
      case 'BURI':
      case 'CREM': return 5;
      default: return 6;
    }
  }

  function pickEvents(person: AncestorLocation, currentFilter: Filter): AncestorEventPlace[] {
    if (!person.places.length) return [];
    if (currentFilter === 'all') return person.places;
    if (currentFilter === 'birth') {
      return person.places.filter(event => event.kind === 'BIRT' || event.kind === 'BAPM' || event.kind === 'CHR');
    }
    if (currentFilter === 'death') {
      return person.places.filter(event => event.kind === 'DEAT' || event.kind === 'BURI' || event.kind === 'CREM');
    }
    const best = [...person.places].sort((a, b) => eventPriority(a.kind) - eventPriority(b.kind))[0];
    return best ? [best] : [];
  }

  const filteredPairs = $derived.by(() => {
    if (!data) return [] as { person: AncestorLocation; event: AncestorEventPlace }[];
    const pairs: { person: AncestorLocation; event: AncestorEventPlace }[] = [];
    for (const person of data.people) {
      for (const event of pickEvents(person, filter)) {
        pairs.push({ person, event });
      }
    }
    return pairs;
  });

  const ancestorsWithPlaces = $derived(
    data ? data.people.filter(person => person.generation > 0).length : 0,
  );

  const clusters = $derived.by(() => {
    const groups = new Map<string, {
      latSum: number;
      lngSum: number;
      entries: MappedEntry[];
      placeNames: string[];
    }>();

    for (const { person, event } of filteredPairs) {
      let lat = event.lat;
      let lng = event.lng;
      let approx = false;
      if (lat === undefined || lng === undefined) {
        const hit = resolved[event.place];
        if (!hit) continue;
        lat = hit.lat;
        lng = hit.lng;
        approx = Boolean(hit.approx);
      }
      // Group points within ~110m so venues in the same town cluster cleanly
      const key = `${lat.toFixed(3)},${lng.toFixed(3)}`;
      let group = groups.get(key);
      if (!group) {
        group = { latSum: 0, lngSum: 0, entries: [], placeNames: [] };
        groups.set(key, group);
      }
      group.latSum += lat;
      group.lngSum += lng;
      group.entries.push({ person, event, lat, lng, approx });
      group.placeNames.push(event.place);
    }

    const list: LocationCluster[] = [];
    for (const [key, group] of groups.entries()) {
      const count = group.entries.length;
      const lat = group.latSum / count;
      const lng = group.lngSum / count;

      // Pick the shortest place name in the cluster as the clean locality title
      const title = [...group.placeNames].sort((a, b) => a.length - b.length)[0] ?? '';

      group.entries.sort((a, b) =>
        a.person.generation - b.person.generation
        || a.person.name.localeCompare(b.person.name, 'es'),
      );

      const uniquePeople = new Set<string>();
      const uniqueAncestors = new Set<string>();
      let hasCentral = false;
      let minGeneration = Infinity;
      for (const entry of group.entries) {
        uniquePeople.add(entry.person.id);
        if (entry.person.generation > 0) uniqueAncestors.add(entry.person.id);
        if (entry.person.generation === 0) hasCentral = true;
        if (entry.person.generation < minGeneration) minGeneration = entry.person.generation;
      }

      list.push({
        key,
        lat,
        lng,
        title,
        entries: group.entries,
        peopleCount: uniquePeople.size,
        ancestorCount: uniqueAncestors.size,
        hasCentral,
        minGeneration,
      });
    }

    list.sort((a, b) =>
      b.peopleCount - a.peopleCount
      || a.minGeneration - b.minGeneration
      || a.title.localeCompare(b.title, 'es'),
    );
    return list;
  });

  // Geocode unique places for the loaded ancestor data
  $effect(() => {
    const currentData = data;
    resolved = {};
    unresolved = [];
    geocodeError = '';
    geocoding = false;
    geocodingDone = 0;
    geocodingTotal = 0;
    activeClusterKey = null;
    hasFitted = false;
    if (!currentData) return;

    const uniquePlaces: string[] = [];
    const seen = new Set<string>();
    for (const person of currentData.people) {
      for (const event of person.places) {
        if (event.lat !== undefined && event.lng !== undefined) continue;
        if (!seen.has(event.place)) {
          seen.add(event.place);
          uniquePlaces.push(event.place);
        }
      }
    }

    if (!uniquePlaces.length) return;

    const initialResolved: Record<string, GeoPoint> = {};
    const pending: string[] = [];
    const missing: string[] = [];
    for (const place of uniquePlaces) {
      const cached = getCachedPlace(place);
      if (cached) {
        initialResolved[place] = cached;
      } else if (cached === undefined) {
        pending.push(place);
      } else {
        missing.push(place);
      }
    }
    unresolved = missing;
    resolved = initialResolved;

    if (!pending.length) return;

    const controller = new AbortController();
    geocoding = true;
    geocodingTotal = pending.length;
    geocodingDone = 0;

    void (async () => {
      for (const place of pending) {
        if (controller.signal.aborted) return;
        try {
          const point = await geocodePlace(place, controller.signal);
          if (controller.signal.aborted) return;
          if (point) {
            resolved = { ...resolved, [place]: point };
          } else {
            unresolved = [...unresolved, place];
          }
        } catch (reason) {
          if (controller.signal.aborted) return;
          geocodeError = reason instanceof Error
            ? reason.message
            : 'No se pudo consultar el servicio de geocodificación.';
          unresolved = [...unresolved, place];
          break;
        } finally {
          if (!controller.signal.aborted) {
            geocodingDone++;
          }
        }
      }
      if (!controller.signal.aborted) {
        geocoding = false;
      }
    })();

    return () => { controller.abort(); };
  });

  // Initialize Leaflet map when dialog mounts
  onMount(() => {
    const element = dialog;
    element.showModal();

    const instance = L.map(mapHost, {
      center: [40.0, -3.5],
      zoom: 5,
      zoomControl: true,
    });

    background = mapBackground(instance, active => { basic = active; });
    instance.attributionControl.addAttribution('<a href="https://municipedia.com/datos-abiertos/">Municipedia</a>');

    routeLayer = L.layerGroup().addTo(instance);
    markerLayer = L.layerGroup().addTo(instance);
    map = instance;

    const resizeObserver = new ResizeObserver(() => {
      instance.invalidateSize();
    });
    resizeObserver.observe(mapHost);
    requestAnimationFrame(() => instance.invalidateSize());

    return () => {
      resizeObserver.disconnect();
      background?.destroy();
      instance.remove();
      map = undefined;
      markerLayer = undefined;
      routeLayer = undefined;
      markers.clear();
      if (element.open) element.close();
    };
  });

  function fitAll() {
    if (!map || !clusters.length) return;
    if (clusters.length === 1) {
      map.setView([clusters[0].lat, clusters[0].lng], 10, { animate: true });
    } else {
      const bounds = L.latLngBounds(clusters.map(cluster => [cluster.lat, cluster.lng] as [number, number]));
      map.fitBounds(bounds, { padding: [44, 44], maxZoom: 12, animate: true });
    }
  }

  async function revealCluster(key: string) {
    activeClusterKey = key;
    // Wait for the previous card to collapse and the new rows to be laid out.
    await tick();
    if (activeClusterKey !== key || !dialog?.open) return;
    const list = dialog.querySelector<HTMLElement>('.cluster-list');
    const card = list?.querySelector<HTMLElement>('.cluster-card.selected');
    if (!list || !card) return;
    const top = card.getBoundingClientRect().top;
    const first = card.querySelector('.ancestor-row')?.getBoundingClientRect();
    // On short screens prioritize the person and event over a long place heading.
    const target = first && first.bottom - top + 6 > list.clientHeight ? first.top : top;
    list.scrollTop += target - list.getBoundingClientRect().top - 6;
  }

  function focusCluster(cluster: LocationCluster) {
    void revealCluster(cluster.key);
    if (!map) return;
    const targetZoom = Math.max(map.getZoom(), 9);
    map.flyTo([cluster.lat, cluster.lng], Math.min(targetZoom, 12, map.getMaxZoom()), { duration: 0.45 });
  }

  const migrationRoutes = $derived.by(() => {
    if (!data?.links?.length) return [];
    // Resolve one representative coordinate per ancestor for the active filter.
    const pointByPerson = new Map<string, { person: AncestorLocation; lat: number; lng: number; place: string }>();
    for (const { person, event } of filteredPairs) {
      if (pointByPerson.has(person.id)) continue;
      const lat = event.lat ?? resolved[event.place]?.lat;
      const lng = event.lng ?? resolved[event.place]?.lng;
      if (lat === undefined || lng === undefined) continue;
      pointByPerson.set(person.id, { person, lat, lng, place: event.place });
    }
    const routes: {
      from: { person: AncestorLocation; lat: number; lng: number; place: string };
      to: { person: AncestorLocation; lat: number; lng: number; place: string };
      generation: number;
    }[] = [];
    const seen = new Set<string>();
    for (const [parentId, childId] of data.links) {
      const from = pointByPerson.get(parentId);
      const to = pointByPerson.get(childId);
      if (!from || !to) continue;
      // Skip same-town parent/child pairs (~1km threshold).
      if (Math.hypot(from.lat - to.lat, from.lng - to.lng) < 0.01) continue;
      const edgeKey = `${parentId}->${childId}`;
      if (seen.has(edgeKey)) continue;
      seen.add(edgeKey);
      routes.push({ from, to, generation: from.person.generation });
    }
    return routes;
  });

  function curvedArc(a: [number, number], b: [number, number]): [number, number][] {
    const midLat = (a[0] + b[0]) / 2;
    const midLng = (a[1] + b[1]) / 2;
    const dLat = b[0] - a[0];
    const dLng = b[1] - a[1];
    const dist = Math.hypot(dLat, dLng);
    const bend = Math.min(dist * 0.18, 2.2);
    const ctrlLat = midLat + (-dLng / (dist || 1)) * bend;
    const ctrlLng = midLng + (dLat / (dist || 1)) * bend;
    const steps = 16;
    const pts: [number, number][] = [];
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const u = 1 - t;
      pts.push([
        u * u * a[0] + 2 * u * t * ctrlLat + t * t * b[0],
        u * u * a[1] + 2 * u * t * ctrlLng + t * t * b[1],
      ]);
    }
    return pts;
  }

  const routeColors = ['#a34342', '#14685c', '#987037', '#546986', '#74617a', '#9c5e40'];

  // Rebuild markers only when cluster data changes (never on mere selection changes).
  $effect(() => {
    const currentClusters = clusters;
    if (!map || !markerLayer) return;

    markerLayer.clearLayers();
    markers.clear();

    for (const cluster of currentClusters) {
      const size = cluster.peopleCount >= 10 ? 34 : cluster.peopleCount > 1 ? 30 : 26;
      const classes = [
        'linaje-pin',
        cluster.hasCentral ? 'is-central' : '',
      ].filter(Boolean).join(' ');

      const icon = L.divIcon({
        className: 'linaje-pin-wrapper',
        html: `<span class="${classes}" style="width:${size}px;height:${size}px">${cluster.peopleCount}</span>`,
        iconSize: [size, size],
        iconAnchor: [size / 2, size / 2],
      });

      const marker = L.marker([cluster.lat, cluster.lng], { icon })
        .bindTooltip(
          `${cluster.title} (${cluster.peopleCount} ${cluster.peopleCount === 1 ? 'persona' : 'personas'})`,
          { direction: 'top', offset: [0, -size / 2] },
        )
        .on('click', () => { void revealCluster(cluster.key); });

      marker.addTo(markerLayer);
      markers.set(cluster.key, marker);
    }

    if (currentClusters.length && !hasFitted) {
      hasFitted = true;
      fitAll();
    }
  });

  // Update selection highlight in place without destroying Leaflet markers.
  $effect(() => {
    const currentActive = activeClusterKey;
    void clusters;
    for (const [key, marker] of markers) {
      const pin = marker.getElement()?.querySelector('.linaje-pin');
      if (pin) pin.classList.toggle('is-selected', key === currentActive);
      marker.setZIndexOffset(key === currentActive ? 1000 : 0);
    }
  });

  // Render optional generational migration arcs.
  $effect(() => {
    const enabled = showRoutes;
    const routes = migrationRoutes;
    if (!map || !routeLayer) return;
    routeLayer.clearLayers();
    if (!enabled || !routes.length) return;
    for (const route of routes) {
      const color = routeColors[(route.generation - 1) % routeColors.length] ?? '#14685c';
      const arc = curvedArc([route.from.lat, route.from.lng], [route.to.lat, route.to.lng]);
      L.polyline(arc, {
        color,
        weight: 2.2,
        opacity: 0.68,
        dashArray: route.generation > 3 ? '5 4' : undefined,
      })
        .bindTooltip(
          `${displayName(route.from.person)} (${route.from.place}) → ${displayName(route.to.person)} (${route.to.place})`,
          { sticky: true },
        )
        .addTo(routeLayer);
    }
  });

  function choosePerson(id: string) {
    dialog.close();
    select(id);
  }
</script>

<dialog class="ancestor-map-dialog" bind:this={dialog} aria-labelledby={headingId} onclose={dismiss}>
  <header class="map-header">
    <div class="map-title-group">
      <div class="map-title-row">
        <span class="map-badge"><MapPin size={19} /></span>
        <div>
          <h2 id={headingId}>Mapa de antepasados</h2>
          {#if data}
            <p class="quiet">
              {displayName(data.root)}
              {#if data.totalAncestors > 0}
                · {ancestorsWithPlaces.toLocaleString('es')} de {data.totalAncestors.toLocaleString('es')} antepasados con ubicación
              {:else}
                · Sin antepasados registrados
              {/if}
            </p>
          {/if}
        </div>
      </div>
      <div class="map-controls-group">
        <div class="map-filters" role="group" aria-label="Filtrar ubicaciones por evento">
          {#each filters as item (item.value)}
            <button
              type="button"
              class:active={filter === item.value}
              aria-pressed={filter === item.value}
              onclick={() => { filter = item.value; hasFitted = false; activeClusterKey = null; }}
            >
              {item.label}
            </button>
          {/each}
        </div>
        {#if migrationRoutes.length > 0}
          <button
            type="button"
            class="route-toggle"
            class:active={showRoutes}
            aria-pressed={showRoutes}
            title="Mostrar trayectorias migratorias entre generaciones"
            onclick={() => { showRoutes = !showRoutes; }}
          >
            <Route size={14} /> Rutas ({migrationRoutes.length})
          </button>
        {/if}
      </div>
    </div>
    <button class="icon-button" type="button" aria-label="Cerrar mapa" onclick={() => dialog.close()}>
      <X size={20} />
    </button>
  </header>

  {#if error}
    <p class="inline-error" role="alert">{error}</p>
  {/if}

  <div class="map-body">
    <div class="map-stage">
      <div class="map-canvas" bind:this={mapHost}></div>
      {#if clusters.length > 0}
        <button
          type="button"
          class="secondary-button map-fit-btn"
          title="Ajustar mapa a todos los lugares"
          aria-label="Ajustar mapa a todos los lugares"
          onclick={fitAll}
        >
          <Maximize size={15} /> Ajustar vista
        </button>
      {/if}
      {#if basic}
        <div class="map-fallback" role="status">
          Mapa básico sin conexión al servidor
          <button type="button" onclick={() => background?.retry()}>Reintentar</button>
        </div>
      {/if}
      {#if geocoding}
        <div class="map-progress" role="status" aria-live="polite">
          <LoaderCircle size={14} class="spin" />
          <span>Ubicando lugares… {geocodingDone} / {geocodingTotal}</span>
        </div>
      {/if}
    </div>

    <aside class="map-sidebar" aria-label="Lugares y antepasados">
      {#if loading}
        <div class="map-empty">
          <LoaderCircle size={22} class="spin" />
          <p>Recopilando ubicaciones…</p>
        </div>
      {:else if !data || !filteredPairs.length}
        <div class="map-empty">
          <MapPin size={24} />
          <strong>Sin ubicaciones para mostrar</strong>
          <p class="quiet">
            {#if filter !== 'primary' && data?.people.length}
              No hay eventos de este tipo con lugar registrado. Prueba con otro filtro.
            {:else}
              Los antepasados de la persona central no tienen lugares registrados en este GEDCOM.
            {/if}
          </p>
        </div>
      {:else if !clusters.length && geocoding}
        <div class="map-empty">
          <LoaderCircle size={22} class="spin" />
          <p>Buscando coordenadas de {geocodingTotal} {geocodingTotal === 1 ? 'lugar' : 'lugares'}…</p>
        </div>
      {:else if !clusters.length}
        <div class="map-empty">
          <AlertCircle size={24} />
          <strong>No se pudieron ubicar los lugares</strong>
          <p class="quiet">{geocodeError || 'Comprueba tu conexión a internet o revisa los nombres de lugar en el GEDCOM.'}</p>
        </div>
      {:else}
        <div class="sidebar-summary">
          <span><strong>{clusters.length}</strong> {clusters.length === 1 ? 'lugar' : 'lugares'}</span>
          <span class="legend-pills">
            <span class="dot ancestor"></span> Antepasados
            {#if clusters.some(cluster => cluster.hasCentral)}
              <span class="dot central"></span> Central
            {/if}
          </span>
        </div>

        <div class="cluster-list">
          {#each clusters as cluster (cluster.key)}
            {@const expanded = activeClusterKey === cluster.key || clusters.length <= 3}
            <section class="cluster-card" class:selected={activeClusterKey === cluster.key}>
              <button
                type="button"
                class="cluster-head"
                aria-expanded={expanded}
                onclick={() => focusCluster(cluster)}
              >
                <span class="cluster-count" class:central={cluster.hasCentral}>{cluster.peopleCount}</span>
                <span class="cluster-title">{cluster.title}</span>
              </button>

              {#if expanded}
                <ul class="cluster-people">
                  {#each cluster.entries as entry, i (`${entry.person.id}-${entry.event.kind}-${i}`)}
                    <li>
                      <button
                        type="button"
                        class="ancestor-row"
                        onclick={() => choosePerson(entry.person.id)}
                      >
                        <div class="ancestor-info">
                          <span class="ancestor-name">{displayName(entry.person)}</span>
                          <span class="ancestor-meta">
                            <span class="gen-tag" class:central={entry.person.generation === 0}>
                              {generationLabel(entry.person.generation, entry.person.sex)}
                            </span>
                            <span>{eventNames[entry.event.kind] ?? entry.event.kind}{#if entry.event.date} · {cardDate(entry.event.date)}{/if}</span>
                          </span>
                          {#if entry.event.place !== cluster.title}
                            <span class="ancestor-subplace">{entry.event.place}</span>
                          {:else if life(entry.person.birth, entry.person.death)}
                            <span class="ancestor-subplace">{life(entry.person.birth, entry.person.death)}</span>
                          {/if}
                        </div>
                        <ChevronRight size={15} />
                      </button>
                    </li>
                  {/each}
                </ul>
              {/if}
            </section>
          {/each}
        </div>
      {/if}

      {#if unresolved.length > 0 || geocodeError}
        <details class="unresolved-box">
          <summary>
            <AlertCircle size={14} />
            {unresolved.length} {unresolved.length === 1 ? 'lugar sin localizar' : 'lugares sin localizar'}
          </summary>
          {#if geocodeError}<p class="inline-error">{geocodeError}</p>{/if}
          <ul>
            {#each unresolved as place (place)}
              <li>{place}</li>
            {/each}
          </ul>
        </details>
      {/if}
    </aside>
  </div>
</dialog>

<style>
  .ancestor-map-dialog {
    width: min(1140px, calc(100% - var(--safe-left) - var(--safe-right) - 24px));
    height: min(84dvh, 780px);
    max-height: calc(100dvh - var(--safe-top) - var(--safe-bottom) - 24px);
    padding: 0;
    overflow: hidden;
  }
  .ancestor-map-dialog[open] {
    display: flex;
    flex-direction: column;
  }

  .map-header {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 12px;
    padding: 14px 18px;
    border-bottom: 1px solid var(--line);
    background: #ffffff;
    flex: none;
  }
  .map-title-group {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 10px 18px;
    flex: 1;
    min-width: 0;
  }
  .map-title-row {
    display: flex;
    align-items: center;
    gap: 11px;
    min-width: 0;
  }
  .map-badge {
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
  .map-title-row h2 {
    font: 650 clamp(22px, 2.4vw, 28px)/1.05 var(--font-display);
    margin: 0 0 2px;
  }
  .map-title-row p {
    margin: 0;
    overflow-wrap: anywhere;
  }

  .map-controls-group {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 7px;
    max-width: 100%;
  }
  .route-toggle {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    min-height: 36px;
    padding: 0 10px;
    border: 1px solid var(--line);
    border-radius: 6px;
    background: var(--white);
    font-size: 12px;
    font-weight: 740;
    color: var(--color-ink);
  }
  .route-toggle:hover { background: var(--hover-warm); }
  .route-toggle.active {
    background: var(--accent-soft);
    border-color: var(--accent-border);
    color: var(--accent-ink);
  }
  .map-filters {
    display: inline-flex;
    align-items: center;
    gap: 3px;
    padding: 3px;
    border: 1px solid var(--line);
    border-radius: 5px;
    background: var(--white);
  }
  .map-filters button {
    min-height: 30px;
    padding: 0 10px;
    border-radius: 4px;
    font-size: 12px;
    font-weight: 740;
    color: var(--color-ink);
  }
  .map-filters button:hover {
    background: var(--hover-warm);
  }
  .map-filters button.active {
    background: var(--accent);
    color: #ffffff;
  }

  .map-body {
    flex: 1;
    min-height: 0;
    display: grid;
    grid-template-columns: minmax(0, 1fr) clamp(280px, 31%, 360px);
  }

  .map-stage {
    position: relative;
    min-width: 0;
    min-height: 0;
    background: #e4ece8;
  }
  .map-canvas {
    position: absolute;
    inset: 0;
    z-index: 0;
    background: #d3e7ed;
  }
  .map-canvas :global(.map-city) {
    text-align: center;
    font: 600 12px/20px var(--font-sans);
    text-shadow: 0 0 3px white, 0 0 3px white;
    pointer-events: none;
  }
  .map-fallback {
    position: absolute;
    bottom: 24px;
    left: 8px;
    right: 8px;
    margin: auto;
    width: fit-content;
    padding: 5px 10px;
    background: #fffffff2;
    border-radius: 8px;
    font-size: 12px;
  }
  .map-fallback button {
    color: var(--accent);
    font-weight: 800;
    text-decoration: underline;
  }
  .map-fallback + .map-progress { bottom: 76px; }
  .map-fit-btn {
    position: absolute;
    z-index: 400;
    right: 12px;
    top: 12px;
    min-height: 32px;
    padding: 0 10px;
    background: #ffffffee;
    border-color: #d9e4df;
    box-shadow: 0 2px 6px #3727151a;
  }
  .map-progress {
    position: absolute;
    z-index: 400;
    left: 12px;
    bottom: 24px;
    display: inline-flex;
    align-items: center;
    gap: 7px;
    padding: 6px 11px;
    border-radius: 999px;
    border: 1px solid #d9e4df;
    background: #fffffff2;
    color: var(--color-ink);
    font-size: 12px;
    font-weight: 700;
    box-shadow: 0 2px 8px #3727151f;
  }

  .map-sidebar {
    display: flex;
    flex-direction: column;
    min-height: 0;
    border-left: 1px solid var(--line);
    background: #ffffff;
  }
  .sidebar-summary {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    padding: 10px 14px;
    border-bottom: 1px solid var(--line);
    font-size: 12px;
    color: var(--muted);
    flex: none;
  }
  .sidebar-summary strong {
    color: var(--color-ink);
  }
  .legend-pills {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    font-size: 11px;
  }
  .dot {
    width: 9px;
    height: 9px;
    border-radius: 50%;
    display: inline-block;
  }
  .dot.ancestor {
    background: var(--accent);
  }
  .dot.central {
    background: var(--wine);
  }

  .cluster-list {
    flex: 1;
    min-height: 0;
    overflow: auto;
    padding: 10px;
    display: flex;
    flex-direction: column;
    gap: 8px;
  }
  .cluster-card {
    flex: none;
    border: 1px solid var(--line);
    border-radius: 6px;
    background: var(--white);
    overflow: hidden;
  }
  .cluster-card.selected {
    border-color: var(--accent);
    box-shadow: 0 0 0 1px var(--accent-border);
  }
  .cluster-head {
    width: 100%;
    display: flex;
    align-items: center;
    gap: 9px;
    padding: 9px 11px;
    text-align: left;
    font-size: 13px;
    font-weight: 750;
    color: var(--color-ink);
  }
  .cluster-head:hover {
    background: var(--hover-warm);
  }
  .cluster-count {
    min-width: 24px;
    height: 24px;
    padding: 0 6px;
    border-radius: 999px;
    background: var(--accent);
    color: #fff8ea;
    font-size: 11px;
    font-weight: 800;
    display: inline-grid;
    place-items: center;
    flex: none;
  }
  .cluster-count.central {
    background: var(--wine);
  }
  .cluster-title {
    min-width: 0;
    overflow-wrap: anywhere;
  }

  .cluster-people {
    list-style: none;
    margin: 0;
    padding: 4px 6px 6px;
    border-top: 1px solid #d9e4df;
    display: flex;
    flex-direction: column;
    gap: 2px;
  }
  .ancestor-row {
    width: 100%;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    padding: 6px 7px;
    border-radius: 5px;
    text-align: left;
    color: var(--color-ink);
  }
  .ancestor-row:hover {
    background: var(--accent-soft);
  }
  .ancestor-row > :global(svg) {
    flex: none;
    color: var(--muted);
  }
  .ancestor-info {
    display: flex;
    flex-direction: column;
    gap: 2px;
    min-width: 0;
  }
  .ancestor-name {
    font-size: 12.5px;
    font-weight: 750;
    color: #2f4334;
    overflow-wrap: anywhere;
  }
  .ancestor-meta {
    overflow-wrap: anywhere;
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 5px;
    font-size: 11px;
    color: var(--muted);
  }
  .gen-tag {
    padding: 1px 6px;
    border-radius: 999px;
    background: #eaf2ee;
    color: #4f4636;
    font-weight: 700;
  }
  .gen-tag.central {
    background: #f2dfe0;
    color: var(--wine);
  }
  .ancestor-subplace {
    font-size: 11px;
    color: var(--muted);
    overflow-wrap: anywhere;
  }

  .map-empty {
    flex: 1;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    text-align: center;
    gap: 8px;
    padding: 24px 18px;
    color: var(--muted);
  }
  .map-empty strong {
    color: var(--color-ink);
    font-size: 14px;
  }
  .map-empty p {
    margin: 0;
    font-size: 12px;
  }

  .unresolved-box {
    border-top: 1px solid var(--line);
    padding: 9px 14px;
    font-size: 12px;
    background: #eff5f2;
    flex: none;
    max-height: min(150px, 30%);
    overflow: auto;
  }
  .unresolved-box summary {
    display: flex;
    align-items: center;
    gap: 6px;
    color: #7b592e;
    font-weight: 750;
    cursor: pointer;
  }
  .unresolved-box ul {
    margin: 6px 0 0;
    padding-left: 18px;
    color: var(--muted);
  }

  :global(.linaje-pin-wrapper) {
    background: transparent;
    border: 0;
  }
  :global(.linaje-pin) {
    display: grid;
    place-items: center;
    border-radius: 50%;
    background: #14685c;
    color: #fff8ea;
    border: 2px solid #ffffff;
    box-shadow: 0 2px 8px rgba(34, 28, 18, 0.35);
    font-family: var(--font-sans);
    font-size: 12px;
    font-weight: 800;
    transition: transform 0.14s ease, box-shadow 0.14s ease;
  }
  :global(.linaje-pin:hover) {
    transform: scale(1.12);
  }
  :global(.linaje-pin.is-central) {
    background: #a34342;
    border-color: #f4dfac;
  }
  :global(.linaje-pin.is-selected) {
    transform: scale(1.18);
    box-shadow: 0 0 0 3px #987037, 0 4px 12px rgba(34, 28, 18, 0.45);
  }
  :global(.spin) {
    animation: linaje-spin 1s linear infinite;
  }
  @keyframes linaje-spin {
    to { transform: rotate(360deg); }
  }

  @media (max-width: 760px) {
    .ancestor-map-dialog {
      height: min(90dvh, 840px);
    }
    .map-header {
      padding: 10px 12px;
      position: relative;
    }
    .map-header > .icon-button {
      position: absolute;
      right: 8px;
      top: 8px;
    }
    .map-title-row {
      padding-right: 36px;
    }
    .map-controls-group {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 7px;
    max-width: 100%;
  }
  .route-toggle {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    min-height: 36px;
    padding: 0 10px;
    border: 1px solid var(--line);
    border-radius: 6px;
    background: var(--white);
    font-size: 12px;
    font-weight: 740;
    color: var(--color-ink);
  }
  .route-toggle:hover { background: var(--hover-warm); }
  .route-toggle.active {
    background: var(--accent-soft);
    border-color: var(--accent-border);
    color: var(--accent-ink);
  }
  .map-filters {
      max-width: 100%;
      overflow-x: auto;
    }
    .map-filters button {
      padding: 0 6px;
    }
    .sidebar-summary {
      padding: 6px 10px;
      flex-wrap: wrap;
    }
    .ancestor-name { font-size: 14px; }
    .ancestor-meta, .ancestor-subplace { font-size: 12px; }
    .cluster-list { padding: 6px; }
    .map-body {
      grid-template-columns: minmax(0, 1fr);
      grid-template-rows: minmax(0, 1fr) minmax(0, 1fr);
    }
    .map-sidebar {
      border-left: 0;
      border-top: 1px solid var(--line);
    }
  }

  @media (min-width: 560px) and (max-height: 500px) {
    .ancestor-map-dialog { height: calc(100dvh - 24px); }
    .map-body {
      grid-template-columns: minmax(0, 1fr) minmax(260px, 44%);
      grid-template-rows: minmax(0, 1fr);
    }
    .map-sidebar {
      border-left: 1px solid var(--line);
      border-top: 0;
    }
    .map-header { padding: 6px 10px; }
    .map-title-group { padding-right: 36px; gap: 4px; }
    .map-title-row { padding-right: 0; flex: 1 1 200px; }
    .map-badge { display: none; }
  }
</style>
