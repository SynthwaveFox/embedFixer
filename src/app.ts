import { Hono } from 'hono';
import { config } from './config.js';
import { isCrawler } from './lib/bots.js';
import { providerLine, publicMediaUrl, renderErrorPage, renderPostPage } from './lib/html.js';
import { parseTarget } from './lib/parseUrl.js';
import { ytdlpLoad } from './lib/ytdlp.js';
import { cacheStats, resolvePost } from './platforms/index.js';
import { mediaProxy } from './routes/media.js';
import { ResolveError } from './types.js';

export const app = new Hono();

app.get('/health', (c) => c.json({ ok: true, ...cacheStats(), ytdlp: ytdlpLoad() }));

app.get('/media/:platform/:id/:index', mediaProxy);
app.get('/media/:platform/:id/:index/:variant', mediaProxy);

/**
 * oEmbed document. Discord uses it for the small grey provider line and the
 * clickable author line above the embed — the meta tags alone cannot produce
 * either, which is why fx-style services all ship one.
 */
app.get('/oembed', (c) => {
  const q = c.req.query();
  return c.json({
    version: '1.0',
    type: 'link',
    provider_name: q.provider ?? config.brandName,
    provider_url: config.publicOrigin,
    author_name: q.author ?? '',
    author_url: q.authorUrl ?? config.publicOrigin,
    title: q.author ?? '',
  });
});

app.get('/', (c) => {
  const host = c.req.header('host') ?? 'embed.snfx.dev';
  return c.html(landingPage(host));
});

app.get('/robots.txt', (c) => c.text('User-agent: *\nDisallow: /\n'));

// Everything else is treated as a post URL to fix.
app.get('/*', async (c) => {
  const host = c.req.header('host');
  const path = c.req.path;
  const ua = c.req.header('user-agent');

  // Trailing .mp4 (or ?direct) hands back the raw video — handy for reposting
  // the file itself rather than an embed.
  const wantsDirect = /\.mp4$/i.test(path) || c.req.query('direct') !== undefined;
  const cleanPath = path.replace(/\.mp4$/i, '');

  const target = parseTarget(host, cleanPath);
  if (!target) {
    return c.html(
      renderErrorPage('Unrecognised link', 'That URL does not look like a post I know how to fix.'),
      404,
    );
  }

  try {
    const post = await resolvePost(target);

    if (wantsDirect) {
      const video = post.media.find((m) => m.kind === 'video' || m.kind === 'gif') ?? post.media[0];
      if (!video) return c.html(renderErrorPage('No media on that post'), 404);
      return c.redirect(publicMediaUrl(video, post, post.media.indexOf(video)), 302);
    }

    if (!isCrawler(ua)) {
      // A human clicked it — send them to the real post.
      return c.redirect(post.canonicalUrl, 302);
    }

    c.header('cache-control', 'public, max-age=900');
    return c.html(
      renderPostPage(post, { redirectTo: post.canonicalUrl, requestPath: path }),
    );
  } catch (err) {
    if (err instanceof ResolveError) {
      // Humans still deserve to land on the real post even when we failed.
      if (!isCrawler(ua)) return c.redirect(target.canonicalUrl, 302);
      return c.html(renderErrorPage(err.message, err.detail), err.status as 404);
    }
    console.error('unhandled resolve failure', err);
    return c.html(renderErrorPage('Something broke', String(err)), 500);
  }
});

function landingPage(host: string): string {
  const base = host.replace(/^(x|ig|r|tw|rd|twitter|instagram|reddit)\./, '');
  return `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${config.brandName} embed fixer</title>
<style>
:root{color-scheme:dark light}
body{font:16px/1.6 ui-sans-serif,system-ui,sans-serif;max-width:44rem;margin:6vh auto;padding:0 1.25rem}
code{background:color-mix(in srgb,currentColor 12%,transparent);padding:.15em .4em;border-radius:.3em}
table{border-collapse:collapse;width:100%;margin:1rem 0}
td{padding:.4rem .5rem;border-bottom:1px solid color-mix(in srgb,currentColor 15%,transparent);vertical-align:top}
h1{font-size:1.5rem}
</style></head>
<body>
<h1>${config.brandName} embed fixer</h1>
<p>Swap the domain of a post link and Discord will embed the actual video.</p>
<table>
<tr><td><code>x.com/u/status/123</code></td><td>→ <code>x.${base}/u/status/123</code></td></tr>
<tr><td><code>instagram.com/reel/abc</code></td><td>→ <code>ig.${base}/reel/abc</code></td></tr>
<tr><td><code>reddit.com/r/s/comments/x/t</code></td><td>→ <code>r.${base}/r/s/comments/x/t</code></td></tr>
</table>
<p>Append <code>.mp4</code> to any of those to get the raw video file instead.</p>
</body></html>`;
}
