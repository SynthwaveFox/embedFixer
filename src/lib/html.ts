import { config, selfUrl } from '../config.js';
import type { Media, Post } from '../types.js';

export function escapeHtml(input: string): string {
  return input
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function meta(nameOrProp: 'property' | 'name', key: string, value: string | number | undefined) {
  if (value === undefined || value === null || value === '') return '';
  return `<meta ${nameOrProp}="${escapeHtml(key)}" content="${escapeHtml(String(value))}">`;
}

const PLATFORM_COLORS: Record<Post['platform'], string> = {
  twitter: '#000000',
  reddit: '#ff4500',
  instagram: '#e1306c',
};

const PLATFORM_LABELS: Record<Post['platform'], string> = {
  twitter: 'X',
  reddit: 'Reddit',
  instagram: 'Instagram',
};

function compact(n: number | undefined): string | undefined {
  if (n === undefined) return undefined;
  if (n < 1000) return String(n);
  if (n < 1_000_000) return `${(n / 1000).toFixed(n < 10_000 ? 1 : 0).replace(/\.0$/, '')}K`;
  return `${(n / 1_000_000).toFixed(1).replace(/\.0$/, '')}M`;
}

/**
 * The grey provider line above the embed. fxtwitter-style: use it for the
 * engagement counts, since Discord gives us nowhere else to put them.
 */
export function providerLine(post: Post): string {
  const label = `${config.brandName} · ${PLATFORM_LABELS[post.platform]}`;
  const s = post.stats;
  if (!s) return label;
  const bits = [
    s.likes !== undefined ? `❤ ${compact(s.likes)}` : undefined,
    s.reposts !== undefined ? `🔁 ${compact(s.reposts)}` : undefined,
    s.replies !== undefined ? `💬 ${compact(s.replies)}` : undefined,
    s.views !== undefined ? `👁 ${compact(s.views)}` : undefined,
  ].filter(Boolean);
  return bits.length ? `${label}   ${bits.join('   ')}` : label;
}

/** Media we point Discord at, routed through our proxy when the CDN requires it. */
export function publicMediaUrl(m: Media, post: Post, index: number): string {
  if (!m.needsProxy) return m.url;
  return selfUrl(`/media/${post.platform}/${encodeURIComponent(post.id)}/${index}`);
}

/**
 * Poster frame. Instagram's CDN Referer-checks thumbnails just like it does
 * video, so a raw thumbnail URL handed to Discord comes back 403 and the embed
 * loses its preview image — route it through the proxy alongside the video.
 */
export function publicThumbUrl(m: Media, post: Post, index: number): string | undefined {
  if (m.kind === 'photo') return undefined;
  if (!m.thumbnailUrl) return undefined;
  if (!m.needsProxy) return m.thumbnailUrl;
  return selfUrl(`/media/${post.platform}/${encodeURIComponent(post.id)}/${index}/thumb`);
}

export interface RenderOptions {
  /** Where a human should be sent. */
  redirectTo: string;
  /** Path of the request, so oEmbed can point back at the same post. */
  requestPath: string;
}

export function renderPostPage(post: Post, opts: RenderOptions): string {
  const video = post.media.find((m): m is Extract<Media, { kind: 'video' | 'gif' }> =>
    m.kind === 'video' || m.kind === 'gif',
  );
  const photos = post.media.filter((m): m is Extract<Media, { kind: 'photo' }> => m.kind === 'photo');

  const title = post.author.name
    ? `${post.author.name} (@${post.author.handle})`
    : `@${post.author.handle}`;

  const description = post.text || '';
  const color = post.themeColor ?? PLATFORM_COLORS[post.platform];

  const oembedUrl = selfUrl(
    `/oembed?path=${encodeURIComponent(opts.requestPath)}&provider=${encodeURIComponent(providerLine(post))}&author=${encodeURIComponent(title)}&authorUrl=${encodeURIComponent(post.author.url ?? post.canonicalUrl)}`,
  );

  const tags: string[] = [
    meta('property', 'og:site_name', providerLine(post)),
    meta('property', 'og:title', title),
    meta('property', 'og:description', description),
    meta('property', 'og:url', post.canonicalUrl),
    meta('name', 'theme-color', color),
    meta('name', 'twitter:title', title),
    meta('name', 'twitter:description', description),
    meta('name', 'twitter:creator', `@${post.author.handle}`),
  ];

  if (video) {
    const src = publicMediaUrl(video, post, post.media.indexOf(video));
    const poster = publicThumbUrl(video, post, post.media.indexOf(video));
    tags.push(
      meta('property', 'og:type', 'video.other'),
      meta('property', 'og:video', src),
      meta('property', 'og:video:secure_url', src),
      meta('property', 'og:video:type', 'video/mp4'),
      meta('property', 'og:video:width', video.width),
      meta('property', 'og:video:height', video.height),
      meta('property', 'og:image', poster),
      meta('name', 'twitter:card', 'player'),
      meta('name', 'twitter:player:stream', src),
      meta('name', 'twitter:player:stream:content_type', 'video/mp4'),
      meta('name', 'twitter:player:width', video.width),
      meta('name', 'twitter:player:height', video.height),
      meta('name', 'twitter:image', poster),
    );
  } else if (photos.length > 0) {
    const first = photos[0]!;
    const src = publicMediaUrl(first, post, post.media.indexOf(first));
    tags.push(
      meta('property', 'og:type', 'article'),
      meta('property', 'og:image', src),
      meta('property', 'og:image:width', first.width),
      meta('property', 'og:image:height', first.height),
      meta('name', 'twitter:card', 'summary_large_image'),
      meta('name', 'twitter:image', src),
    );
  } else {
    tags.push(
      meta('property', 'og:type', 'article'),
      meta('name', 'twitter:card', 'summary'),
      meta('property', 'og:image', post.author.avatarUrl),
    );
  }

  return `<!DOCTYPE html>
<html lang="en" prefix="og: https://ogp.me/ns#">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${escapeHtml(title)}</title>
${tags.filter(Boolean).join('\n')}
<link rel="alternate" type="application/json+oembed" href="${escapeHtml(oembedUrl)}" title="${escapeHtml(title)}">
<link rel="canonical" href="${escapeHtml(post.canonicalUrl)}">
<meta http-equiv="refresh" content="0; url=${escapeHtml(opts.redirectTo)}">
</head>
<body>
<p>Redirecting to <a href="${escapeHtml(opts.redirectTo)}">${escapeHtml(opts.redirectTo)}</a>…</p>
</body>
</html>`;
}

export function renderErrorPage(message: string, detail?: string): string {
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>${escapeHtml(message)}</title>
${meta('property', 'og:title', `⚠ ${message}`)}
${meta('property', 'og:description', detail ?? 'This post could not be resolved.')}
${meta('name', 'theme-color', '#cc3333')}
${meta('name', 'twitter:card', 'summary')}
</head>
<body><h1>${escapeHtml(message)}</h1>${detail ? `<p>${escapeHtml(detail)}</p>` : ''}</body>
</html>`;
}
