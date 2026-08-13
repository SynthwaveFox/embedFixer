# embedFixer

Self-hosted embed fixer for Discord, running at `embed.snfx.dev`. Swap the
domain on a post link and Discord embeds the actual video instead of a dead card.

```
x.com/user/status/123          ->  x.embed.snfx.dev/user/status/123
instagram.com/reel/abc         ->  ig.embed.snfx.dev/reel/abc
reddit.com/r/sub/comments/x/t  ->  r.embed.snfx.dev/r/sub/comments/x/t
```

Append `.mp4` to any of those to get the raw video file instead of an embed.
The bare host also works without a subdomain — `embed.snfx.dev/user/status/123`
is sniffed by URL shape — and you can paste a whole URL after the slash.

## How it works

Discord's crawler (`Discordbot/2.0`) does a plain GET and reads `<meta>` tags.
It runs no JavaScript. So:

1. **Crawler UA** → return a small HTML page of OpenGraph tags pointing at a
   direct MP4, plus an oEmbed document (that is the only way to control the
   grey provider line and author line above the embed).
2. **Human** → 302 straight to the original post.

Discord will only inline-play a real progressive MP4 (H.264/AAC) served with a
correct content-type. HLS and DASH are ignored, which is the whole difficulty
with Reddit.

## Status

| Platform | State | Notes |
| --- | --- | --- |
| Instagram | **working** | Reels verified end to end, anonymously, no cookies. yt-dlp is the extractor. |
| Twitter / X | **partial** | Text and metadata verified. Video path unproven; some posts are tombstoned (see below). |
| Reddit | not implemented | Needs ffmpeg: Reddit serves video and audio as separate DASH files that must be muxed. |

### Instagram notes

Format selection is delegated to yt-dlp (`-f b[ext=mp4][vcodec^=avc1]/b[ext=mp4]/b`).
Do not filter formats by codec metadata by hand: Instagram lists its usable
progressive MP4s as format ids `1`/`2`/`3` with **no codec fields at all**, while
every codec-tagged format is a video-only VP9 DASH rendition with the audio
split out. Filtering on `acodec !== 'none'` therefore discards exactly the
files that work. The selected format verifies as H.264 + AAC.

All Instagram bytes — video *and* thumbnails — go through `/media`. The CDN
Referer-checks both and the URLs expire within hours, so anything handed to
Discord directly would 403 or die overnight.

### Twitter/X notes

The syndication API returns `TweetTombstone` with an empty reason for some
posts (age-restricted and similar). The `api.twitter.com` guest-token
activation endpoint is dead (404), and the GraphQL endpoint tombstones the same
posts, so there is currently no anonymous fallback for that class. Cookies are
the likely fix.

## Layout

```
src/
  index.ts           server entry
  app.ts             routes, bot-vs-human branching
  config.ts          env
  types.ts           Post/Media/Resolver contracts every platform implements
  lib/
    bots.ts          crawler UA detection
    cache.ts         TTL cache
    fetch.ts         outbound fetch: timeout, UA, optional egress proxy
    html.ts          OpenGraph page renderer
    parseUrl.ts      link -> {platform, id, params}
  platforms/
    index.ts         resolver registry + cache + inflight dedupe
    twitter.ts
  routes/
    media.ts         range-aware media reverse proxy
```

Adding a platform means writing one `Resolver` that returns a `Post`. Routing,
caching, meta tags and the media proxy are already platform-agnostic.

## Develop

```bash
npm install
cp .env.example .env
npm run dev
```

Test as Discord sees it:

```bash
curl -H "User-Agent: Discordbot/2.0" http://localhost:3000/jack/status/20
```

```bash
npm test
```

## Deploy notes

- Wildcard DNS (`*.embed.snfx.dev`) so the subdomain aliases resolve, behind
  Cloudflare.
- Instagram and Reddit block datacenter IPs aggressively. `OUTBOUND_PROXY`
  routes platform fetches through a residential proxy; this matters more for
  reliability than anything in the code.
- Cache media hard. Discord fetches each unique URL roughly once and then
  serves it from its own CDN, so bandwidth is dominated by cache misses.
