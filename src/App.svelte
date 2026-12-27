<script lang="ts">
  import { onBackButtonPress } from '@tauri-apps/api/app';
  import { isTauri } from '@tauri-apps/api/core';
  import { compactViewport } from './lib/mobile';
  import { onMount, tick } from 'svelte';
  import ArrowDown from '@lucide/svelte/icons/arrow-down';
  import ArrowLeft from '@lucide/svelte/icons/arrow-left';
  import ArrowRight from '@lucide/svelte/icons/arrow-right';
  import ArrowUp from '@lucide/svelte/icons/arrow-up';
  import BarChart3 from '@lucide/svelte/icons/chart-column';
  import BookOpen from '@lucide/svelte/icons/book-open';
  import Camera from '@lucide/svelte/icons/camera';
  import ChevronDown from '@lucide/svelte/icons/chevron-down';
  import CircleHelp from '@lucide/svelte/icons/circle-question-mark';
  import Crosshair from '@lucide/svelte/icons/crosshair';
  import EllipsisVertical from '@lucide/svelte/icons/ellipsis-vertical';
  import Expand from '@lucide/svelte/icons/expand';
  import FileText from '@lucide/svelte/icons/file-text';
  import FolderOpen from '@lucide/svelte/icons/folder-open';
  import GitBranch from '@lucide/svelte/icons/git-branch';
  import GitFork from '@lucide/svelte/icons/git-fork';
  import ImagePlus from '@lucide/svelte/icons/image-plus';
  import Keyboard from '@lucide/svelte/icons/keyboard';
  import MapPin from '@lucide/svelte/icons/map-pin';
  import Maximize from '@lucide/svelte/icons/maximize';
  import Minus from '@lucide/svelte/icons/minus';
  import Plus from '@lucide/svelte/icons/plus';
  import RefreshCw from '@lucide/svelte/icons/refresh-cw';
  import ScanSearch from '@lucide/svelte/icons/scan-search';
  import Search from '@lucide/svelte/icons/search';
  import Shrink from '@lucide/svelte/icons/shrink';
  import SlidersHorizontal from '@lucide/svelte/icons/sliders-horizontal';
  import Trees from '@lucide/svelte/icons/trees';
  import Users from '@lucide/svelte/icons/users';
  import X from '@lucide/svelte/icons/x';
  import MobilePeekBar from './components/MobilePeekBar.svelte';
  import PersonPanel from './components/PersonPanel.svelte';
  import RepositoryDialog from './components/RepositoryDialog.svelte';
  import { connectedRelatives } from './lib/mobile-tree';
  import { tokenStorage, credentialAccount, forgetToken, readToken, rememberToken } from './lib/credentials';
  import { connectEngine } from './lib/engine';
  import { cardDate, displayName, life, marriageLocality } from './lib/format';
  import { zoomLabels, type ZoomLevel } from './lib/zoom';
  import { clean, defaults, readSettings, repositoryKey, saveSettings, synchronize } from './lib/github';
  import type { Repo, RepositoryContext, Snapshot } from './lib/github';
  import { localMedia, portraitSource } from './lib/photo-source';
  import { buildShareUrl, formatDeepLink, parseDeepLink, pushNavigation, stepNavigation, type DeepLinkState, type NavigationEntry } from './lib/deep-link';
  import type { createRenderer } from './lib/renderer';
  import type { AncestorLocations, Branches, Details, Direction, Kinship, Layout, Mode, PersonLabel, SearchMatchField, SearchResult, SearchScope, Stats, TreeDirectory, TreeInsights, TreeNode } from './lib/types';

  let engine: ReturnType<typeof connectEngine>;
  let renderer = $state.raw<Awaited<ReturnType<typeof createRenderer>>>();
  let host: HTMLDivElement;
  let fileInput: HTMLInputElement;
  let mediaInput: HTMLInputElement;
  let stats = $state<Stats>();
  let details = $state<Details>();
  let layout = $state.raw<Layout>();
  let path = $state<Kinship>();
  let focus = $state('');
  let selection = $state('');
  let selectionKey = $state<string>();
  const initialMode: Mode = 'relatives';
  const zoomStep = 1.4;
  const allGenerations = 0;
  let mode = $state<Mode>(initialMode);
  let showSiblings = $state(false);
  let hybrid = $state(false);
  let depth = $state(allGenerations);
  let branches = $state<Branches>({});
  let panel = $state(true);
  let panelExpanded = $state(false);
  const android = /Android/i.test(navigator.userAgent);
  let compact = $state(false);
  let searchArea: HTMLDivElement;
  let searchInput: HTMLInputElement;
  let mobilePopover = $state<'view' | 'menu' | null>(null);
  let fullscreen = $state(false);
  let enterFullscreenButton: HTMLButtonElement;
  let exitFullscreenButton = $state<HTMLButtonElement>();
  let zoom = $state(100);
  let currentLevel: ZoomLevel = $state('details');
  let source = $state('Árbol de ejemplo');
  let status = $state('');
  let error = $state('');
  let graphicsError = $state('');
  let busy = $state(false);
  let dragging = $state(false);
  let dragCount = 0;
  let repo = $state<Repo>({ ...defaults });
  let context = $state<RepositoryContext>();
  let localTree = $state(false);
  let mediaFiles = $state.raw<File[]>([]);
  const findLocalMedia = $derived(localMedia(mediaFiles));
  let githubDialog = $state(false);
  let githubError = $state('');
  let shortcutsOpen = $state(false);
  let shortcutsDialog = $state<HTMLDialogElement>();
  let shortcutsOpener: HTMLElement | null = null;
  let statusToastVisible = $state(false);
  let statusTimer: ReturnType<typeof setTimeout> | undefined;
  let recentPeople = $state<PersonLabel[]>([]);
  let MapDialog = $state.raw<typeof import('./components/AncestorMapDialog.svelte').default>();
  let mapLoading = $state(false);
  let mapError = $state('');
  let ancestorLocations = $state.raw<AncestorLocations>();
  let mapRequest = 0;
  let InsightsDialog = $state.raw<typeof import('./components/TreeInsightsDialog.svelte').default>();
  let insightsLoading = $state(false);
  let insightsError = $state('');
  let treeInsights = $state.raw<TreeInsights>();
  let insightsRequest = 0;
  let treeDirectory = $state.raw<TreeDirectory>();
  let directoryLoading = $state(false);
  let directoryError = $state('');
  let directoryRequest = 0;
  let tokenStoreLabel = $state<string>();
  let savedAccount = $state<string>();
  let diagnostics = $state(false);
  let query = $state('');
  let searchScope = $state<SearchScope>('all');
  let results = $state<SearchResult[]>([]);
  let searchTotal = $state(0);
  let searching = $state(false);
  let searchPending = $state(false);
  let resultIndex = $state(-1);
  const searchScopes: { value: SearchScope; label: string }[] = [
    { value: 'all', label: 'Todo' },
    { value: 'nickname', label: 'Mote' },
    { value: 'place', label: 'Lugar' },
    { value: 'occupation', label: 'Oficio' },
    { value: 'date', label: 'Año' },
    { value: 'source', label: 'Fuente' },
    { value: 'notes', label: 'Notas' },
  ];
  const matchFieldLabels: Record<SearchMatchField, string> = {
    nickname: 'Mote',
    alias: 'Alias',
    place: 'Lugar',
    occupation: 'Oficio',
    date: 'Fecha',
    source: 'Fuente',
    note: 'Nota',
  };
  const searchPlaceholder = $derived.by(() => {
    switch (searchScope) {
      case 'nickname': return 'Buscar por mote o apodo…';
      case 'place': return 'Buscar localidad, provincia o parroquia…';
      case 'occupation': return 'Buscar profesión u oficio…';
      case 'date': return 'Año o rango (ej. 1900-1920)…';
      case 'source': return 'Buscar por título de fuente…';
      case 'notes': return 'Buscar texto en notas…';
      default: return compact ? 'Nombre, mote, lugar, año…' : 'Buscar por nombre, mote, lugar, oficio, año o ID';
    }
  });
  let history = $state<NavigationEntry[]>([]);
  let historyIndex = $state(-1);
  const canBack = $derived(historyIndex > 0);
  const canForward = $derived(historyIndex >= 0 && historyIndex < history.length - 1);
  let pendingDeepLink: DeepLinkState | undefined;
  let applyingHash = false;
  let navigationRequest = 0;
  let searchTimer: ReturnType<typeof setTimeout>;
  let blurTimer: ReturnType<typeof setTimeout>;
  let session = $state.raw<{ key: string; token: string }>();
  let last: { key: string; snapshot: Snapshot } | undefined;
  let currentSource = '';
  let generation = 0;
  let selectionRequest = 0;
  let layoutRequest = 0;
  let searchRequest = 0;
  let mounted = false;
  let lastTreeClick = '';
  const selectedNode = $derived(layout?.nodes.find(node => node.key === selectionKey && node.id === selection)
    ?? layout?.nodes.find(node => node.id === selection));
  const selectedRelatives = $derived(selectedNode ? connectedRelatives(layout, selectedNode.key) : { parents: [], partners: [], children: [] });
  const showMobilePeek = $derived(compact && panel && !panelExpanded && Boolean(details || selectedNode));
  const showFullPanel = $derived(panel && (!compact || panelExpanded));
  const hasCustomView = $derived(mode !== initialMode || showSiblings || hybrid || depth !== allGenerations);
  const hasUncertain = $derived(Boolean(layout && (layout.nodes.some(node => node.uncertain) || layout.unions.some(union => union.uncertain || union.uncertainChildren?.length))));
  const modes = [{ value: 'ancestors', label: 'Ascendientes', icon: ArrowUp },
    { value: 'relatives', label: 'Familiares', icon: GitBranch },
    { value: 'descendants', label: 'Descendientes', icon: ArrowDown }] as const;
  const describe = (e: unknown) => e instanceof Error ? e.message : String(e);

  $effect(() => {
    const source = portraitSource(context, findLocalMedia);
    renderer?.photoSource(source);
  });

  $effect(() => {
    const value = status;
    if (!value) {
      statusToastVisible = false;
      return;
    }
    statusToastVisible = true;
    clearTimeout(statusTimer);
    statusTimer = setTimeout(() => { statusToastVisible = false; }, 3500);
  });

  $effect(() => {
    if (!stats || !selection || !focus || applyingHash) return;
    const nextHash = formatDeepLink({
      person: selection,
      focus,
      mode,
      depth,
      siblings: showSiblings,
      hybrid,
    });
    if (window.location.hash !== nextHash) {
      const target = nextHash || `${window.location.pathname}${window.location.search}`;
      try { window.history.replaceState(null, '', target); } catch { /* ignore restricted history */ }
    }
  });

  onMount(() => {
    mounted = true;
    pendingDeepLink = parseDeepLink(window.location.hash);
    const onHashChange = () => { void applyHashFromLocation(); };
    window.addEventListener('hashchange', onHashChange);
    const media = window.matchMedia(compactViewport);
    compact = media.matches;
    if (compact) {
      panel = false;
      panelExpanded = false;
    }
    const onMedia = (event: MediaQueryListEvent) => {
      compact = event.matches;
      if (!compact) {
        mobilePopover = null;
        panelExpanded = false;
      } else {
        panel = false;
        panelExpanded = false;
      }
    };
    media.addEventListener('change', onMedia);
    engine = connectEngine();
    import('./lib/renderer').then(({ createRenderer }) =>
      createRenderer(host, {
        select: selectFromTree,
        branch: toggleBranch,
        zoom: (value, nextLevel) => { zoom = value; currentLevel = nextLevel; },
        emptyTap: () => { if (compact && panel && !panelExpanded) closePanel(); },
      })
    ).then(result => {
      if (!mounted) { result.destroy(); return; }
      renderer = result;
      renderer.setHybrid(hybrid);
      renderer.photoSource(portraitSource(context, findLocalMedia));
      if (layout) {
        renderer.scene(layout);
        renderer.selection(selectedNode?.key ?? '', branches);
      }
    }).catch(e => { if (mounted) graphicsError = 'No se pudo iniciar el lienzo gráfico. Puedes consultar el árbol mediante la búsqueda y la ficha. ' + describe(e); });
    void start();
    return () => {
      mounted = false;
      window.removeEventListener('hashchange', onHashChange);
      media.removeEventListener('change', onMedia);
      clearTimeout(searchTimer);
      clearTimeout(blurTimer);
      clearTimeout(statusTimer);
      engine.destroy();
      renderer?.destroy();
    };
  });

  async function start() {
    busy = true;
    try {
      const saved = await readSettings().catch(() => undefined);
      if (saved) {
        repo = saved.repo;
        last = saved.cached;
      }
      const platform = await tokenStorage().catch(() => null);
      tokenStoreLabel = platform === 'macos' ? 'Llavero de macOS'
        : platform === 'android' ? 'Android Keystore'
        : platform === 'browser' ? 'Este navegador' : undefined;
      let token = '';
      if (repo.auth === 'token') {
        try { token = await restoreToken(repo); }
        catch (e) { error = describe(e); }
      }
      const key = repositoryKey(repo);
      if (last?.key === key && repo.offline) {
        try {
          await load(last.snapshot.bytes.slice(0), `${repo.owner}/${repo.name}`, { repo: { ...repo }, commit: last.snapshot.commit, token });
          status = 'Copia local cargada';
        } catch { last = undefined; }
      }
      if (repo.sync === 'startup') {
        if (repo.auth === 'anonymous' || token) {
          try { await sync(repo, token); }
          catch (e) {
            if (repo.auth === 'token') { githubError = describe(e); githubDialog = true; }
            else error = describe(e);
          }
        } else githubDialog = true;
      }
      if (!stats) await loadDemo();
    } catch (e) { error = describe(e); }
    finally { busy = false; }
  }

  async function loadDemo() {
    const response = await fetch(new URL('./demo.ged', document.baseURI));
    if (!response.ok) throw new Error('No se pudo cargar el árbol de ejemplo.');
    await load(await response.arrayBuffer(), 'Árbol de ejemplo');
  }

  type PreservedView = {
    focus: string;
    selection: string;
    mode: Mode;
    depth: number;
    showSiblings: boolean;
    hybrid: boolean;
  };

  async function load(bytes: ArrayBuffer, title: string, remote?: RepositoryContext, preserve?: PreservedView) {
    if (bytes.byteLength > 100 * 1024 * 1024) throw new Error('El límite de importación es de 100 MiB.');
    const candidate = stats ? connectEngine() : engine;
    let data: Stats;
    try {
      data = await candidate.request('load', { bytes }, [bytes]);
    } catch (error) {
      if (candidate !== engine) candidate.destroy();
      throw error;
    }
    const deepLink = !preserve ? pendingDeepLink : undefined;
    if (!preserve) pendingDeepLink = undefined;
    const targetView = preserve ?? (deepLink ? {
      focus: deepLink.focus ?? deepLink.person ?? '',
      selection: deepLink.person ?? deepLink.focus ?? '',
      mode: deepLink.mode ?? initialMode,
      depth: deepLink.depth ?? allGenerations,
      showSiblings: deepLink.siblings ?? false,
      hybrid: deepLink.hybrid ?? false,
    } : undefined);
    let keepFocus = false;
    let keepSelection = false;
    if (targetView) {
      const exists = async (id: string) => {
        if (!id) return false;
        try { await candidate.request('details', { id }); return true; }
        catch { return false; }
      };
      [keepFocus, keepSelection] = await Promise.all([exists(targetView.focus), exists(targetView.selection)]);
    }
    if (!mounted) { candidate.destroy(); return; }
    if (candidate !== engine) {
      engine.destroy();
      engine = candidate;
    }
    generation++;
    searchRequest++;
    currentSource = remote ? repositoryKey(remote.repo) : '';
    source = title;
    context = remote;
    localTree = false;
    mediaFiles = [];
    stats = data;
    const nextFocus = keepFocus && targetView ? targetView.focus
      : keepSelection && targetView ? targetView.selection : data.root;
    const nextSelection = keepSelection && targetView ? targetView.selection
      : keepFocus && targetView ? targetView.focus : data.root;
    const nextMode = targetView?.mode ?? initialMode;
    const nextHybrid = nextMode === 'descendants' ? false : (targetView?.hybrid ?? false);
    focus = nextFocus;
    selection = nextSelection;
    selectionKey = undefined;
    mode = nextMode;
    showSiblings = nextMode === 'relatives' ? (targetView?.showSiblings ?? false) : false;
    depth = targetView?.depth ?? allGenerations;
    hybrid = nextHybrid;
    renderer?.setHybrid(hybrid);
    branches = {};
    details = undefined;
    path = undefined;
    query = '';
    searchScope = 'all';
    results = [];
    searchTotal = 0;
    status = '';
    searching = false;
    searchPending = false;
    diagnostics = false;
    MapDialog = undefined;
    ancestorLocations = undefined;
    InsightsDialog = undefined;
    treeInsights = undefined;
    treeDirectory = undefined;
    directoryLoading = false;
    directoryError = '';
    directoryRequest++;
    navigationRequest++;
    history = [];
    historyIndex = -1;
    recentPeople = [];
    renderer?.highlightPath([]);
    await updateLayout('fit');
    await select(nextSelection, false, false, undefined, !compact || Boolean(deepLink && keepSelection));
  }

  async function importFile(file?: File) {
    if (!file || busy) return;
    busy = true;
    error = '';
    try {
      if (file.size > 100 * 1024 * 1024) throw new Error('El límite de importación es de 100 MiB.');
      await load(await file.arrayBuffer(), file.name);
      if (mounted) localTree = true;
    } catch (e) { error = describe(e); }
    finally { busy = false; }
  }

  async function updateLayout(camera: 'fit' | 'focus' | 'keep' = 'keep', anchorKey?: string) {
    const ticket = ++layoutRequest;
    const loaded = generation;
    const central = focus;
    try {
      const next = await engine.request('layout', { id: central, mode, depth, collapsed: $state.snapshot(branches), showSiblings });
      if (ticket !== layoutRequest || loaded !== generation) return;
      layout = next;
      renderer?.scene(next, camera, anchorKey);
      renderer?.selection(selectedNode?.key ?? '', branches);
    } catch (e) { if (ticket === layoutRequest && loaded === generation) error = describe(e); }
  }

  async function select(id: string, pan = false, refocusIfHidden = false, key?: string, openPanel = true, recordHistory = true, expandPanel = false) {
    lastTreeClick = '';
    const ticket = ++selectionRequest;
    const loaded = generation;
    selection = id;
    selectionKey = key;
    path = undefined;
    renderer?.highlightPath([]);
    const willRefocus = Boolean(refocusIfHidden && layout && !selectedNode);
    if (willRefocus) {
      focus = id;
      branches = {};
    }
    if (recordHistory) {
      navigationRequest++;
      const nextNav = pushNavigation(history, historyIndex, { selection: id, focus });
      history = nextNav.history;
      historyIndex = nextNav.index;
    }
    if (openPanel) {
      panel = true;
      if (compact) panelExpanded = expandPanel;
    } else if (compact) {
      panel = false;
      panelExpanded = false;
    }
    mobilePopover = null;
    renderer?.selection(selectedNode?.key ?? '', branches);
    if (willRefocus) {
      void updateLayout('focus');
    } else if (pan && selectedNode) renderer?.center(selectedNode.key);
    try {
      const next = await engine.request('details', { id });
      if (ticket === selectionRequest && loaded === generation) {
        details = next;
        rememberRecent(next);
      }
    } catch (e) { if (ticket === selectionRequest && loaded === generation) error = describe(e); }
  }

  function rememberRecent(person: PersonLabel) {
    if (!person?.id) return;
    recentPeople = [person, ...recentPeople.filter(item => item.id !== person.id)].slice(0, 6);
  }

  async function navigateHistory(delta: -1 | 1) {
    if (busy) return;
    const stepped = stepNavigation(history, historyIndex, delta);
    if (!stepped.entry) return;
    const ticket = ++navigationRequest;
    const loaded = generation;
    historyIndex = stepped.index;
    const { selection: nextSelection, focus: nextFocus } = stepped.entry;
    if (nextFocus && nextFocus !== focus) {
      focus = nextFocus;
      branches = {};
      await updateLayout('focus');
      if (ticket !== navigationRequest || loaded !== generation) return;
    }
    void select(nextSelection, true, true, undefined, true, false, panelExpanded);
  }

  function goBack() {
    if (busy || !canBack) return;
    void navigateHistory(-1);
  }

  function goForward() {
    if (busy || !canForward) return;
    void navigateHistory(1);
  }

  async function applyHashFromLocation() {
    if (!stats || busy) return;
    const parsed = parseDeepLink(window.location.hash);
    if (!parsed) return;
    const loaded = generation;
    const exists = async (id?: string) => {
      if (!id) return false;
      try { await engine.request('details', { id }); return true; }
      catch { return false; }
    };
    const [hasFocus, hasPerson] = await Promise.all([exists(parsed.focus), exists(parsed.person)]);
    if (loaded !== generation) return;
    const nextFocus = hasFocus && parsed.focus ? parsed.focus
      : hasPerson && parsed.person ? parsed.person : focus;
    const nextSelection = hasPerson && parsed.person ? parsed.person
      : hasFocus && parsed.focus ? parsed.focus : selection;
    const nextMode = parsed.mode ?? initialMode;
    const nextDepth = parsed.depth ?? allGenerations;
    const nextSiblings = nextMode === 'relatives' ? (parsed.siblings ?? false) : false;
    const nextHybrid = nextMode === 'descendants' ? false : (parsed.hybrid ?? false);
    const layoutChanged = nextFocus !== focus || nextMode !== mode || nextDepth !== depth || nextSiblings !== showSiblings;
    const hybridChanged = nextHybrid !== hybrid;
    if (!layoutChanged && !hybridChanged && nextSelection === selection) return;

    applyingHash = true;
    try {
      focus = nextFocus;
      mode = nextMode;
      depth = nextDepth;
      showSiblings = nextSiblings;
      if (hybridChanged) {
        hybrid = nextHybrid;
        renderer?.setHybrid(hybrid);
      }
      if (layoutChanged) {
        branches = {};
        await updateLayout('focus');
      }
    } finally {
      applyingHash = false;
    }
    if (loaded === generation) {
      await select(nextSelection, true, true, undefined, true, true, panelExpanded);
    }
  }

  async function copyDeepLink(): Promise<boolean> {
    if (!selection) return false;
    const url = buildShareUrl(window.location.href, {
      person: selection,
      focus,
      mode,
      depth,
      siblings: showSiblings,
      hybrid,
    });
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(url);
      } else {
        const helper = document.createElement('textarea');
        helper.value = url;
        helper.setAttribute('readonly', '');
        helper.style.position = 'fixed';
        helper.style.opacity = '0';
        document.body.appendChild(helper);
        helper.select();
        document.execCommand('copy');
        helper.remove();
      }
      status = 'Enlace directo copiado';
      return true;
    } catch {
      error = 'No se pudo copiar el enlace al portapapeles.';
      return false;
    }
  }

  function closePanel() {
    panel = false;
    panelExpanded = false;
    lastTreeClick = '';
  }

  function collapseFullPanel() {
    if (compact && panelExpanded) {
      panelExpanded = false;
    } else {
      closePanel();
    }
  }

  function selectFromTree(node: TreeNode) {
    if (busy) return;
    if (compact && fullscreen) fullscreen = false;
    if (lastTreeClick === node.key && selectionKey === node.key) {
      panel = true;
      refocus();
      return;
    }
    void select(node.id, false, false, node.key, true, true, false);
    lastTreeClick = node.key;
  }

  function jumpToRelative(node: TreeNode) {
    if (busy) return;
    void select(node.id, true, false, node.key, true, true, false);
    lastTreeClick = node.key;
  }

  function refocus() {
    if (busy || !selection) return;
    if (compact) {
      panel = false;
      panelExpanded = false;
    }
    if (focus === selection) {
      renderer?.center(selectedNode?.key ?? focus);
      return;
    }
    focus = selection;
    path = undefined;
    renderer?.highlightPath([]);
    branches = {};
    navigationRequest++;
    const nextNav = pushNavigation(history, historyIndex, { selection, focus });
    history = nextNav.history;
    historyIndex = nextNav.index;
    void updateLayout('focus');
  }

  function toggleBranch(key: string, direction: Direction) {
    if (busy) return;
    lastTreeClick = '';
    const previous = { ...branches[key] };
    const node = layout?.nodes.find(node => node.key === key);
    if (!node) return;
    if (previous[direction]) {
      delete previous[direction];
    } else {
      const families = direction === 'up' ? node.upFamilies : node.downFamilies;
      if (!families.length) {
        if (depth !== allGenerations && (direction === 'up' ? node.canUp : node.canDown)) {
          depth++;
          void updateLayout('keep', key);
        }
        return;
      }
      previous[direction] = families;
    }
    const { [key]: _, ...rest } = branches;
    branches = Object.keys(previous).length ? { ...rest, [key]: previous } : rest;
    void updateLayout('keep', key);
  }

  function setMode(value: Mode) {
    if (busy || mode === value) return;
    lastTreeClick = '';
    mode = value;
    if (value === 'descendants' && hybrid) {
      hybrid = false;
      renderer?.setHybrid(false);
    }
    branches = {};
    void updateLayout('fit');
  }

  function toggleHybrid() {
    if (busy) return;
    lastTreeClick = '';
    hybrid = !hybrid;
    renderer?.setHybrid(hybrid);
    if (hybrid && mode === 'descendants') {
      mode = 'relatives';
      branches = {};
      void updateLayout('fit');
    }
  }

  function onSearch(immediate = false) {
    clearTimeout(searchTimer);
    const ticket = ++searchRequest;
    const loaded = generation;
    const input = query.trim();
    const scope = searchScope;
    resultIndex = -1;
    if (!input) {
      results = [];
      searchTotal = 0;
      searchPending = false;
      return;
    }
    searching = true;
    searchPending = true;
    const run = async () => {
      try {
        const next = await engine.request('search', { query: input, scope, limit: 40 });
        if (loaded === generation && ticket === searchRequest) {
          results = next.results;
          searchTotal = next.total;
          searchPending = false;
        }
      } catch (e) {
        if (ticket === searchRequest) {
          searchPending = false;
          error = describe(e);
        }
      }
    };
    if (immediate) void run();
    else searchTimer = setTimeout(run, 80);
  }

  function setSearchScope(next: SearchScope) {
    clearTimeout(blurTimer);
    searchScope = next;
    searching = true;
    if (query.trim()) onSearch(true);
    else {
      results = [];
      searchTotal = 0;
      searchPending = false;
    }
    searchInput?.focus();
  }

  function formatMatchText(field: SearchMatchField, text: string) {
    if (field !== 'date') return text;
    const sep = text.indexOf(' · ');
    return sep > 0 ? `${text.slice(0, sep + 3)}${cardDate(text.slice(sep + 3))}` : cardDate(text);
  }

  function pick(person: { id: string } & PersonLabel) {
    if (compact) searchInput.blur();
    clearTimeout(blurTimer);
    searchRequest++;
    query = '';
    searching = false;
    searchPending = false;
    results = [];
    searchTotal = 0;
    rememberRecent(person);
    void select(person.id, true, true);
  }

  function searchKeys(event: KeyboardEvent) {
    if (event.key === 'Escape') { event.stopPropagation(); searching = false; return; }
    if (!searching || !results.length) return;
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      const delta = event.key === 'ArrowDown' ? 1 : -1;
      resultIndex = resultIndex < 0 && delta < 0 ? results.length - 1 : (resultIndex + delta + results.length) % results.length;
      document.getElementById(`person-option-${resultIndex}`)?.scrollIntoView({ block: 'nearest' });
    }
    if (event.key === 'Enter') { event.preventDefault(); pick(results[Math.max(0, resultIndex)]); }
  }

  async function calculate() {
    const id = selection;
    const central = focus;
    const loaded = generation;
    try {
      const result = await engine.request('kinship', { from: central, to: id });
      if (id === selection && central === focus && loaded === generation) {
        path = result;
        renderer?.highlightPath(result.map(step => step.id));
      }
    } catch (e) { error = describe(e); }
  }

  async function searchPeople(query: string) {
    const response = await engine.request('search', { query, limit: 8 });
    return response.results;
  }

  async function compareKinship(otherId: string, personId: string) {
    if (!personId) return undefined;
    const loaded = generation;
    const result = await engine.request('kinship', { from: otherId, to: personId });
    if (personId === selection && loaded === generation) {
      path = result;
      renderer?.highlightPath(result.map(step => step.id));
    }
    return result;
  }

  async function openShortcuts() {
    if (shortcutsOpen) return;
    shortcutsOpener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    mobilePopover = null;
    shortcutsOpen = true;
    await tick();
    if (!shortcutsOpen || !shortcutsDialog) return;
    if (!shortcutsDialog.open) shortcutsDialog.showModal();
  }

  function closeShortcuts() {
    const dialog = shortcutsDialog;
    shortcutsOpen = false;
    if (dialog?.open) dialog.close();
    const opener = shortcutsOpener;
    shortcutsOpener = null;
    if (opener?.isConnected) opener.focus({ preventScroll: true });
  }

  async function openInsights() {
    if (busy || !stats || !focus) return;
    mobilePopover = null;
    const ticket = ++insightsRequest;
    const loaded = generation;
    const central = focus;
    try {
      const module = await import('./components/TreeInsightsDialog.svelte');
      if (ticket !== insightsRequest || loaded !== generation || central !== focus) return;
      InsightsDialog = module.default;
    } catch (e) {
      if (ticket === insightsRequest && loaded === generation) error = 'No se pudo abrir el análisis. ' + describe(e);
      return;
    }
    insightsLoading = true;
    insightsError = '';
    treeInsights = undefined;
    try {
      const result = await engine.request('insights', { id: central });
      if (ticket === insightsRequest && loaded === generation) {
        treeInsights = result;
      }
    } catch (e) {
      if (ticket === insightsRequest && loaded === generation) {
        insightsError = describe(e);
      }
    } finally {
      if (ticket === insightsRequest && loaded === generation) {
        insightsLoading = false;
      }
    }
  }

  async function loadDirectory() {
    if (!stats || treeDirectory || directoryLoading) return;
    const ticket = ++directoryRequest;
    const loaded = generation;
    directoryLoading = true;
    directoryError = '';
    try {
      const result = await engine.request('directory', {});
      if (ticket === directoryRequest && loaded === generation) {
        treeDirectory = result;
      }
    } catch (e) {
      if (ticket === directoryRequest && loaded === generation) {
        directoryError = describe(e);
      }
    } finally {
      if (ticket === directoryRequest && loaded === generation) {
        directoryLoading = false;
      }
    }
  }

  async function exportTreePng() {
    if (!renderer || !layout) return;
    mobilePopover = null;
    try {
      const blob = await renderer.exportPng(source);
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      const slug = source.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'arbol';
      link.href = url;
      link.download = `linaje-${slug}.png`;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 5000);
      status = 'Imagen PNG exportada';
    } catch (e) {
      error = describe(e);
    }
  }

  async function openMap() {
    if (busy || !stats || !focus) return;
    mobilePopover = null;
    const ticket = ++mapRequest;
    const loaded = generation;
    const central = focus;
    try {
      const module = await import('./components/AncestorMapDialog.svelte');
      if (ticket !== mapRequest || loaded !== generation || central !== focus) return;
      MapDialog = module.default;
    } catch (e) {
      if (ticket === mapRequest && loaded === generation) error = 'No se pudo abrir el mapa. ' + describe(e);
      return;
    }
    mapLoading = true;
    mapError = '';
    ancestorLocations = undefined;
    try {
      const result = await engine.request('ancestorLocations', { id: central });
      if (ticket === mapRequest && loaded === generation) {
        ancestorLocations = result;
      }
    } catch (e) {
      if (ticket === mapRequest && loaded === generation) {
        mapError = describe(e);
      }
    } finally {
      if (ticket === mapRequest && loaded === generation) {
        mapLoading = false;
      }
    }
  }

  function knownToken(settings: Repo) {
    return session?.key === credentialAccount(settings) ? session.token : '';
  }

  async function restoreToken(settings: Repo) {
    const account = credentialAccount(settings);
    const current = knownToken(settings);
    if (current || !tokenStoreLabel) return current;
    const token = await readToken(account);
    if (token) {
      savedAccount = account;
      session = { key: account, token };
    }
    return token ?? '';
  }

  async function forgetSavedToken() {
    const account = savedAccount;
    if (!account || busy) return;
    busy = true;
    githubError = '';
    try {
      await forgetToken(account);
      savedAccount = undefined;
      if (session?.key === account) session = undefined;
      if (context && credentialAccount(context.repo) === account) context = { ...context, token: '' };
      status = 'Token guardado eliminado';
    } catch (e) { githubError = describe(e); }
    finally { busy = false; }
  }

  async function sync(settings: Repo, token: string) {
    const key = repositoryKey(settings);
    const previous = last?.key === key ? last.snapshot : undefined;
    const activeCommit = currentSource === key ? context?.commit : undefined;
    const skipCommit = settings.offline ? previous?.commit : activeCommit;
    const next = await synchronize(settings, token, skipCommit);
    const remote = { repo: { ...settings }, commit: next.commit, token };
    const bytes = next.bytes ?? (previous?.commit === next.commit ? previous.bytes : undefined);
    const snapshot = settings.offline && bytes ? { ...next, bytes } : undefined;
    if (activeCommit !== next.commit) {
      if (!bytes) throw new Error('No se encontró la copia del GEDCOM.');
      const preserve = currentSource === key ? {
        focus, selection, mode, depth, showSiblings, hybrid,
      } : undefined;
      await load(snapshot ? bytes.slice(0) : bytes, `${settings.owner}/${settings.name}`, remote, preserve);
    } else context = remote;
    repo = { ...settings };
    last = snapshot ? { key, snapshot } : undefined;
    session = token ? { key: credentialAccount(settings), token } : undefined;
    status = skipCommit === next.commit ? 'La copia ya está actualizada' : 'Sincronización completada';
    await saveSettings(settings, snapshot).catch(() => { status += ' · Los ajustes no se pudieron guardar'; });
  }

  async function connect(draft: Repo, value: string, remember: boolean) {
    if (busy) return;
    busy = true;
    githubError = '';
    try {
      const settings = clean(draft);
      const entered = value.trim();
      const account = credentialAccount(settings);
      const token = settings.auth === 'token' ? entered || await restoreToken(settings) : '';
      await sync(settings, token);
      if (tokenStoreLabel && token && (remember || (entered && savedAccount === account))) {
        await rememberToken(account, token);
        savedAccount = account;
      }
      error = '';
      githubDialog = false;
    } catch (e) { githubError = describe(e); }
    finally { busy = false; }
  }

  async function save(draft: Repo) {
    busy = true;
    githubError = '';
    try {
      const settings = clean(draft);
      await saveSettings(settings, last?.key === repositoryKey(settings) ? last.snapshot : undefined);
      repo = settings;
      if (!settings.offline || last?.key !== repositoryKey(settings)) last = undefined;
      if (settings.auth === 'anonymous') {
        session = undefined;
        if (context) context = { ...context, token: '' };
      }
      githubDialog = false;
      status = 'Ajustes guardados';
    } catch (e) { githubError = describe(e); }
    finally { busy = false; }
  }

  async function refresh() {
    if (busy) return;
    busy = true;
    error = '';
    try {
      const token = repo.auth === 'token' ? await restoreToken(repo) : '';
      if (!token && repo.auth === 'token') { githubError = ''; githubDialog = true; return; }
      await sync(repo, token);
    }
    catch (e) { error = describe(e); }
    finally { busy = false; }
  }

  function dragEnter(event: DragEvent) {
    if (!event.dataTransfer?.types.includes('Files')) return;
    event.preventDefault();
    dragCount++;
    dragging = true;
  }
  function drop(event: DragEvent) {
    if (!event.dataTransfer?.types.includes('Files')) return;
    event.preventDefault();
    dragCount = 0;
    dragging = false;
    void importFile(event.dataTransfer.files[0]);
  }

  async function toggleFullscreen() {
    fullscreen = !fullscreen;
    if (fullscreen && compact) {
      panel = false;
      panelExpanded = false;
    }
    await tick();
    (fullscreen ? exitFullscreenButton : enterFullscreenButton)?.focus({ preventScroll: true });
  }

  // Leave native Back untouched on the main screen. While a surface is open,
  // dismiss the topmost one, just as Escape would on the desktop.
  const interceptBack = $derived(Boolean(githubDialog || MapDialog || InsightsDialog || shortcutsOpen || mobilePopover || searching ||
    (compact && panel) || fullscreen));
  $effect(() => {
    if (!android || !isTauri() || !interceptBack) return;
    const listener = onBackButtonPress(() => {
      const dialog = document.querySelector<HTMLDialogElement>('dialog[open]');
      if (dialog) {
        if (dialog.dispatchEvent(new Event('cancel', { cancelable: true }))) dialog.close();
      } else if (searching) {
        searching = false;
        searchInput.blur();
      } else if (mobilePopover) mobilePopover = null;
      else if (compact && panel) collapseFullPanel();
      else if (fullscreen) void toggleFullscreen();
    }).catch(() => undefined);
    return () => { void listener.then(handle => handle?.unregister()).catch(() => undefined); };
  });

  function fullscreenKeys(event: KeyboardEvent) {
    const dialogOpen = Boolean(githubDialog || MapDialog || InsightsDialog || document.querySelector('dialog[open]'));
    if (event.key === 'Escape') {
      if (dialogOpen) return;
      if (mobilePopover) {
        event.preventDefault();
        mobilePopover = null;
      } else if (compact && panel) {
        event.preventDefault();
        collapseFullPanel();
      } else if (fullscreen) {
        event.preventDefault();
        void toggleFullscreen();
      }
      return;
    }
    if (dialogOpen) return;

    if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
      event.preventDefault();
      searchInput?.focus();
      searchInput?.select();
      return;
    }
    if (event.altKey && event.key === 'ArrowLeft') {
      event.preventDefault();
      goBack();
      return;
    }
    if (event.altKey && event.key === 'ArrowRight') {
      event.preventDefault();
      goForward();
      return;
    }

    const target = event.target as HTMLElement | null;
    if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT' || target.isContentEditable)) {
      return;
    }
    if (event.metaKey || event.ctrlKey || event.altKey) return;

    if (event.key === '?') {
      event.preventDefault();
      void openShortcuts();
    } else if (event.key === '/') {
      event.preventDefault();
      searchInput?.focus();
    } else if (event.key === '+' || event.key === '=') {
      event.preventDefault();
      renderer?.zoom(zoomStep);
    } else if (event.key === '-') {
      event.preventDefault();
      renderer?.zoom(1 / zoomStep);
    } else if (event.key === '0') {
      event.preventDefault();
      renderer?.fit();
    } else if (event.key.toLowerCase() === 'c' && focus) {
      renderer?.center(focus);
    } else if (event.key.toLowerCase() === 'h' && stats) {
      toggleHybrid();
    } else if (event.key.toLowerCase() === 'm' && stats && focus && !busy) {
      void openMap();
    } else if (event.key.toLowerCase() === 'i' && stats && focus && !busy) {
      void openInsights();
    }
  }
</script>

<svelte:window ondragenter={dragEnter} ondragleave={() => { dragCount = Math.max(0, dragCount - 1); if (!dragCount) dragging = false; }}
  ondragover={(event) => { if (event.dataTransfer?.types.includes('Files')) event.preventDefault(); }} ondrop={drop} onkeydown={fullscreenKeys} />

<div class="shell" class:tree-fullscreen={fullscreen}>
  <header class="topbar">
    <div class="wordmark"><img class="brand-icon" src="./linaje.svg" alt="" /><span class="brand-name">Linaje</span></div>
    <div class="search-area" bind:this={searchArea}
      onfocusout={(event) => {
        if (searchArea.contains(event.relatedTarget as Node | null)) return;
        blurTimer = setTimeout(() => { searching = false; }, 170);
      }}>
      <div class="search-field">
        <Search size={18} />
        {#if searchScope !== 'all'}
          <button type="button" class="scope-active-pill" title="Quitar filtro de búsqueda"
            onmousedown={(event) => event.preventDefault()}
            onclick={() => setSearchScope('all')}>
            {searchScopes.find(item => item.value === searchScope)?.label}
            <X size={11} />
          </button>
        {/if}
        <input bind:this={searchInput} enterkeyhint="search" autocapitalize="words" autocomplete="off" aria-label="Buscar personas" placeholder={searchPlaceholder} bind:value={query}
          disabled={!stats || busy} oninput={() => onSearch()} onkeydown={searchKeys} role="combobox"
          aria-autocomplete="list" aria-expanded={searching} aria-controls={searching ? 'person-results' : undefined}
          aria-activedescendant={searching && resultIndex >= 0 ? `person-option-${resultIndex}` : undefined}
          onfocus={() => { clearTimeout(blurTimer); mobilePopover = null; searching = true; if (query.trim()) onSearch(true); }} />
        {#if query || searchScope !== 'all'}<button type="button" class="icon-button" aria-label="Borrar búsqueda"
          onmousedown={(event) => event.preventDefault()}
          onclick={() => { if (query) { query = ''; onSearch(); } else setSearchScope('all'); }}><X size={15} /></button>{/if}
      </div>
      {#if searching}
        <div class="search-results">
          <div class="search-scopes" role="group" aria-label="Filtrar campo de búsqueda">
            {#each searchScopes as item (item.value)}
              <button type="button" class="scope-chip" class:active={searchScope === item.value}
                aria-pressed={searchScope === item.value}
                onmousedown={(event) => event.preventDefault()}
                onclick={() => setSearchScope(item.value)}>
                {item.label}
              </button>
            {/each}
          </div>
          {#if !query.trim()}
            {#if searchScope === 'all' && recentPeople.length}
              <div class="search-recent" aria-label="Personas recientes">
                <span class="search-recent-label">Recientes</span>
                <div class="search-recent-list">
                  {#each recentPeople as person (person.id)}
                    <button type="button" class="recent-chip" title={person.id}
                      onmousedown={(event) => event.preventDefault()}
                      onclick={() => pick(person)}>
                      <strong>{displayName(person)}</strong>
                      <small>{person.id}</small>
                    </button>
                  {/each}
                </div>
              </div>
            {:else}
              <p class="search-hint">
                {#if searchScope === 'date'}
                  Escribe un año (<code>1958</code>), mes (<code>mayo</code>) o rango (<code>1900-1920</code>).
                {:else if searchScope === 'notes'}
                  Busca palabras dentro de las notas personales y familiares.
                {:else if searchScope === 'place'}
                  Busca por pueblo, ciudad, provincia o parroquia.
                {:else if searchScope === 'nickname'}
                  Busca por apodo o mote registrado (<code>NICK</code>).
                {:else if searchScope === 'occupation'}
                  Busca por profesión, oficio o evento.
                {:else if searchScope === 'source'}
                  Busca personas vinculadas a una fuente documental.
                {:else}
                  Combina campos libremente: <code>Valencia 1958</code>, <code>1900-1920</code>, <code>mote:</code>, <code>lugar:</code>, <code>nota:</code>…
                {/if}
              </p>
            {/if}
          {:else if !searchPending && results.length > 0}
            <div class="search-count">
              {#if searchTotal > results.length}
                Mostrando {results.length} de {searchTotal.toLocaleString('es')} coincidencias
              {:else}
                {searchTotal} {searchTotal === 1 ? 'coincidencia' : 'coincidencias'}
              {/if}
            </div>
          {/if}
          <div id="person-results" role="listbox" aria-label="Resultados de personas">
            {#each results as person, i (person.id)}
              {@const subtitle = [life(person.birth ?? '', person.death ?? ''), marriageLocality(person.birthPlace ?? ''), person.matchField !== 'occupation' ? person.occupation : ''].filter(Boolean).join(' · ')}
              <button class="search-option" class:highlight={i === resultIndex} role="option" aria-selected={i === resultIndex} id={`person-option-${i}`} type="button"
                onmousedown={(event) => event.preventDefault()}
                onclick={() => pick(person)}>
                <span class="search-item-main">
                  <strong>{displayName(person)}</strong>
                  {#if subtitle}<span class="search-item-meta">{subtitle}</span>{/if}
                  {#if person.matchField && person.matchText}
                    <span class="search-match">
                      <span class={`search-match-tag is-${person.matchField}`}>{matchFieldLabels[person.matchField]}</span>
                      <span class="search-match-text">{formatMatchText(person.matchField, person.matchText)}</span>
                    </span>
                  {/if}
                </span>
                <small title={person.id}>{person.id}</small>
              </button>
            {/each}
          </div>
          {#if query.trim() && results.length === 0}
            <div class="search-empty">
              <p>{searchPending ? 'Buscando…' : 'Sin coincidencias'}</p>
              {#if !searchPending && searchScope === 'all'}
                <button type="button" class="search-fallback-btn"
                  onmousedown={(event) => event.preventDefault()}
                  onclick={() => setSearchScope('notes')}>
                  Buscar «{query.trim()}» en notas
                </button>
              {/if}
            </div>
          {/if}
        </div>
      {/if}
    </div>
    <input bind:this={fileInput} type="file" accept={android ? '*/*' : '.ged,.gedcom'} class="sr-only" tabindex="-1" onchange={(event) => {
      const input = event.currentTarget;
      void importFile(input.files?.[0]);
      input.value = '';
    }} />
    <input bind:this={mediaInput} type="file" webkitdirectory multiple class="sr-only" tabindex="-1"
      onchange={(event) => {
        const input = event.currentTarget;
        if (input.files?.length) mediaFiles = Array.from(input.files);
        input.value = '';
      }} />
    <div class="header-actions">
      <button class="secondary-button" type="button" disabled={busy} onclick={() => { githubError = ''; githubDialog = true; }}><GitFork size={17} /> <span>GitHub</span></button>
      <button class="primary-button" type="button" disabled={busy} onclick={() => fileInput.click()}><FolderOpen size={17} /> <span>Abrir GEDCOM</span></button>
    </div>
    <div class="mobile-actions">
      <button type="button" class="icon-button mobile-action-btn" class:active={mobilePopover === 'view'} class:has-dot={hasCustomView}
        aria-label="Opciones de vista" aria-expanded={mobilePopover === 'view'} title="Opciones de vista"
        onclick={() => { mobilePopover = mobilePopover === 'view' ? null : 'view'; }}><SlidersHorizontal size={18} /></button>
      <button type="button" class="icon-button mobile-action-btn" class:active={mobilePopover === 'menu'} class:has-dot={Boolean(stats?.warningCount)}
        aria-label="Menú del árbol" aria-expanded={mobilePopover === 'menu'} title="Menú del árbol"
        onclick={() => { mobilePopover = mobilePopover === 'menu' ? null : 'menu'; }}><EllipsisVertical size={18} /></button>
    </div>
  </header>

  {#if compact && mobilePopover}
    <div class="popover-backdrop" role="presentation" onclick={() => { mobilePopover = null; }}></div>
    <div class="mobile-popover" role="dialog" aria-label={mobilePopover === 'view' ? 'Opciones de vista' : 'Menú del árbol'}>
      {#if mobilePopover === 'view'}
        <div class="popover-section">
          <span class="popover-label">Vista del árbol</span>
          <div class="modes popover-modes" role="group" aria-label="Tipo de árbol">
            {#each modes as item (item.value)}
              <button type="button" class:active={mode === item.value} aria-pressed={mode === item.value} disabled={!stats || busy} onclick={() => { setMode(item.value); mobilePopover = null; }}>
                <item.icon size={15} /> <span>{item.label}</span>
              </button>
            {/each}
          </div>
        </div>
        <div class="popover-row">
          <button class="depth hybrid-toggle" type="button" aria-label="Vista híbrida" aria-pressed={hybrid} disabled={!stats || busy}
            onclick={() => { toggleHybrid(); mobilePopover = null; }}>
            <svg viewBox="0 0 16 16" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" aria-hidden="true">
              <path d="M2 10.5 A6 6 0 0 1 14 10.5 Z" />
              <path d="M5 10.5 A3 3 0 0 1 11 10.5" />
              <path d="M8 10.5 V13.5 M5 13.5 H11" />
            </svg>
            Vista híbrida
          </button>
          {#if mode === 'relatives'}
            <button class="depth siblings-toggle" type="button" aria-label="Mostrar hermanos" aria-pressed={showSiblings} disabled={!stats || busy}
              onclick={() => { showSiblings = !showSiblings; void updateLayout(); }}><Users size={15} /> <span>Hermanos</span></button>
          {/if}
        </div>
        <div class="popover-row">
          <button class="depth map-toggle" type="button" aria-label="Mapa de antepasados" disabled={!stats || !focus || busy}
            onclick={() => void openMap()}><MapPin size={15} /> Mapa</button>
          <button class="depth map-toggle" type="button" aria-label="Análisis del árbol" disabled={!stats || !focus || busy}
            onclick={() => void openInsights()}><BarChart3 size={15} /> Análisis</button>
        </div>
        <div class="popover-row">
          <label class="depth"><span>Niveles</span><select aria-label="Niveles de expansión" bind:value={depth} disabled={!stats || busy} onchange={() => updateLayout()}>
            <option value={allGenerations}>Todos</option>
            {#each [...new Set([1, 2, 3, 4, 6, 10, 20, 64, depth])].filter(level => level > 0).sort((a, b) => a - b) as levels}
              <option value={levels}>{levels}</option>
            {/each}
          </select><ChevronDown size={13} /></label>
        </div>
        <div class="popover-footer">
          <span class="popover-meta">{layout?.nodes.length ?? 0} en vista</span>
          <button class="secondary-button popover-compact-btn" type="button" disabled={!layout || Boolean(graphicsError)}
            onclick={() => { mobilePopover = null; void toggleFullscreen(); }}><Expand size={15} /> Pantalla completa</button>
        </div>
      {:else}
        <div class="popover-section">
          <div class="popover-source-row">
            <div class="popover-source-text">
              <strong>{source}</strong>
              {#if stats}<small>{stats.people.toLocaleString('es')} {stats.people === 1 ? 'persona' : 'personas'} · {stats.families.toLocaleString('es')} {stats.families === 1 ? 'familia' : 'familias'}</small>{/if}
            </div>
            {#if context}
              <button type="button" class="icon-button" aria-label="Sincronizar de nuevo" title="Sincronizar de nuevo" disabled={busy}
                onclick={() => { mobilePopover = null; void refresh(); }}><RefreshCw size={16} /></button>
            {:else if localTree}
              <button type="button" class="icon-button" aria-label="Añadir carpeta de fotos y documentos" title="Añadir carpeta de fotos y documentos" disabled={busy}
                onclick={() => { mobilePopover = null; mediaInput.click(); }}><ImagePlus size={16} /></button>
            {/if}
          </div>
        </div>
        <div class="popover-actions">
          <button class="secondary-button" type="button" disabled={busy}
            onclick={() => { mobilePopover = null; githubError = ''; githubDialog = true; }}><GitFork size={16} /> GitHub</button>
          <button class="primary-button" type="button" disabled={busy}
            onclick={() => { mobilePopover = null; fileInput.click(); }}><FolderOpen size={16} /> Abrir GEDCOM</button>
        </div>
        {#if renderer && layout}
          <button class="secondary-button popover-export-btn" type="button" disabled={busy}
            onclick={() => void exportTreePng()}><Camera size={15} /> Exportar vista como PNG</button>
        {/if}
        <button class="secondary-button popover-export-btn" type="button"
          onclick={() => { mobilePopover = null; void openShortcuts(); }}><Keyboard size={15} /> Atajos de teclado</button>
        {#if status}
          <p class="popover-status">{status}</p>
        {/if}
        {#if stats?.warningCount}
          <details class="popover-warnings">
            <summary><CircleHelp size={15} /> {stats.warningCount} {stats.warningCount === 1 ? 'advertencia' : 'advertencias'}</summary>
            <ul>{#each stats.warnings as warning}<li>{warning}</li>{/each}</ul>
            {#if stats.warningCount > stats.warnings.length}<p>Se muestran las primeras {stats.warnings.length}.</p>{/if}
          </details>
        {/if}
      {/if}
    </div>
  {/if}

  <main>
    <div class="title-row">
      <div><h1>Árbol familiar</h1><div class="source-line"><BookOpen size={14} aria-hidden="true" /><span>{source}</span>{#if context}<button type="button" class="icon-button sync-button" aria-label="Sincronizar de nuevo" title="Sincronizar de nuevo" disabled={busy} onclick={refresh}><RefreshCw size={14} /></button>
        {:else if localTree}<button type="button" class="icon-button sync-button" aria-label="Añadir carpeta de fotos y documentos" title="Añadir carpeta de fotos y documentos" disabled={busy} onclick={() => mediaInput.click()}><ImagePlus size={15} /></button>{/if}</div></div>
      {#if stats}
        <div class="stats"><Users size={18} /><span><strong>{stats.people.toLocaleString('es')}</strong> {stats.people === 1 ? 'persona' : 'personas'}</span><span class="stat-divider"></span><span><strong>{stats.families.toLocaleString('es')}</strong> {stats.families === 1 ? 'familia' : 'familias'}</span></div>
      {/if}
      <button class="icon-button secondary-button fullscreen-enter" type="button" aria-label="Ver árbol a pantalla completa"
        title="Ver árbol a pantalla completa" disabled={!layout || Boolean(graphicsError)} bind:this={enterFullscreenButton} onclick={toggleFullscreen}><Expand size={20} /></button>
    </div>

    <div class:has-panel={showFullPanel} class="workspace">
      <div class="tree-pane" class:has-peek={showMobilePeek}>
        <div class="canvas" bind:this={host}></div>
        {#if compact && stats && !fullscreen}
          <div class="mobile-hud">
            <button
              type="button"
              class="mobile-context-pill"
              aria-label="Opciones de vista del árbol"
              onclick={() => { mobilePopover = mobilePopover === 'view' ? null : 'view'; }}
            >
              <span class="mobile-context-mode">{modes.find(item => item.value === mode)?.label}</span>
              {#if hybrid}<span class="mobile-context-tag">Híbrida</span>{/if}
              {#if depth !== allGenerations}<span class="mobile-context-meta">{depth} gen.</span>{/if}
              {#if layout}<span class="mobile-context-meta">{layout.nodes.length}</span>{/if}
              <ChevronDown size={13} />
            </button>
            <div class="mobile-hud-right">
              {#if canBack || canForward}
                <div class="mobile-history" role="group" aria-label="Historial de personas">
                  <button type="button" class="icon-button" aria-label="Persona anterior" disabled={!canBack} onclick={goBack}><ArrowLeft size={16} /></button>
                  <button type="button" class="icon-button" aria-label="Persona siguiente" disabled={!canForward} onclick={goForward}><ArrowRight size={16} /></button>
                </div>
              {/if}
              {#if mode !== 'descendants'}
                <button
                  type="button"
                  class="mobile-quick-hybrid"
                  class:active={hybrid}
                  aria-pressed={hybrid}
                  aria-label="Alternar vista híbrida"
                  title="Vista híbrida"
                  disabled={!stats || busy}
                  onclick={toggleHybrid}
                >
                  <svg viewBox="0 0 16 16" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" aria-hidden="true">
                    <path d="M2 10.5 A6 6 0 0 1 14 10.5 Z" />
                    <path d="M5 10.5 A3 3 0 0 1 11 10.5" />
                    <path d="M8 10.5 V13.5 M5 13.5 H11" />
                  </svg>
                </button>
              {/if}
            </div>
          </div>
        {/if}
        {#if compact && stats && !fullscreen && !showMobilePeek}
          <div class="mobile-quick-actions" role="group" aria-label="Acciones rápidas del árbol">
            <button type="button" class="mobile-quick-btn" disabled={!details && !selection}
              aria-label="Abrir ficha de la persona seleccionada" title="Abrir ficha"
              onclick={() => { panel = true; panelExpanded = false; }}>
              <FileText size={15} /><span>Ficha</span>
            </button>
            <button type="button" class="mobile-quick-btn" disabled={!renderer || !layout}
              aria-label="Recentrar y ajustar el árbol" title="Recentrar árbol"
              onclick={() => renderer?.fit()}>
              <Maximize size={15} /><span>Recentrar</span>
            </button>
          </div>
        {/if}
        {#if fullscreen}
          <button class="icon-button secondary-button fullscreen-exit" type="button" aria-label="Salir de pantalla completa"
            title="Salir de pantalla completa" bind:this={exitFullscreenButton} onclick={toggleFullscreen}><Shrink size={20} /></button>
        {/if}
        <div class="tree-top">
          <div class="modes" role="group" aria-label="Tipo de árbol">
            {#each modes as item (item.value)}
              <button type="button" class:active={mode === item.value} aria-pressed={mode === item.value} disabled={!stats || busy} onclick={() => setMode(item.value)}>
                <item.icon size={15} /> <span>{item.label}</span>
              </button>
            {/each}
          </div>
          <div class="tree-options">
            <button class="depth map-toggle" type="button" aria-label="Mapa de antepasados" disabled={!stats || !focus || busy}
              title="Ver mapa de ubicaciones de los antepasados (M)"
              onclick={() => void openMap()}>
              <MapPin size={15} />
              <span>Mapa</span>
            </button>
            <button class="depth map-toggle" type="button" aria-label="Análisis del árbol" disabled={!stats || !focus || busy}
              title="Estadísticas, cobertura ancestral, cronología y auditoría del GEDCOM (I)"
              onclick={() => void openInsights()}>
              <BarChart3 size={15} />
              <span>Análisis</span>
            </button>
            <button class="depth hybrid-toggle" type="button" aria-label="Vista híbrida" aria-pressed={hybrid} disabled={!stats || busy}
              title="Mostrar ascendientes en semicírculo"
              onclick={toggleHybrid}>
              <svg viewBox="0 0 16 16" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" aria-hidden="true">
                <path d="M2 10.5 A6 6 0 0 1 14 10.5 Z" />
                <path d="M5 10.5 A3 3 0 0 1 11 10.5" />
                <path d="M8 10.5 V13.5 M5 13.5 H11" />
              </svg>
              <span>Vista híbrida</span>
            </button>
            {#if mode === 'relatives'}
              <button class="depth siblings-toggle" type="button" aria-label="Mostrar hermanos" aria-pressed={showSiblings} disabled={!stats || busy}
                onclick={() => { showSiblings = !showSiblings; void updateLayout(); }}><Users size={15} /> <span>Hermanos</span></button>
            {/if}
            <label class="depth"><span class="depth-prefix">Niveles</span><select aria-label="Niveles de expansión" bind:value={depth} disabled={!stats || busy} onchange={() => updateLayout()}>
              <option value={allGenerations}>Todos</option>
              {#each [...new Set([1, 2, 3, 4, 6, 10, 20, 64, depth])].filter(level => level > 0).sort((a, b) => a - b) as levels}
                <option value={levels}>{levels}</option>
              {/each}
            </select><ChevronDown size={13} /></label>
          </div>
        </div>

        {#if !stats || graphicsError}
          <div class="tree-message">
            <span class="brand-icon"><Trees size={25} /></span>
            <h2>{busy ? 'Cargando árbol…' : graphicsError ? 'Lienzo no disponible' : 'Abre tu árbol'}</h2>
            <p>{graphicsError || 'Elige un archivo GEDCOM o arrástralo a esta ventana.'}</p>
            {#if !busy && !stats}<button class="primary-button" type="button" onclick={() => fileInput.click()}><FolderOpen size={17} /> Abrir GEDCOM</button>{/if}
          </div>
        {/if}

        {#if layout?.truncated}<div class="tree-warning">La vista alcanzó 12.000 tarjetas. Reduce los niveles o cambia la persona central.</div>{/if}
        {#if !panel && stats}<button class="show-panel secondary-button" type="button" onclick={() => { panel = true; }}>Mostrar ficha</button>{/if}
        {#if compact && busy}<div class="mobile-busy" aria-live="polite">Procesando…</div>{/if}

        <div class="tree-bottom">
          <div class="legend"><span class="marriage-key" aria-hidden="true"><svg viewBox="0 0 20 12" width="16" height="10" fill="none"><circle cx="7" cy="6" r="4" stroke="#b38a3e" stroke-width="1.5" /><circle cx="13" cy="6" r="4" stroke="#c9a050" stroke-width="1.5" /><path d="M9.6 2.8 A4 4 0 0 1 10.7 4.7" stroke="#fcf6e8" stroke-width="2.6" /><path d="M9.6 2.8 A4 4 0 0 1 10.7 4.7" stroke="#b38a3e" stroke-width="1.5" /></svg></span><span>Matrimonio</span>{#if hasUncertain}<span class="legend-divider"></span><span class="undocumented-key" aria-hidden="true"></span><span>Provisional / dudoso</span>{/if}<span class="legend-divider"></span><span>{layout?.nodes.length ?? 0} en vista</span></div>
          <div class="camera" role="group" aria-label="Controles del árbol">
            <button type="button" class="icon-button camera-zoom" title="Alejar" aria-label="Alejar" disabled={!renderer || !layout} onclick={() => renderer?.zoom(1 / zoomStep)}><Minus size={16} /></button>
            <label class="zoom-readout" title="Elegir nivel de detalle">
              <b>{zoom}% <ChevronDown size={11} /></b><small>{zoomLabels[currentLevel]}</small>
              <select aria-label="Nivel de detalle del árbol" disabled={!renderer || !layout} value={currentLevel}
                onchange={(event) => renderer?.preset(event.currentTarget.value as ZoomLevel)}>
                {#each Object.entries(zoomLabels) as [key, label]}
                  <option value={key}>{label}</option>
                {/each}
              </select>
            </label>
            <button type="button" class="icon-button camera-zoom" title="Acercar" aria-label="Acercar" disabled={!renderer || !layout} onclick={() => renderer?.zoom(zoomStep)}><Plus size={16} /></button>
            <div class="camera-rule camera-zoom"></div>
            <button type="button" class="icon-button inspect-person" title="Acercar a la persona seleccionada" aria-label="Acercar a la persona seleccionada"
              disabled={!renderer || !layout} onclick={() => renderer?.preset('story')}><ScanSearch size={17} /></button>
            <button type="button" class="icon-button" title="Ajustar a la vista (0)" aria-label="Ajustar a la vista" disabled={!renderer || !layout} onclick={() => renderer?.fit()}><Maximize size={16} /></button>
            <button type="button" class="icon-button" title="Volver al centro (C)" aria-label="Volver al centro" disabled={!renderer || !layout} onclick={() => renderer?.center(focus)}><Crosshair size={17} /></button>
            <button type="button" class="icon-button camera-export" title="Exportar vista como PNG" aria-label="Exportar vista como PNG" disabled={!renderer || !layout} onclick={() => void exportTreePng()}><Camera size={16} /></button>
          </div>
        </div>
      </div>

      {#if showMobilePeek}
        <MobilePeekBar
          node={selectedNode}
          {details}
          root={focus}
          flags={(Object.keys(branches[selectedNode?.key ?? ''] ?? {}) as Direction[])}
          relatives={selectedRelatives}
          expand={() => { panelExpanded = true; }}
          focus={refocus}
          branch={(direction) => { if (selectedNode) toggleBranch(selectedNode.key, direction); }}
          jump={jumpToRelative}
          close={closePanel}
        />
      {/if}

      {#if showFullPanel}
        {#if compact}<div class="sheet-backdrop" role="presentation" onclick={collapseFullPanel}></div>{/if}
        <PersonPanel {details} root={focus} node={selectedNode} flags={(Object.keys(branches[selectedNode?.key ?? ''] ?? {}) as Direction[])} {context} {path} {findLocalMedia}
          {canBack} {canForward} {goBack} {goForward} copyLink={isTauri() ? undefined : copyDeepLink} {searchPeople} compare={compareKinship}
          select={(id) => void select(id, true, true, undefined, true, true, true)} focus={refocus} branch={(direction) => { if (selectedNode) toggleBranch(selectedNode.key, direction); }} {calculate} close={collapseFullPanel} />
      {/if}
    </div>
  </main>

  <footer>
    <div class="footer-status">{busy ? 'Procesando…' : status || 'Un clic selecciona y otro centra. Arrastra o usa la rueda para moverte. Mayús + rueda desplaza en horizontal y Ctrl + rueda cambia el zoom.'}</div>
    <div class="footer-actions">
      <button type="button" class="shortcut-trigger" onclick={() => void openShortcuts()} title="Atajos de teclado (?)" aria-label="Ver atajos de teclado">
        <Keyboard size={14} /><span>Atajos</span><kbd>?</kbd>
      </button>
      {#if stats?.warningCount}<button type="button" class="warning-button" onclick={() => { diagnostics = !diagnostics; }}><CircleHelp size={15} /> {stats.warningCount} {stats.warningCount === 1 ? 'advertencia' : 'advertencias'}</button>{/if}
    </div>
  </footer>
  <div class="status-toast" class:is-visible={statusToastVisible} role="status" aria-live="polite" aria-atomic="true">{status}</div>
  {#if diagnostics && stats}<div class="diagnostics"><h2>Advertencias del GEDCOM</h2><ul>{#each stats.warnings as warning}<li>{warning}</li>{/each}</ul>{#if stats.warningCount > stats.warnings.length}<p>Se muestran las primeras {stats.warnings.length}.</p>{/if}</div>{/if}
  {#if error}<div class="error-banner" role="alert"><span>{error}</span><button type="button" class="icon-button" aria-label="Cerrar aviso" onclick={() => { error = ''; }}><X size={17} /></button></div>{/if}

  {#if dragging}<div class="drop-overlay"><FolderOpen size={38} /><strong>Suelta tu archivo GEDCOM</strong></div>{/if}
  {#if githubDialog}<RepositoryDialog initial={repo} {knownToken} {tokenStoreLabel} {savedAccount} forget={forgetSavedToken}
    {busy} error={githubError} dismiss={() => { githubDialog = false; }} {connect} {save} />{/if}
  {#if MapDialog}<MapDialog data={ancestorLocations} loading={mapLoading} error={mapError}
    select={(id) => void select(id, true, true)} dismiss={() => { MapDialog = undefined; }} />{/if}
  {#if InsightsDialog}<InsightsDialog data={treeInsights} loading={insightsLoading} error={insightsError}
    directory={treeDirectory} {directoryLoading} {directoryError} {loadDirectory}
    select={(id) => void select(id, true, true)} dismiss={() => { InsightsDialog = undefined; }} />{/if}
  {#if shortcutsOpen}
    <dialog class="shortcuts-dialog" bind:this={shortcutsDialog} aria-labelledby="shortcuts-title"
      onclose={() => { if (shortcutsOpen) closeShortcuts(); }}>
      <header class="dialog-head">
        <div class="shortcut-heading">
          <span class="dialog-mark"><Keyboard size={23} /></span>
          <div>
            <h2 id="shortcuts-title">Atajos de teclado</h2>
            <p class="quiet">Navega por el árbol sin soltar el teclado.</p>
          </div>
        </div>
        <button class="icon-button" type="button" aria-label="Cerrar atajos de teclado" onclick={closeShortcuts}><X size={20} /></button>
      </header>
      <div class="shortcut-groups">
        <section class="shortcut-group">
          <h3>Búsqueda y navegación</h3>
          <dl class="shortcut-list">
            <div class="shortcut-row"><dt>Buscar persona</dt><dd><kbd>/</kbd> o <kbd>⌘K</kbd> / <kbd>Ctrl</kbd> + <kbd>K</kbd></dd></div>
            <div class="shortcut-row"><dt>Persona anterior / siguiente</dt><dd><kbd>Alt</kbd> + <kbd>←</kbd> / <kbd>→</kbd></dd></div>
            <div class="shortcut-row"><dt>Navegar resultados y sugerencias</dt><dd><kbd>↑</kbd> <kbd>↓</kbd></dd></div>
            <div class="shortcut-row"><dt>Cambiar de pestaña o página PDF</dt><dd><kbd>←</kbd> <kbd>→</kbd></dd></div>
          </dl>
        </section>
        <section class="shortcut-group">
          <h3>Vista del árbol</h3>
          <dl class="shortcut-list">
            <div class="shortcut-row"><dt>Acercar / alejar</dt><dd><kbd>+</kbd> / <kbd>-</kbd></dd></div>
            <div class="shortcut-row"><dt>Ajustar a la vista</dt><dd><kbd>0</kbd></dd></div>
            <div class="shortcut-row"><dt>Volver al centro</dt><dd><kbd>C</kbd></dd></div>
            <div class="shortcut-row"><dt>Alternar vista híbrida</dt><dd><kbd>H</kbd></dd></div>
            <div class="shortcut-row"><dt>Mapa de antepasados</dt><dd><kbd>M</kbd></dd></div>
            <div class="shortcut-row"><dt>Análisis del árbol</dt><dd><kbd>I</kbd></dd></div>
          </dl>
        </section>
        <section class="shortcut-group">
          <h3>Diálogos y búsqueda</h3>
          <dl class="shortcut-list">
            <div class="shortcut-row"><dt>Cerrar diálogo, menú o ficha</dt><dd><kbd>Esc</kbd></dd></div>
            <div class="shortcut-row"><dt>Mostrar esta ayuda</dt><dd><kbd>?</kbd></dd></div>
          </dl>
        </section>
      </div>
      <p class="quiet shortcut-note">En documentos PDF también puedes usar <kbd>Ctrl</kbd>/<kbd>⌘</kbd> + rueda para ampliar y arrastrar para moverte.</p>
    </dialog>
  {/if}
</div>
