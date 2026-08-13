#!/usr/bin/env bash
# Verify a running deployment end to end, the way Discord actually hits it.
#
#   ./scripts/smoke.sh https://ig.snfx.dev [reel_shortcode]
#
# The reel check is the one that matters after a move to new infrastructure:
# it is what tells you whether Instagram will serve this machine's IP.
set -uo pipefail

BASE="${1:-https://ig.snfx.dev}"
REEL="${2:-DZNbpe_uYnd}"
BOT_UA="Mozilla/5.0 (compatible; Discordbot/2.0; +https://discordapp.com)"
HUMAN_UA="Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/131.0.0.0"

pass=0; fail=0
ok()   { printf '  \033[32mPASS\033[0m  %s\n' "$1"; pass=$((pass+1)); }
bad()  { printf '  \033[31mFAIL\033[0m  %s\n' "$1"; fail=$((fail+1)); }

echo "Smoke testing ${BASE}"
echo

# 1. Service is up.
if curl -fsS --max-time 10 "${BASE}/health" | grep -q '"ok":true'; then
  ok "/health responds"
else
  bad "/health did not respond — service down or DNS not resolving"
  echo; echo "Aborting: nothing else can pass."; exit 1
fi

# 2. The crawler path produces a video embed. This is the real test.
page=$(curl -fsS --max-time 60 -H "User-Agent: ${BOT_UA}" "${BASE}/reel/${REEL}/" 2>/dev/null)
if grep -q 'og:video' <<<"$page"; then
  ok "reel resolves with an og:video tag"
else
  bad "reel produced no og:video"
  echo
  echo "  Most likely Instagram refused this machine's IP. Check the error text:"
  grep -oE 'og:(title|description)" content="[^"]*"' <<<"$page" | sed 's/^/    /'
  echo "  Fix in order: cookies via YTDLP_COOKIES, then OUTBOUND_PROXY, then"
  echo "  move egress to a residential connection. See README."
fi

# 3. Media proxy serves real bytes with the right type.
read -r code ctype < <(curl -fsS -o /dev/null --max-time 60 \
  -w '%{http_code} %{content_type}' "${BASE}/media/instagram/${REEL}/0" 2>/dev/null)
if [[ "${code:-}" == "200" && "${ctype:-}" == video/* ]]; then
  ok "media proxy returns ${ctype}"
else
  bad "media proxy returned code=${code:-none} type=${ctype:-none}"
fi

# 4. Range support. Without 206 here, Discord cannot seek and playback breaks.
#    Match on the status code and the content-range header rather than the
#    status line: HTTP/2 has no reason phrase, so "206 Partial Content" never
#    appears over h2 even when the response is a correct 206.
hdrs=$(mktemp)
rcode=$(curl -sS -o /dev/null -D "$hdrs" --max-time 30 -H 'Range: bytes=0-1023' \
  -w '%{http_code}' "${BASE}/media/instagram/${REEL}/0" 2>/dev/null)
if [[ "$rcode" == "206" ]] && grep -qi '^content-range:' "$hdrs"; then
  ok "media proxy honours Range requests (206)"
else
  bad "media proxy returned ${rcode:-no status} without a content-range — Discord will struggle to seek"
fi
rm -f "$hdrs"

# 5. Humans get redirected to the real post rather than the embed page.
loc=$(curl -fsS -o /dev/null --max-time 15 -w '%{redirect_url}' \
  -H "User-Agent: ${HUMAN_UA}" "${BASE}/reel/${REEL}/" 2>/dev/null)
if [[ "$loc" == *instagram.com* ]]; then
  ok "humans redirect to instagram.com"
else
  bad "human redirect went to '${loc:-nowhere}'"
fi

echo
echo "${pass} passed, ${fail} failed"
[[ $fail -eq 0 ]] || exit 1
