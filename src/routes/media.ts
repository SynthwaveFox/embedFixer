import type { Context } from 'hono';
import { httpFetch } from '../lib/fetch.js';
import { resolvePost } from '../platforms/index.js';
import type { Platform } from '../types.js';

/**
 * Range-aware reverse proxy for media we cannot hotlink — Instagram's signed
 * CDN URLs, and Reddit MP4s we have muxed ourselves. Discord and browsers both
 * issue Range requests to seek, so we must forward Range and pass 206 through
 * verbatim; collapsing it to a 200 breaks scrubbing.
 */
export async function mediaProxy(c: Context) {
  const platform = c.req.param('platform') as Platform;
  const id = decodeURIComponent(c.req.param('id') ?? '');
  const index = Number(c.req.param('index') ?? 0);

  if (!['twitter', 'reddit', 'instagram'].includes(platform)) {
    return c.text('Unknown platform', 404);
  }

  const wantsThumb = c.req.param('variant') === 'thumb';

  let upstreamUrl: string;
  try {
    const post = await resolvePost({ platform, id, params: {}, canonicalUrl: '' });
    const media = post.media[index];
    if (!media) return c.text('No such media', 404);
    if (wantsThumb) {
      const thumb = media.kind === 'photo' ? media.url : media.thumbnailUrl;
      if (!thumb) return c.text('No thumbnail', 404);
      upstreamUrl = thumb;
    } else {
      upstreamUrl = media.url;
    }
  } catch {
    return c.text('Could not resolve media', 502);
  }

  const range = c.req.header('range');
  const upstream = await httpFetch(upstreamUrl, {
    headers: {
      ...(range ? { Range: range } : {}),
      // Instagram's CDN rejects requests whose Referer is not instagram.com.
      ...(platform === 'instagram' ? { Referer: 'https://www.instagram.com/' } : {}),
      Accept: '*/*',
    },
    timeoutMs: 20000,
  });

  if (!upstream.ok && upstream.status !== 206) {
    return c.text('Upstream media error', 502);
  }

  const headers = new Headers();
  for (const key of [
    'content-type',
    'content-length',
    'content-range',
    'accept-ranges',
    'last-modified',
    'etag',
  ]) {
    const value = upstream.headers.get(key);
    if (value) headers.set(key, value);
  }
  if (!headers.has('accept-ranges')) headers.set('accept-ranges', 'bytes');
  // Signed upstream URLs expire, but the bytes never change — let Discord and
  // Cloudflare hold on to them.
  headers.set('cache-control', 'public, max-age=86400, immutable');

  return new Response(upstream.body, { status: upstream.status, headers });
}
