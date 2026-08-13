# Deploying to `ig.snfx.dev`

Target: an existing VPS running Docker, fronted by Cloudflare.

The one thing to watch throughout: **Instagram extraction is verified from a
residential IP and unverified from a datacenter IP.** Step 5 is what tells you
which situation you are in, so do not skip it.

---

## 1. Prerequisites on the VPS

```bash
docker --version && docker compose version
```

If missing:

```bash
curl -fsSL https://get.docker.com | sh
```

## 2. Get the code onto the box

```bash
git clone <your-remote> embedfixer && cd embedfixer
```

(There is no remote yet — either push this repo somewhere first, or `scp` the
directory across.)

## 3. Configure

```bash
cp .env.example .env
```

Set at minimum:

```
PUBLIC_ORIGIN=https://ig.snfx.dev
```

`PUBLIC_ORIGIN` is what gets baked into every `og:video` URL. If it is wrong,
Discord is pointed at a host that does not exist and every embed silently
fails — this is the single highest-consequence line in the file.

## 4. Expose it

The app deliberately binds to `127.0.0.1:3000`. Pick one route in.

### Option A — Cloudflare Tunnel (recommended)

No open inbound ports, no certificates, no origin IP disclosure.

1. Cloudflare dashboard → Zero Trust → Networks → Tunnels → **Create a tunnel**.
2. Copy the tunnel token into `.env` as `CLOUDFLARE_TUNNEL_TOKEN=...`.
3. Add a **public hostname**: `ig.snfx.dev` → `HTTP` → `embedfixer:3000`.
4. Repeat for any aliases you want (`instagram.snfx.dev`, `insta.snfx.dev`).

```bash
docker compose --profile tunnel up -d --build
```

### Option B — direct

1. DNS: `A  ig.snfx.dev → <vps-ip>`, proxied (orange cloud).
2. Put nginx/Caddy in front of `127.0.0.1:3000` with a Cloudflare Origin
   Certificate.

```bash
docker compose up -d --build
```

## 5. Verify — do this before telling anyone the URL

```bash
./scripts/smoke.sh https://ig.snfx.dev
```

Five checks: health, reel resolution, media content-type, `Range`/206 support,
and the human redirect. All five should pass.

**If the reel check fails**, the IP is the first suspect, not the code. In
order of effectiveness:

1. `YTDLP_COOKIES=/app/cookies.txt` — export cookies from a logged-in
   **burner** account in Netscape format and mount the file in. Wiring is
   already in place; it is a config change, not a code change.
2. `OUTBOUND_PROXY=http://user:pass@host:port` — a residential proxy.
3. Move egress to a residential connection entirely.

## 6. Confirm in Discord

The smoke test proves the tags are correct; only Discord proves Discord.
Post `https://ig.snfx.dev/reel/DZNbpe_uYnd/` in a channel. You want an inline
player, the caption as the description, and the like/comment counts in the
small grey line above.

If the card appears but the video does not play, the tags resolved and the
media fetch is the problem — check the Range behaviour and `content-type`.

---

## Operating notes

**Keep yt-dlp fresh.** Instagram changes; a stale extractor is a top cause of
sudden breakage. Rebuild periodically:

```bash
docker compose build --pull --no-cache embedfixer && docker compose up -d
```

**Cloudflare and video bytes.** Proxying large volumes of non-HTML content
through Cloudflare's free tier sits awkwardly with their terms. At personal
scale this is a non-issue, but if this ever gets popular, serve `/media` from a
DNS-only hostname or move media to R2 rather than pushing gigabytes of video
through the orange cloud.

**Logs.**

```bash
docker compose logs -f embedfixer
```

**Health, including live extractor load:**

```bash
curl -s https://ig.snfx.dev/health
```

Returns cached post count, cached failure count, in-flight resolutions, and
active/queued yt-dlp processes. If `waiting` is persistently high, raise
`YTDLP_CONCURRENCY` or find out who is hammering it.
