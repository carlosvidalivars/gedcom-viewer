<script lang="ts">
  import { tick } from 'svelte';
  import { ArrowDown, ArrowRight, ArrowUp, CalendarDays, Crosshair, FileText, Fingerprint, GitBranch, MapPin, X } from '@lucide/svelte';
  import Attachments from './Attachments.svelte';
  import SourceDocumentDialog from './SourceDocumentDialog.svelte';
  import { displayName, eventNames, life } from '../lib/format';
  import { externalMedia } from '../lib/github';
  import type { RepositoryContext } from '../lib/github';
  import type { LocalMedia } from '../lib/photo-source';
  import type { Details, Direction, Evidence, Kinship, TreeNode } from '../lib/types';

  let { details, root, node, flags, context, path, findLocalMedia, select, focus, branch, calculate, close }: {
    details?: Details; root: string; node?: TreeNode; flags: Direction[]; context?: RepositoryContext;
    path?: Kinship; select: (id: string) => void; focus: () => void; branch: (direction: Direction) => void;
    findLocalMedia: LocalMedia; calculate: () => void; close: () => void;
  } = $props();

  type Source = Evidence['sources'][number];
  let openSource = $state.raw<Source>();
  let sourceButton: HTMLButtonElement | undefined;

  async function closeSource() {
    const opener = sourceButton;
    openSource = undefined;
    await tick();
    opener?.focus({ preventScroll: true });
  }

  const birth = $derived(details?.events.find(event => event.kind === 'BIRT'));
  const death = $derived(details?.events.find(event => event.kind === 'DEAT'));
  const otherEvents = $derived(details?.events.filter(event => event !== birth && event !== death) ?? []);

  let swipeStart: { x: number; y: number } | undefined;

  function beginSwipe(event: TouchEvent) {
    const finger = event.touches[0];
    swipeStart = event.touches.length === 1 ? { x: finger.clientX, y: finger.clientY } : undefined;
  }

  function endSwipe(event: TouchEvent) {
    const start = swipeStart;
    swipeStart = undefined;
    if (!start || event.touches.length || !matchMedia('(max-width: 680px) and (orientation: portrait)').matches) return;
    const finger = event.changedTouches[0];
    const down = finger.clientY - start.y;
    if (down > 55 && down > Math.abs(finger.clientX - start.x)) close();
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

<aside class="person-panel" aria-label="Ficha de persona">
  <div class="panel-bar" role="presentation" ontouchstart={beginSwipe} ontouchend={endSwipe} ontouchcancel={() => { swipeStart = undefined; }}><span><Fingerprint size={16} /> Ficha personal</span><button type="button" class="icon-button panel-close" aria-label="Cerrar ficha" onclick={close}><X size={17} /></button></div>
  {#if details}
    <div class="profile">
      <h2>{displayName(details)}</h2>
      {#if details.alternateNames?.length}<p class="profile-alternate-names">{details.alternateNames.join(' · ')}</p>{/if}
      {#if birth?.date || death?.date}<p class="profile-dates">{life(birth?.date ?? '', death?.date ?? '')}</p>{/if}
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
                <div>{[event.date, event.value].filter(Boolean).join(' · ')}</div>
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
              <p class="family-event">{[eventNames[event.kind] ?? event.kind, event.date, event.place, event.value].filter(Boolean).join(' · ')}</p>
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
                <Attachments media={family.media} {context} />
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
      <section><h3>Fotografías y documentos</h3><Attachments media={details.media} {context} /></section>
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
