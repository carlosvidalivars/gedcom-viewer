<script lang="ts">
  import { onMount, tick, untrack } from 'svelte';
  import L from 'leaflet';
  import 'leaflet/dist/leaflet.css';
  import { groupMapLocations, MAP_CLUSTER_DISTANCE } from '../lib/map-clusters';
  import { mapBackground, type MapSource, type MapStatus } from '../lib/map-background';
  import AlertCircle from '@lucide/svelte/icons/circle-exclamation-point';
  import ChevronRight from '@lucide/svelte/icons/chevron-right';
  import Clock from '@lucide/svelte/icons/clock';
  import LoaderCircle from '@lucide/svelte/icons/loader-circle';
  import MapPin from '@lucide/svelte/icons/map-pin';
  import Maximize from '@lucide/svelte/icons/maximize';
  import Pause from '@lucide/svelte/icons/pause';
  import Play from '@lucide/svelte/icons/play';
  import RotateCcw from '@lucide/svelte/icons/rotate-ccw';
  import Route from '@lucide/svelte/icons/route';
  import X from '@lucide/svelte/icons/x';
  import { cardDate, displayName, eventNames, life } from '../lib/format';
  import { geocodePlace, getCachedPlace } from '../lib/geocoding';
  import type { GeoPoint } from '../lib/geocoding';
  import {
    TIMELINE_WINDOW_HALF_YEARS,
    buildYearHistogram,
    historicalMapYear,
    isYearVisible,
    resolveEntryYear,
    type TimelineMode,
  } from '../lib/map-timeline';
  import type { AncestorEventPlace, AncestorLocation, AncestorLocations } from '../lib/types';

  type Filter = 'primary' | 'birth' | 'death' | 'all';

  type MappedEntry = {
    person: AncestorLocation;
    event: AncestorEventPlace;
    lat: number;
    lng: number;
    approx: boolean;
    year: number | null;
  };

  type LocationCluster = {
    key: string;
    lat: number;
    lng: number;
    title: string;
    entries: MappedEntry[];
    peopleCount: number;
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
  let map = $state.raw<L.Map>();
  let zoom = $state(5);
  let maxZoom = $state(19);
  let groupKey = $state<string | null>(null);
  let selectedGroupHint = $state.raw<{ anchors: string[]; titles: string[] } | null>(null);
  let mapSource = $state<MapSource>('vintage');
  let mapStatus = $state<MapStatus>('ready');
  let background: ReturnType<typeof mapBackground> | undefined;
  type MarkerRecord = {
    marker: L.Marker;
    count: number;
    label: string;
  };
  let markerLayer: L.LayerGroup | undefined;
  let routeLayer: L.LayerGroup | undefined;
  let markers = new Map<string, MarkerRecord>();
  let routeLines = new Map<string, L.Polyline>();

  let filter = $state<Filter>('primary');
  let showRoutes = $state(false);
  let timelineOpen = $state(false);
  let timelinePlaying = $state(false);
  let timelineMode = $state<TimelineMode>('cumulative');
  let timelineSpeed = $state<1 | 2 | 4>(1);
  let timelineYear = $state(0);
  let timelineRaf = 0;
  let timelineLastTick = 0;
  let timelineLastRender = 0;
  let timelineFloatYear = 0;
  const PLAYBACK_FRAME_MS = 66;
  let resolved = $state.raw<Record<string, GeoPoint>>({});
  let unresolved = $state<string[]>([]);
  let geocoding = $state(false);
  let geocodingDone = $state(0);
  let geocodingTotal = $state(0);
  let geocodeError = $state('');
  let geocodeRetry = $state(0);
  let activeClusterKey = $state<string | null>(null);
  let failedPlaces = new Set<string>();
  let forcedRetryPlaces = new Set<string>();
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

  const allResolvedEntries = $derived.by(() => {
    const entries: MappedEntry[] = [];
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
      entries.push({
        person,
        event,
        lat,
        lng,
        approx,
        year: resolveEntryYear(event.date, person.birth, person.death),
      });
    }
    return entries;
  });

  const timelineBounds = $derived.by(() => {
    let minYear = Infinity;
    let maxYear = -Infinity;
    const years: number[] = [];
    let undatedCount = 0;
    // Timeline bounds depend only on dated ancestor events, not on geocoding
    // progress, so the scrubber never jumps or closes while places resolve.
    for (const { person, event } of filteredPairs) {
      const year = resolveEntryYear(event.date, person.birth, person.death);
      if (year === null) {
        undatedCount++;
      } else {
        years.push(year);
        if (year < minYear) minYear = year;
        if (year > maxYear) maxYear = year;
      }
    }
    const available = years.length >= 2 && maxYear > minYear;
    return {
      available,
      minYear,
      maxYear,
      datedCount: years.length,
      undatedCount,
      histogram: available ? buildYearHistogram(years, minYear, maxYear, 32) : [],
    };
  });

  const mapYear = $derived(historicalMapYear(
    timelineOpen && timelineBounds.available ? timelineYear : null,
    timelineBounds.minYear, timelineBounds.maxYear,
  ));
  $effect(() => {
    if (map) background?.update(mapSource, mapSource === 'historical' ? mapYear : 0);
  });

  const visibleEntries = $derived.by(() => {
    if (!timelineOpen || !timelineBounds.available) return allResolvedEntries;
    const year = Math.round(timelineYear);
    return allResolvedEntries.filter(entry => isYearVisible(entry.year, year, timelineMode, false));
  });

  function buildClusters(entries: MappedEntry[]): LocationCluster[] {
    // Keep distinct coordinates available at street level. Only the map
    // combines neighbouring locations, never the list or timeline totals.
    const groups = new Map<string, MappedEntry[]>();
    for (const entry of entries) {
      const key = `${entry.lat},${entry.lng}`;
      const group = groups.get(key);
      if (group) group.push(entry);
      else groups.set(key, [entry]);
    }

    const list: LocationCluster[] = [];
    for (const [key, items] of groups) {
      const { lat, lng } = items[0];
      const title = items.reduce((name, e) =>
        e.event.place.length < name.length ? e.event.place : name, items[0].event.place);
      items.sort((a, b) =>
        a.person.generation - b.person.generation
        || a.person.name.localeCompare(b.person.name, 'es'),
      );

      const uniquePeople = new Set<string>();
      let hasCentral = false;
      let minGeneration = Infinity;
      for (const entry of items) {
        uniquePeople.add(entry.person.id);
        if (entry.person.generation === 0) hasCentral = true;
        if (entry.person.generation < minGeneration) minGeneration = entry.person.generation;
      }

      list.push({
        key,
        lat,
        lng,
        title,
        entries: items,
        peopleCount: uniquePeople.size,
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
  }

  const allClusters = $derived(buildClusters(allResolvedEntries));
  const clusters = $derived(timelineOpen && timelineBounds.available ? buildClusters(visibleEntries) : allClusters);
  const pins = $derived.by(() => {
    const instance = map;
    if (!instance) return [];
    const projected = clusters.map(location => ({
      key: location.key, location, point: instance.project(location, zoom),
    }));
    return groupMapLocations(projected, item => item.point).map(group => {
      const locations = group.map(item => item.location);
      const centre = group.reduce((sum, item) => sum.add(item.point), L.point(0, 0)).divideBy(group.length);
      const people = new Set<string>();
      for (const location of locations) {
        for (const entry of location.entries) people.add(entry.person.id);
      }
      return {
        key: locations.map(location => location.key).join('|'),
        position: instance.unproject(centre, zoom),
        locations,
        peopleCount: people.size,
        hasCentral: locations.some(location => location.hasCentral),
      };
    });
  });
  type MapPinGroup = (typeof pins)[number];
  const selectedGroup = $derived.by(() => {
    if (!groupKey) return undefined;
    const exact = pins.find(pin => pin.key === groupKey);
    if (exact) return exact;
    const hint = selectedGroupHint;
    if (!hint) return undefined;
    return pins.find(pin => pin.locations.some(location =>
      hint.anchors.includes(location.key) || hint.titles.includes(location.title)));
  });
  const listedLocations = $derived(selectedGroup?.locations ?? clusters);
  const visiblePeopleCount = $derived.by(() => {
    const ids = new Set<string>();
    for (const entry of visibleEntries) ids.add(entry.person.id);
    return ids.size;
  });

  function stopPlayback() {
    timelinePlaying = false;
    if (timelineRaf) {
      cancelAnimationFrame(timelineRaf);
      timelineRaf = 0;
    }
  }

  function startPlayback() {
    if (!timelineBounds.available) return;
    const { minYear, maxYear } = timelineBounds;
    if (timelineYear >= maxYear || timelineYear < minYear) {
      timelineYear = minYear;
    }
    timelineFloatYear = timelineYear;
    timelinePlaying = true;
    timelineLastTick = performance.now();
    timelineLastRender = 0;
    const tickFrame = (now: number) => {
      if (!timelinePlaying || !timelineOpen || !timelineBounds.available) {
        timelineRaf = 0;
        return;
      }
      const dt = Math.min(0.1, Math.max(0, (now - timelineLastTick) / 1000));
      timelineLastTick = now;
      const span = Math.max(1, timelineBounds.maxYear - timelineBounds.minYear);
      // Aim for ~18s full sweep at 1x regardless of total century span.
      const yearsPerSec = Math.max(3.5, span / 18) * timelineSpeed;
      timelineFloatYear = Math.min(timelineBounds.maxYear, timelineFloatYear + dt * yearsPerSec);
      if (timelineFloatYear >= timelineBounds.maxYear) {
        timelineYear = timelineBounds.maxYear;
        timelinePlaying = false;
        timelineRaf = 0;
        return;
      }
      // Limit UI clustering and date filtering to ~15 fps even at 4x speed.
      if (now - timelineLastRender >= PLAYBACK_FRAME_MS) {
        const rounded = Math.round(timelineFloatYear);
        if (rounded !== timelineYear) timelineYear = rounded;
        timelineLastRender = now;
      }
      timelineRaf = requestAnimationFrame(tickFrame);
    };
    if (timelineRaf) cancelAnimationFrame(timelineRaf);
    timelineRaf = requestAnimationFrame(tickFrame);
  }

  function toggleTimeline() {
    if (timelineOpen) {
      stopPlayback();
      timelineOpen = false;
      return;
    }
    if (!timelineBounds.available) return;
    timelineOpen = true;
    timelineYear = timelineBounds.minYear;
    timelineFloatYear = timelineBounds.minYear;
    if (allMigrationRoutes.length > 0 && !showRoutes) showRoutes = true;
    const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (!reduced) startPlayback();
  }

  function scrubTimeline(year: number) {
    stopPlayback();
    timelineYear = year;
    timelineFloatYear = year;
  }

  function resetTimeline() {
    stopPlayback();
    if (!timelineBounds.available) return;
    timelineYear = timelineBounds.minYear;
    timelineFloatYear = timelineBounds.minYear;
  }

  function cycleSpeed() {
    timelineSpeed = timelineSpeed === 1 ? 2 : timelineSpeed === 2 ? 4 : 1;
  }

  // Clamp timeline year if the active filter changes the available bounds.
  $effect(() => {
    const bounds = timelineBounds;
    if (!bounds.available) {
      if (timelineOpen) {
        stopPlayback();
        timelineOpen = false;
      }
      return;
    }
    if (timelineYear < bounds.minYear || timelineYear > bounds.maxYear) {
      timelineYear = Math.min(bounds.maxYear, Math.max(bounds.minYear, timelineYear || bounds.minYear));
      timelineFloatYear = timelineYear;
    }
  });

  // Reset view state only when the ancestor dataset itself changes.
  $effect(() => {
    const currentData = data;
    void currentData;
    stopPlayback();
    timelineOpen = false;
    resolved = {};
    unresolved = [];
    failedPlaces.clear();
    forcedRetryPlaces.clear();
    geocodeError = '';
    geocoding = false;
    geocodingDone = 0;
    geocodingTotal = 0;
    activeClusterKey = null;
    groupKey = null;
    selectedGroupHint = null;
    hasFitted = false;
  });

  // Geocode only places returned by pickEvents for the active filter.
  $effect(() => {
    const currentData = data;
    const currentFilter = filter;
    const retry = geocodeRetry;
    void retry;
    if (!currentData) return;

    const uniquePlaces: string[] = [];
    const seen = new Set<string>();
    for (const person of currentData.people) {
      for (const event of pickEvents(person, currentFilter)) {
        if (event.lat !== undefined && event.lng !== undefined) continue;
        if (!seen.has(event.place)) {
          seen.add(event.place);
          uniquePlaces.push(event.place);
        }
      }
    }

    const currentResolved = untrack(() => resolved);
    const initialResolved: Record<string, GeoPoint> = { ...currentResolved };
    const missing: string[] = [];
    const pending: { place: string; force: boolean }[] = [];
    for (const place of uniquePlaces) {
      const cached = getCachedPlace(place);
      if (cached) {
        initialResolved[place] = cached;
      } else if (forcedRetryPlaces.has(place)) {
        pending.push({ place, force: true });
      } else if (cached === null || failedPlaces.has(place)) {
        missing.push(place);
      } else {
        pending.push({ place, force: false });
      }
    }
    resolved = initialResolved;
    unresolved = missing;

    if (!pending.length) {
      geocoding = false;
      geocodingDone = 0;
      geocodingTotal = 0;
      return;
    }

    const controller = new AbortController();
    geocoding = true;
    geocodingTotal = pending.length;
    geocodingDone = 0;

    let batch: Record<string, GeoPoint> = {};
    let batchTimer: ReturnType<typeof setTimeout> | undefined;

    const flushResolved = () => {
      if (batchTimer !== undefined) {
        clearTimeout(batchTimer);
        batchTimer = undefined;
      }
      const keys = Object.keys(batch);
      if (!keys.length) return;
      const toMerge = batch;
      batch = {};
      resolved = { ...untrack(() => resolved), ...toMerge };
    };

    const scheduleFlush = () => {
      if (batchTimer !== undefined) return;
      batchTimer = setTimeout(() => {
        batchTimer = undefined;
        flushResolved();
      }, 200);
    };

    const addUnresolved = (places: string[]) => {
      const current = untrack(() => unresolved);
      const seenUnresolved = new Set(current);
      const next = [...current];
      for (const place of places) {
        if (!seenUnresolved.has(place)) {
          seenUnresolved.add(place);
          next.push(place);
        }
      }
      unresolved = next;
    };

    void (async () => {
      for (let i = 0; i < pending.length; i++) {
        if (controller.signal.aborted) return;
        const { place, force } = pending[i];
        try {
          const point = await geocodePlace(place, controller.signal, force);
          if (controller.signal.aborted) return;
          forcedRetryPlaces.delete(place);
          failedPlaces.delete(place);
          if (point) {
            batch[place] = point;
            scheduleFlush();
          } else {
            addUnresolved([place]);
          }
        } catch (reason) {
          if (controller.signal.aborted) return;
          geocodeError = reason instanceof Error
            ? reason.message
            : 'No se pudo consultar el servicio de geocodificación.';
          const remaining = pending.slice(i).map(item => item.place);
          for (const pendingPlace of remaining) {
            failedPlaces.add(pendingPlace);
            forcedRetryPlaces.delete(pendingPlace);
          }
          addUnresolved(remaining);
          break;
        } finally {
          if (!controller.signal.aborted) geocodingDone++;
        }
      }
      if (!controller.signal.aborted) {
        flushResolved();
        geocoding = false;
      }
    })();

    return () => {
      controller.abort();
      if (batchTimer !== undefined) clearTimeout(batchTimer);
    };
  });

  function retryUnresolved() {
    if (!unresolved.length && !geocodeError) return;
    for (const place of unresolved) {
      forcedRetryPlaces.add(place);
      failedPlaces.delete(place);
    }
    geocodeError = '';
    unresolved = [];
    geocodeRetry++;
  }

  // Initialize Leaflet map when dialog mounts
  onMount(() => {
    const element = dialog;
    element.showModal();

    const instance = L.map(mapHost, {
      center: [40.0, -3.5],
      zoom: 5,
      minZoom: 1,
      zoomControl: true,
    });

    instance.on('zoomlevelschange', () => { maxZoom = instance.getMaxZoom(); });
    instance.on('tooltipopen', ({ tooltip }) => {
      if (tooltip.options.sticky) return; // Route labels follow the pointer.
      function placeLabel() {
        const element = tooltip.getElement();
        const location = tooltip.getLatLng();
        if (!element || !location) return;
        const { x, y } = instance.latLngToContainerPoint(location);
        const size = instance.getSize();
        const half = element.offsetWidth / 2 + 8;
        const shift = Math.round(Math.max(half, Math.min(x, size.x - half)) - x);
        // Leave space for the marker, the arrow and the controls at the top.
        const below = y < element.offsetHeight + 28 + 52 && y < size.y / 2 + 12;
        tooltip.options.direction = below ? 'bottom' : 'top';
        tooltip.options.offset = L.point(shift, below ? 22 : -22);
        element.style.setProperty('--arrow-shift', `${-shift}px`);
        tooltip.setLatLng(location);
      }
      placeLabel();
      instance.on('moveend resize', placeLabel);
      tooltip.on('contentupdate', placeLabel);
      tooltip.once('remove', () => {
        instance.off('moveend resize', placeLabel);
        tooltip.off('contentupdate', placeLabel);
      });
    });
    background = mapBackground(instance, status => { mapStatus = status; },
      () => Array.from(markers.values(), record => record.marker.getLatLng()));
    instance.attributionControl.addAttribution('<a href="https://municipedia.com/datos-abiertos/">Municipedia</a>');

    routeLayer = L.layerGroup().addTo(instance);
    markerLayer = L.layerGroup().addTo(instance);
    L.control.scale({ imperial: false, maxWidth: 80 }).addTo(instance);
    instance.on('zoomend', () => {
      if (zoom !== instance.getZoom()) {
        groupKey = null;
        selectedGroupHint = null;
      }
      zoom = instance.getZoom();
    });
    map = instance;

    const resizeObserver = new ResizeObserver(() => {
      instance.invalidateSize();
    });
    resizeObserver.observe(mapHost);
    const resizeFrame = requestAnimationFrame(() => instance.invalidateSize());

    return () => {
      cancelAnimationFrame(resizeFrame);
      stopPlayback();
      resizeObserver.disconnect();
      background?.destroy();
      instance.remove();
      map = undefined;
      markerLayer = undefined;
      routeLayer = undefined;
      markers.clear();
      routeLines.clear();
      if (element.open) element.close();
    };
  });

  function fitAll() {
    groupKey = null;
    selectedGroupHint = null;
    const targetClusters = allClusters.length ? allClusters : clusters;
    if (!map || !targetClusters.length) return;
    if (targetClusters.length === 1) {
      map.setView([targetClusters[0].lat, targetClusters[0].lng], 10, { animate: true });
    } else {
      const bounds = L.latLngBounds(targetClusters.map(cluster => [cluster.lat, cluster.lng] as [number, number]));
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
    const point = map.project(cluster);
    let nearest = Infinity;
    for (const other of clusters) {
      if (other !== cluster) nearest = Math.min(nearest, point.distanceTo(map.project(other)));
    }
    const extra = Math.max(0, Math.ceil(Math.log2(MAP_CLUSTER_DISTANCE / nearest)));
    const target = Math.min(Math.max(9, map.getZoom() + extra), map.getMaxZoom());
    map.flyTo(cluster, target, { duration: 0.45 });
  }

  function rememberGroupHint(pin: MapPinGroup) {
    selectedGroupHint = {
      anchors: pin.locations.map(location => location.key),
      titles: pin.locations.map(location => location.title),
    };
  }

  function openPin(pin: MapPinGroup) {
    if (!map) return;
    if (pin.locations.length === 1) {
      groupKey = null;
      selectedGroupHint = null;
      void revealCluster(pin.locations[0].key);
      return;
    }
    stopPlayback();
    activeClusterKey = null;
    if (map.getZoom() >= map.getMaxZoom()) {
      // The offline map in particular may stop zooming at regional scale.
      groupKey = pin.key;
      rememberGroupHint(pin);
      dialog.querySelector('.cluster-list')?.scrollTo(0, 0);
      return;
    }
    const bounds = L.latLngBounds(pin.locations.map(({ lat, lng }) => L.latLng(lat, lng)));
    const target = map.getBoundsZoom(bounds, false, L.point(96, 96));
    map.setView(bounds.getCenter(), Math.max(map.getZoom() + 1, target));
  }

  type MigrationRoute = {
    key: string;
    label: string;
    from: { person: AncestorLocation; lat: number; lng: number; place: string };
    to: { person: AncestorLocation; lat: number; lng: number; place: string };
    generation: number;
  };

  function buildMigrationRoutes(entries: MappedEntry[]): MigrationRoute[] {
    if (!data?.links?.length) return [];
    const pointByPerson = new Map<string, { person: AncestorLocation; lat: number; lng: number; place: string }>();
    for (const entry of entries) {
      if (pointByPerson.has(entry.person.id)) continue;
      pointByPerson.set(entry.person.id, {
        person: entry.person,
        lat: entry.lat,
        lng: entry.lng,
        place: entry.event.place,
      });
    }
    const routes: MigrationRoute[] = [];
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
      const label = `${displayName(from.person)} (${from.place}) → ${displayName(to.person)} (${to.place})`;
      // Include rounded endpoints and the tooltip label so timeline, filter or
      // geocoding changes replace stale arcs instead of keeping old ones.
      const key = [
        edgeKey,
        `${from.lat.toFixed(4)},${from.lng.toFixed(4)}`,
        `${to.lat.toFixed(4)},${to.lng.toFixed(4)}`,
        label,
      ].join('|');
      routes.push({ key, label, from, to, generation: from.person.generation });
    }
    return routes;
  }

  const allMigrationRoutes = $derived(buildMigrationRoutes(allResolvedEntries));
  const migrationRoutes = $derived(
    timelineOpen && timelineBounds.available ? buildMigrationRoutes(visibleEntries) : allMigrationRoutes,
  );

  function curvedArc(a: [number, number], b: [number, number]): [number, number][] {
    const midLat = (a[0] + b[0]) / 2;
    const midLng = (a[1] + b[1]) / 2;
    // Longitude degrees shrink with cos(latitude); correct the perpendicular
    // direction so arcs keep a clean curvature at every latitude.
    const cosLat = Math.max(0.25, Math.cos((midLat * Math.PI) / 180));
    const dLat = b[0] - a[0];
    const dLng = (b[1] - a[1]) * cosLat;
    const dist = Math.hypot(dLat, dLng);
    const bend = Math.min(dist * 0.18, 2.2);
    const ctrlLat = midLat + (-dLng / (dist || 1)) * bend;
    const ctrlLng = midLng + ((dLat / (dist || 1)) * bend) / cosLat;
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

  // Leaflet treats strings as HTML. Names and places come from the GEDCOM.
  function tooltipText(label: string) {
    const text = document.createElement('span');
    text.textContent = label;
    return text;
  }

  function pulsePin(element: Element | null | undefined) {
    if (!element) return;
    element.classList.remove('is-pulse');
    void (element as HTMLElement).offsetWidth;
    element.classList.add('is-pulse');
  }

  // Diff markers in place so animated timeline playback stays smooth with zero flicker.
  $effect(() => {
    const currentPins = pins;
    const animated = timelineOpen;
    if (!map || !markerLayer) return;

    let positionsChanged = markers.size !== currentPins.length;
    const nextKeys = new Set<string>();
    for (const pin of currentPins) {
      const { key, locations, peopleCount, hasCentral } = pin;
      nextKeys.add(key);
      const grouped = locations.length > 1;
      const title = grouped ? `${locations.length} lugares` : locations[0].title;
      const action = grouped ? (zoom >= maxZoom ? 'Ver lugares' : 'Ampliar') : 'Ver personas';
      const details = `${peopleCount} ${peopleCount === 1 ? 'persona' : 'personas'} · ${action}`;
      const label = `${title}\n${details}`;
      let record = markers.get(key);
      if (!record) {
        const element = document.createElement('span');
        element.className = 'linaje-pin';
        element.classList.toggle('is-group', grouped);
        element.classList.toggle('is-entering', animated);
        const icon = L.divIcon({ className: 'linaje-pin-wrapper', html: element, iconSize: [44, 44] });
        const marker = L.marker(pin.position, { icon })
          .bindTooltip(tooltipText(label), { className: 'place-tooltip', direction: 'top', opacity: 1 })
          .on('click', () => openPin(pin))
          .addTo(markerLayer);
        record = { marker, count: 0, label: '' };
        markers.set(key, record);
        positionsChanged = true;
      }
      const wrapper = record.marker.getElement();
      const element = wrapper?.querySelector<HTMLElement>('.linaje-pin');
      if (element) {
        element.classList.toggle('is-central', hasCentral);
        if (record.count !== peopleCount) {
          const size = grouped ? 38 : peopleCount >= 10 ? 34 : peopleCount > 1 ? 30 : 26;
          element.style.width = element.style.height = `${size}px`;
          element.textContent = String(peopleCount);
          element.classList.toggle('is-large-count', peopleCount >= 1000);
          if (animated && record.count && peopleCount > record.count) pulsePin(element);
          record.count = peopleCount;
        }
      }
      if (record.label !== label) {
        wrapper?.setAttribute('aria-label', `${title} · ${details}`);
        record.marker.setTooltipContent(tooltipText(label));
        record.label = label;
      }
    }

    for (const [key, entry] of markers) {
      if (nextKeys.has(key)) continue;
      markerLayer.removeLayer(entry.marker);
      markers.delete(key);
    }

    if (positionsChanged) background?.refreshLabels();
    if (allClusters.length && !hasFitted) {
      hasFitted = true;
      fitAll();
    }
  });

  // Update selection highlight in place without destroying Leaflet markers.
  $effect(() => {
    const currentActive = activeClusterKey;
    for (const pin of pins) {
      const entry = markers.get(pin.key);
      if (!entry) continue;
      const selected = pin.key === groupKey || pin.locations.some(location => location.key === currentActive);
      entry.marker.getElement()?.querySelector('.linaje-pin')?.classList.toggle('is-selected', selected);
      entry.marker.setZIndexOffset(selected ? 1000 : 0);
    }
  });

  // Keep the selected group across timeline scrubbing when a pin still
  // matches one of the same anchors or place names.
  $effect(() => {
    if (!groupKey) return;
    if (pins.some(pin => pin.key === groupKey)) return;
    const hint = selectedGroupHint;
    if (!hint) {
      groupKey = null;
      return;
    }
    const match = pins.find(pin => pin.locations.some(location =>
      hint.anchors.includes(location.key) || hint.titles.includes(location.title)));
    if (match) {
      groupKey = match.key;
      rememberGroupHint(match);
    } else {
      groupKey = null;
      selectedGroupHint = null;
    }
  });

  // Drop a stale active cluster selection when scrubbing hides its place.
  $effect(() => {
    const active = activeClusterKey;
    if (!active) return;
    if (!clusters.some(cluster => cluster.key === active)) {
      activeClusterKey = null;
    }
  });

  // Diff optional generational migration arcs cleanly during playback.
  $effect(() => {
    const enabled = showRoutes;
    const routes = migrationRoutes;
    if (!map || !routeLayer) return;

    if (!enabled || !routes.length) {
      if (routeLines.size) {
        routeLayer.clearLayers();
        routeLines.clear();
      }
      return;
    }

    const nextKeys = new Set<string>();
    for (const route of routes) {
      nextKeys.add(route.key);
      if (routeLines.has(route.key)) continue;
      const color = routeColors[(route.generation - 1) % routeColors.length] ?? '#14685c';
      const arc = curvedArc([route.from.lat, route.from.lng], [route.to.lat, route.to.lng]);
      const line = L.polyline(arc, {
        color,
        weight: 2.2,
        opacity: 0.72,
        dashArray: route.generation > 3 ? '5 4' : undefined,
      })
        .bindTooltip(tooltipText(route.label), { sticky: true })
        .addTo(routeLayer);
      routeLines.set(route.key, line);
    }

    for (const [key, line] of routeLines) {
      if (nextKeys.has(key)) continue;
      routeLayer.removeLayer(line);
      routeLines.delete(key);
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
              onclick={() => { filter = item.value; groupKey = null; selectedGroupHint = null; hasFitted = false; activeClusterKey = null; }}
            >
              {item.label}
            </button>
          {/each}
        </div>
        <select class="map-source" aria-label="Estilo del mapa" bind:value={mapSource}>
          <option value="vintage">Vintage</option>
          <option value="historical">Histórico</option>
          <option value="archive">Archivo</option>
        </select>
        {#if allMigrationRoutes.length > 0}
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
        {#if timelineBounds.available}
          <button
            type="button"
            class="route-toggle"
            class:active={timelineOpen}
            aria-pressed={timelineOpen}
            title="Reproducir evolución histórica en el mapa"
            onclick={toggleTimeline}
          >
            <Clock size={14} /> <span class="timeline-label">Línea temporal</span><span class="short-label">Años</span>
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
      {#if allClusters.length > 0}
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
      {#if mapStatus !== 'ready' || mapSource === 'historical'}
        <div class="map-fallback" role="status">
          {#if mapStatus === 'outside'}
            <span>Amplía en España</span>
          {:else if mapStatus !== 'ready'}
            <button type="button" aria-label="Reintentar la conexión con el mapa elegido" onclick={() => background?.retry()}>
              <RotateCcw size={13} />
              {mapStatus === 'offline' ? 'Sin conexión' : mapStatus === 'missing' ? 'Falta hoja' : 'Mapa básico'}
            </button>
          {:else}
            <span title="Año del mapa histórico">{mapYear > 0 ? mapYear : `${1 - mapYear} a. C.`}</span>
          {/if}
        </div>
      {/if}
      {#if geocoding}
        <div class="map-progress" role="status" aria-live="polite">
          <LoaderCircle size={14} class="spin" />
          <span>Ubicando lugares… {geocodingDone} / {geocodingTotal}</span>
        </div>
      {/if}
    </div>

    {#if timelineOpen && timelineBounds.available}
      {@const activeYear = Math.round(timelineYear)}
      <div class="map-timeline" role="region" aria-label="Línea temporal animada">
        <div class="timeline-bar-top">
          <div class="timeline-transport">
            <button
              type="button"
              class="timeline-play-btn"
              aria-label={timelinePlaying ? 'Pausar línea temporal' : 'Reproducir línea temporal'}
              title={timelinePlaying ? 'Pausar' : 'Reproducir'}
              onclick={() => { if (timelinePlaying) stopPlayback(); else startPlayback(); }}
            >
              {#if timelinePlaying}<Pause size={15} />{:else}<Play size={15} />{/if}
            </button>
            <button
              type="button"
              class="icon-button timeline-icon-btn"
              aria-label="Reiniciar al año inicial"
              title="Reiniciar al inicio"
              onclick={resetTimeline}
            >
              <RotateCcw size={14} />
            </button>
            <div class="timeline-readout">
              <strong>{activeYear}</strong>
              {#if timelineMode === 'window'}
                <small>{activeYear - TIMELINE_WINDOW_HALF_YEARS} – {activeYear + TIMELINE_WINDOW_HALF_YEARS}</small>
              {:else}
                <small>hasta {activeYear}</small>
              {/if}
            </div>
          </div>

          <div class="timeline-meta">
            <span class="timeline-stat">
              <b>{visiblePeopleCount}</b> {visiblePeopleCount === 1 ? 'persona' : 'personas'} ·
              <b>{clusters.length}</b> {clusters.length === 1 ? 'lugar' : 'lugares'}
            </span>
            <div class="timeline-mode-group" role="group" aria-label="Modo de línea temporal">
              <button
                type="button"
                class:active={timelineMode === 'cumulative'}
                aria-pressed={timelineMode === 'cumulative'}
                onclick={() => { timelineMode = 'cumulative'; }}
              >
                Acumulado
              </button>
              <button
                type="button"
                class:active={timelineMode === 'window'}
                aria-pressed={timelineMode === 'window'}
                onclick={() => { timelineMode = 'window'; }}
              >
                ±25 años
              </button>
            </div>
            <button
              type="button"
              class="timeline-speed-btn"
              title="Cambiar velocidad de reproducción"
              aria-label={`Velocidad ${timelineSpeed}x`}
              onclick={cycleSpeed}
            >
              {timelineSpeed}×
            </button>
          </div>
        </div>

        <div class="timeline-scrubber">
          <span class="timeline-edge">{timelineBounds.minYear}</span>
          <div class="timeline-track-wrap">
            <div class="timeline-sparkline" aria-hidden="true">
              {#each timelineBounds.histogram as bin (bin.start)}
                {@const lit = timelineMode === 'cumulative'
                  ? bin.start <= activeYear
                  : bin.end >= activeYear - TIMELINE_WINDOW_HALF_YEARS && bin.start <= activeYear + TIMELINE_WINDOW_HALF_YEARS}
                <span class="spark-bar" class:lit style:height={`${bin.heightPct}%`}></span>
              {/each}
            </div>
            <input
              type="range"
              class="timeline-range"
              aria-label="Año en la línea temporal"
              min={timelineBounds.minYear}
              max={timelineBounds.maxYear}
              step={1}
              value={activeYear}
              oninput={(event) => scrubTimeline(Number(event.currentTarget.value))}
            />
          </div>
          <span class="timeline-edge">{timelineBounds.maxYear}</span>
        </div>
      </div>
    {/if}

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
      {:else if !clusters.length && timelineOpen && timelineBounds.available}
        <div class="map-empty">
          <Clock size={24} />
          <strong>Sin eventos en {Math.round(timelineYear)}</strong>
          <p class="quiet">
            {#if timelineMode === 'window'}
              No hay ubicaciones registradas entre {Math.round(timelineYear) - TIMELINE_WINDOW_HALF_YEARS} y {Math.round(timelineYear) + TIMELINE_WINDOW_HALF_YEARS}. Avanza la línea temporal o cambia a «Acumulado».
            {:else}
              Avanza la línea temporal para ver aparecer los lugares de tus antepasados.
            {/if}
          </p>
        </div>
      {:else if !clusters.length}
        <div class="map-empty">
          <AlertCircle size={24} />
          <strong>No se pudieron ubicar los lugares</strong>
          <p class="quiet">{geocodeError || 'Comprueba tu conexión a internet o revisa los nombres de lugar en el GEDCOM.'}</p>
        </div>
      {:else}
        <div class="sidebar-summary">
          {#if selectedGroup}
            <span><strong>{listedLocations.length}</strong> lugares agrupados</span>
            <button type="button" class="show-all" onclick={() => { groupKey = null; selectedGroupHint = null; }}>Ver todos</button>
          {:else}
            <span><strong>{clusters.length}</strong> {clusters.length === 1 ? 'lugar' : 'lugares'}</span>
          {/if}
          {#if !selectedGroup}
            <span class="legend-pills">
              <span class="dot ancestor"></span> Antepasados
              {#if clusters.some(cluster => cluster.hasCentral)}
                <span class="dot central"></span> Central
              {/if}
              {#if pins.length < clusters.length}
                <span class="dot group"></span> Grupo
              {/if}
            </span>
          {/if}
        </div>

        <div class="cluster-list">
          {#each listedLocations as cluster (cluster.key)}
            {@const expanded = activeClusterKey === cluster.key || listedLocations.length <= 3}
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
        <details class="unresolved-box" open={Boolean(geocodeError)}>
          <summary>
            <AlertCircle size={14} />
            {unresolved.length} {unresolved.length === 1 ? 'lugar sin localizar' : 'lugares sin localizar'}
          </summary>
          {#if geocodeError}<p class="inline-error">{geocodeError}</p>{/if}
          <button type="button" class="retry-geocode" onclick={retryUnresolved} disabled={geocoding}>
            <RotateCcw size={13} /> Reintentar
          </button>
          {#if unresolved.length > 0}
            <ul>
              {#each unresolved as place (place)}
                <li>{place}</li>
              {/each}
            </ul>
          {/if}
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
    grid-template-areas: "map places" "timeline places";
    grid-template-rows: minmax(0, 1fr) auto;
  }

  .map-stage {
    grid-area: map;
    container-type: inline-size;
    position: relative;
    min-width: 0;
    min-height: 0;
    background: #e4ece8;
  }
  .map-canvas {
    position: absolute;
    inset: 0;
    z-index: 0;
    background: #c6d9db;
    font-family: var(--font-sans);
  }
  .map-canvas :global(.leaflet-bottom.leaflet-right) {
    max-width: 100%;
  }
  .map-canvas :global(.leaflet-control-attribution) {
    white-space: normal;
    text-align: right;
  }
  .map-canvas :global(.leaflet-control-zoom),
  .map-fit-btn {
    border: 1px solid #aa956e;
    border-radius: 5px;
    box-shadow: 0 2px 6px #37271526;
  }
  .map-canvas :global(.leaflet-control-zoom a),
  .map-fit-btn {
    background: #fffaf0;
    color: #413c2c;
  }
  .map-canvas :global(.leaflet-control-zoom a:hover),
  .map-fit-btn:hover {
    background: #f2e7d2;
  }
  .map-canvas :global(.leaflet-control-scale-line) {
    background: #fffaedd9;
    color: #483c28;
    border-color: #675538;
    font: 650 12px/1 var(--font-display);
  }
  .map-canvas :global(.leaflet-tooltip) {
    /* Leaflet's absolutely positioned tooltip pane has zero intrinsic width. */
    width: max-content;
    max-width: min(250px, 44cqw);
    white-space: normal;
    overflow-wrap: break-word;
    background: #fffbf2;
    border-color: #c2ad85;
    color: #413c2c;
    font-size: 12px;
    font-weight: 700;
  }
  .map-canvas :global(.place-tooltip) {
    max-width: min(250px, 100cqw - 16px);
    white-space: pre-line;
    text-align: center;
  }
  .map-canvas :global(.place-tooltip::before) {
    left: clamp(8px, 50% + var(--arrow-shift, 0px), 100% - 8px);
  }
  .map-canvas :global(.place-tooltip::first-line) {
    font-size: 13px;
    font-weight: 800;
  }
  .map-canvas :global(.map-city) {
    width: 0;
    height: 0;
    overflow: visible;
    pointer-events: none;
  }
  .map-canvas :global(.map-city > span) {
    position: absolute;
    left: 0;
    top: 0;
    transform: translate(-50%, -50%);
    text-align: center;
    color: #4a3e2e;
    white-space: nowrap;
    font: 600 14px/20px var(--font-display);
    text-shadow: 0 0 3px #fffbee, 0 0 3px #fffbee;
    pointer-events: none;
  }
  .map-source {
    min-height: 36px;
    padding: 0 6px;
    border-radius: 6px;
    border: 1px solid #aa956e;
    background: #fffaf0;
    color: #57422b;
    font-weight: 750;
    font-size: 12px;
  }
  .short-label { display: none; }
  .map-fallback {
    position: absolute;
    top: 12px;
    left: 54px;
  }
  .map-fallback span,
  .map-fallback button {
    display: flex;
    align-items: center;
    gap: 5px;
    height: 32px;
    padding: 0 8px;
    background: #fffaf0;
    border-radius: 5px;
    border: 1px solid #aa956e;
    color: #644d2a;
    font-size: 11px;
    font-weight: 750;
  }
  @container (max-width: 540px) {
    .map-canvas :global(.leaflet-control-scale) { display: none; }
  }
  @container (max-width: 345px) {
    .map-fit-btn { font-size: 0; gap: 0; }
  }
  .map-fit-btn {
    position: absolute;
    z-index: 400;
    right: 12px;
    top: 12px;
    min-height: 32px;
    padding: 0 10px;
  }
  .map-progress {
    position: absolute;
    z-index: 400;
    left: 12px;
    bottom: 48px;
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
    grid-area: places;
    display: flex;
    flex-direction: column;
    min-height: 0;
    border-left: 1px solid var(--line);
    background: #ffffff;
  }
  .sidebar-summary {
    display: flex;
    flex-wrap: wrap;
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
  .dot.group {
    border: 1px solid #fffaf0;
    outline: 2px solid #987037;
    margin-left: 3px;
    background: var(--accent);
  }
  .show-all {
    padding: 5px 8px;
    color: var(--accent-ink);
    font-weight: 800;
    text-decoration: underline;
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
  .retry-geocode {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    margin-top: 6px;
    padding: 5px 9px;
    border: 1px solid #c2ad85;
    border-radius: 5px;
    background: #fffaf0;
    color: #644d2a;
    font-size: 11.5px;
    font-weight: 750;
  }
  .retry-geocode:hover:not(:disabled) { background: #f2e7d2; }
  .retry-geocode:disabled { opacity: 0.6; cursor: default; }

  .map-canvas :global(.linaje-pin-wrapper) {
    display: grid;
    place-items: center;
    background: transparent;
    border: 0;
  }
  :global(.linaje-pin) {
    display: grid;
    place-items: center;
    border-radius: 50%;
    background: #14685c;
    color: #fff8ea;
    border: 2px solid #fffaed;
    box-shadow: 0 2px 8px rgba(34, 28, 18, 0.35);
    font-family: var(--font-sans);
    font-size: 12px;
    font-weight: 800;
    transition: transform 0.14s ease, box-shadow 0.14s ease;
  }
  :global(.linaje-pin.is-group) {
    outline: 2px solid #987037;
    outline-offset: 1px;
    border-width: 3px;
    font-size: 13px;
    box-shadow: 0 0 0 4px #fffaed, 0 3px 9px #39260d66;
  }
  :global(.linaje-pin.is-large-count) { font-size: 9px; }
  :global(.linaje-pin:hover) {
    transform: scale(1.12);
  }
  :global(.linaje-pin.is-central) {
    background: #a34342;
    border-color: #f4dfac;
  }
  :global(.linaje-pin.is-selected) {
    transform: scale(1.1);
    box-shadow: 0 0 0 4px #fffaed, 0 0 0 6px #47351e, 0 4px 12px #221c1273;
  }
  :global(.linaje-pin.is-entering) {
    animation: linaje-pin-enter 0.34s cubic-bezier(0.22, 1, 0.36, 1);
  }
  :global(.linaje-pin.is-pulse) {
    animation: linaje-pin-pulse 0.42s ease-out;
  }
  @keyframes linaje-pin-enter {
    0% { transform: scale(0.25); opacity: 0; }
    70% { transform: scale(1.18); opacity: 1; }
    100% { transform: scale(1); opacity: 1; }
  }
  @keyframes linaje-pin-pulse {
    0% { box-shadow: 0 0 0 0 rgba(20, 104, 92, 0.65), 0 2px 8px rgba(34, 28, 18, 0.35); transform: scale(1.18); }
    100% { box-shadow: 0 0 0 13px rgba(20, 104, 92, 0), 0 2px 8px rgba(34, 28, 18, 0.35); transform: scale(1); }
  }
  :global(.spin) {
    animation: linaje-spin 1s linear infinite;
  }
  @keyframes linaje-spin {
    to { transform: rotate(360deg); }
  }

  .map-timeline {
    grid-area: timeline;
    padding: 10px 13px 9px;
    border-top: 1px solid var(--line);
    background: var(--white);
    display: flex;
    flex-direction: column;
    gap: 8px;
  }
  .timeline-bar-top {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 8px 12px;
  }
  .timeline-transport {
    display: flex;
    align-items: center;
    gap: 7px;
  }
  .timeline-play-btn {
    width: 34px;
    height: 34px;
    border-radius: 999px;
    background: var(--accent);
    color: #ffffff;
    display: inline-grid;
    place-items: center;
    flex: none;
    box-shadow: 0 2px 8px rgba(20, 104, 92, 0.28);
  }
  .timeline-play-btn:hover { background: var(--accent-hover); }
  .timeline-icon-btn { width: 30px; height: 30px; }
  .timeline-readout {
    display: flex;
    align-items: baseline;
    gap: 7px;
  }
  .timeline-readout strong {
    font: 650 25px/1 var(--font-display);
    color: var(--color-ink);
    font-variant-numeric: tabular-nums;
  }
  .timeline-readout small {
    font-size: 11px;
    font-weight: 700;
    color: var(--muted);
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
  }
  .timeline-meta {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 7px;
  }
  .timeline-stat {
    font-size: 11.5px;
    color: var(--muted);
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
  }
  .timeline-stat b { color: var(--color-ink); }
  .timeline-mode-group {
    display: inline-flex;
    padding: 2px;
    gap: 2px;
    border-radius: 6px;
    border: 1px solid var(--line);
    background: var(--field);
  }
  .timeline-mode-group button {
    min-height: 24px;
    padding: 0 7px;
    border-radius: 4px;
    font-size: 11px;
    font-weight: 750;
    color: var(--muted);
  }
  .timeline-mode-group button.active {
    background: var(--accent);
    color: #ffffff;
  }
  .timeline-speed-btn {
    min-width: 34px;
    min-height: 28px;
    padding: 0 7px;
    border-radius: 6px;
    border: 1px solid var(--line);
    background: var(--white);
    font-size: 11.5px;
    font-weight: 800;
    color: var(--accent-ink);
    font-variant-numeric: tabular-nums;
  }
  .timeline-speed-btn:hover { background: var(--hover-warm); }

  .timeline-scrubber {
    display: grid;
    grid-template-columns: auto minmax(0, 1fr) auto;
    align-items: end;
    gap: 9px;
  }
  .timeline-edge {
    font-size: 11px;
    font-weight: 750;
    color: var(--muted);
    font-variant-numeric: tabular-nums;
    padding-bottom: 3px;
  }
  .timeline-track-wrap {
    display: flex;
    flex-direction: column;
    gap: 2px;
    min-width: 0;
  }
  .timeline-sparkline {
    display: flex;
    align-items: flex-end;
    gap: 2px;
    height: 20px;
    padding: 0 5px;
  }
  .spark-bar {
    flex: 1;
    min-height: 2px;
    border-radius: 2px 2px 0 0;
    background: #d2e1da;
    transition: background-color 0.12s ease;
  }
  .spark-bar.lit {
    background: var(--accent);
  }
  .timeline-range {
    width: 100%;
    height: 18px;
    margin: 0;
    accent-color: var(--accent);
    cursor: pointer;
  }

  @media (prefers-reduced-motion: reduce) {
    :global(.linaje-pin.is-entering),
    :global(.linaje-pin.is-pulse) {
      animation: none;
    }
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
    .map-title-row h2 { font-size: 19px; }
    .map-title-row {
      padding-right: 36px;
    }
    .map-filters {
      max-width: 100%;
      overflow-x: auto;
    }
    .map-filters button {
      padding: 0 4px;
    }
    .timeline-label { display: none; }
    .short-label { display: inline; }
    .map-source { min-height: 32px; padding: 0 4px; }
    .route-toggle {
      min-height: 32px;
      padding: 0 8px;
    }
    .map-timeline {
      padding: 8px 10px 7px;
      gap: 6px;
    }
    .timeline-readout strong { font-size: 21px; }
    .timeline-stat { display: none; }
    .timeline-sparkline { height: 14px; }
    .sidebar-summary {
      padding: 6px 10px;
      flex-wrap: wrap;
    }
    .ancestor-name { font-size: 14px; }
    .ancestor-meta, .ancestor-subplace { font-size: 12px; }
    .cluster-list { padding: 6px; }
    .map-body {
      grid-template-columns: minmax(0, 1fr);
      grid-template-areas: "map" "timeline" "places";
      grid-template-rows: minmax(0, 3fr) auto minmax(0, 2fr);
    }
    .map-sidebar {
      border-left: 0;
      border-top: 1px solid var(--line);
    }
  }

  @media (max-width: 360px) {
    .map-filters button { font-size: 11px; }
    .map-badge { display: none; }
  }

  @media (min-width: 560px) and (max-height: 500px) {
    .ancestor-map-dialog { height: calc(100dvh - 24px); }
    .map-body {
      grid-template-columns: minmax(0, 1fr) minmax(260px, 44%);
      grid-template-areas: "map places" "timeline places";
      grid-template-rows: minmax(0, 1fr) auto;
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
