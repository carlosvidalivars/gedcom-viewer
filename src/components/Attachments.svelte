<script lang="ts">
  import { onDestroy } from 'svelte';
  import ArrowDownToLine from '@lucide/svelte/icons/arrow-down-to-line';
  import ExternalLink from '@lucide/svelte/icons/external-link';
  import FileText from '@lucide/svelte/icons/file-text';
  import Image from '@lucide/svelte/icons/image';
  import { externalMedia, fetchMedia, isImage, mediaType } from '../lib/github';
  import type { RepositoryContext } from '../lib/github';
  import type { LocalMedia } from '../lib/photo-source';
  import type { Media } from '../lib/types';

  let { media, context, findLocalMedia }: { media: Media[]; context?: RepositoryContext; findLocalMedia?: LocalMedia } = $props();
  let files = $state<Record<string, { url?: string; name?: string; error?: string; busy?: boolean }>>({});
  const urls = new Set<string>();
  const controller = new AbortController();
  onDestroy(() => {
    controller.abort();
    for (const url of urls) URL.revokeObjectURL(url);
  });

  async function open(item: Media) {
    if (files[item.path]?.busy) return;
    const localFile = !context ? findLocalMedia?.(item.path) : undefined;
    if (!context && !localFile) return;
    files[item.path] = { busy: true };
    try {
      const result = context
        ? await fetchMedia(context, item, controller.signal)
        : { blob: localFile!.slice(0, localFile!.size, mediaType(localFile!.name)), filename: localFile!.name };
      if (controller.signal.aborted) return;
      const url = URL.createObjectURL(result.blob);
      urls.add(url);
      files[item.path] = { url, name: result.filename };
    } catch (error) {
      if (!controller.signal.aborted) files[item.path] = { error: error instanceof Error ? error.message : String(error) };
    }
  }
</script>

{#each media as item, i (`${item.path}-${i}`)}
  {@const remote = externalMedia(item.path)}
  {@const local = files[item.path]}
  {@const localFile = !context && !remote ? findLocalMedia?.(item.path) : undefined}
  {@const title = item.title || item.path.split(/[\\/]/).at(-1) || item.path}
  <div class="attachment">
    {#if remote}
      <a class="media-link" href={remote} target="_blank" rel="noreferrer"><ExternalLink size={15} /> <span>{title}</span></a>
    {:else if local?.url}
      {#if isImage(item.path)}<img class="media-image" src={local.url} alt={title} />{/if}
      <a class="media-link" href={local.url} download={local.name}><ArrowDownToLine size={15} /> <span>{title}</span></a>
    {:else if (context || localFile) && !/^[a-z][a-z\d+.-]*:/i.test(item.path)}
      <button class="media-link" type="button" onclick={() => open(item)} disabled={local?.busy}>
        {#if isImage(item.path)}<Image size={15} />{:else}<FileText size={15} />{/if}
        <span>{local?.busy ? 'Cargando…' : title}</span>
      </button>
    {:else}
      <span class="media-link media-static" title={item.path}><FileText size={15} /> <span>{title}</span></span>
    {/if}
    {#if local?.error}<small class="inline-error" role="alert">{local.error}</small>{/if}
  </div>
{/each}
