import type { Platform, ResolveTarget } from '../types.js';

/**
 * Subdomain aliases, so fixing a link is a pure domain swap:
 *   twitter.com/u/status/1  ->  x.embed.snfx.dev/u/status/1
 */
const SUBDOMAIN_ALIASES: Record<string, Platform> = {
  x: 'twitter',
  tw: 'twitter',
  twitter: 'twitter',
  fx: 'twitter',
  ig: 'instagram',
  insta: 'instagram',
  instagram: 'instagram',
  r: 'reddit',
  rd: 'reddit',
  reddit: 'reddit',
};

/** Hostnames of the real sites, for when a whole URL is handed to us. */
const HOST_PLATFORMS: Array<[RegExp, Platform]> = [
  [/(^|\.)(twitter|x)\.com$/i, 'twitter'],
  [/(^|\.)(fxtwitter|vxtwitter|fixupx|twittpr)\.com$/i, 'twitter'],
  [/(^|\.)t\.co$/i, 'twitter'],
  [/(^|\.)instagram\.com$/i, 'instagram'],
  [/(^|\.)(ddinstagram|kkinstagram)\.com$/i, 'instagram'],
  [/(^|\.)reddit\.com$/i, 'reddit'],
  [/(^|\.)redd\.it$/i, 'reddit'],
  [/(^|\.)(rxddit|vxreddit)\.com$/i, 'reddit'],
];

function platformFromHost(host: string): Platform | undefined {
  const bare = host.split(':')[0]!.toLowerCase();
  for (const [re, platform] of HOST_PLATFORMS) {
    if (re.test(bare)) return platform;
  }
  return undefined;
}

/** First label of our own host, if it is a known alias. */
export function platformFromSubdomain(host: string | undefined): Platform | undefined {
  if (!host) return undefined;
  const label = host.split(':')[0]!.split('.')[0]!.toLowerCase();
  return SUBDOMAIN_ALIASES[label];
}

const RE = {
  twitterStatus: /^\/(?:i\/web\/status|i\/status)\/(\d+)/i,
  twitterUserStatus: /^\/([A-Za-z0-9_]{1,20})\/(?:status|statuses)\/(\d+)/i,
  redditComments: /^\/r\/([A-Za-z0-9_]{2,30})\/comments\/([a-z0-9]{4,12})(?:\/([^/?#]*))?/i,
  redditBareComments: /^\/comments\/([a-z0-9]{4,12})/i,
  /** New-style share links; the id is opaque and must be resolved by following a redirect. */
  redditShare: /^\/r\/([A-Za-z0-9_]{2,30})\/s\/([A-Za-z0-9]{5,20})/i,
  instagramPost: /^\/(?:[A-Za-z0-9._]+\/)?(p|reel|reels|tv)\/([A-Za-z0-9_-]{5,32})/i,
  instagramShare: /^\/share\/(?:(?:p|reel)\/)?([A-Za-z0-9_-]{5,64})/i,
} as const;

/** Strip our own path-prefix form (/x/..., /ig/..., /r/... is left alone). */
function stripPrefix(pathname: string): { platform?: Platform; rest: string } {
  const m = /^\/(x|tw|twitter|fx|ig|insta|instagram|rd)(\/.*)?$/i.exec(pathname);
  if (m) {
    const platform = SUBDOMAIN_ALIASES[m[1]!.toLowerCase()];
    return { platform, rest: m[2] ?? '/' };
  }
  return { rest: pathname };
}

/**
 * Work out which post an incoming request refers to.
 *
 * Accepts, in order of preference:
 *   - a subdomain hint       x.embed.snfx.dev/user/status/123
 *   - a path prefix          embed.snfx.dev/x/user/status/123
 *   - a bare path, sniffed   embed.snfx.dev/user/status/123
 *   - a full embedded URL    embed.snfx.dev/https://instagram.com/p/abc
 */
export function parseTarget(host: string | undefined, rawPath: string): ResolveTarget | undefined {
  let pathname = rawPath.split('?')[0]!.split('#')[0]!;
  if (!pathname.startsWith('/')) pathname = `/${pathname}`;

  // A whole URL pasted after the slash: /https://instagram.com/p/abc
  const embedded = /^\/(https?:(?:\/{1,2})[^\s]+)$/i.exec(decodeURIComponent(pathname));
  if (embedded) {
    try {
      const inner = new URL(embedded[1]!.replace(/^(https?:)\/?\/?/i, '$1//'));
      const platform = platformFromHost(inner.hostname);
      if (platform) {
        const target = matchPath(platform, inner.pathname);
        if (target) return target;
      }
    } catch {
      // fall through to the normal path handling
    }
  }

  const stripped = stripPrefix(pathname);
  const hinted = platformFromSubdomain(host) ?? stripped.platform;
  const rest = stripped.rest;

  if (hinted) {
    const target = matchPath(hinted, rest);
    if (target) return target;
  }

  // No usable hint — sniff every platform by URL shape.
  for (const platform of ['twitter', 'reddit', 'instagram'] as const) {
    const target = matchPath(platform, rest);
    if (target) return target;
  }
  return undefined;
}

function matchPath(platform: Platform, pathname: string): ResolveTarget | undefined {
  if (platform === 'twitter') {
    const withUser = RE.twitterUserStatus.exec(pathname);
    if (withUser) {
      return {
        platform,
        id: withUser[2]!,
        params: { handle: withUser[1]! },
        canonicalUrl: `https://x.com/${withUser[1]}/status/${withUser[2]}`,
      };
    }
    const bare = RE.twitterStatus.exec(pathname);
    if (bare) {
      return {
        platform,
        id: bare[1]!,
        params: {},
        canonicalUrl: `https://x.com/i/status/${bare[1]}`,
      };
    }
    return undefined;
  }

  if (platform === 'reddit') {
    const share = RE.redditShare.exec(pathname);
    if (share) {
      return {
        platform,
        id: share[2]!,
        params: { subreddit: share[1]!, share: '1' },
        canonicalUrl: `https://www.reddit.com/r/${share[1]}/s/${share[2]}`,
      };
    }
    const full = RE.redditComments.exec(pathname);
    if (full) {
      return {
        platform,
        id: full[2]!,
        params: { subreddit: full[1]!, slug: full[3] ?? '' },
        canonicalUrl: `https://www.reddit.com/r/${full[1]}/comments/${full[2]}/`,
      };
    }
    const bare = RE.redditBareComments.exec(pathname);
    if (bare) {
      return {
        platform,
        id: bare[1]!,
        params: {},
        canonicalUrl: `https://www.reddit.com/comments/${bare[1]}/`,
      };
    }
    return undefined;
  }

  if (platform === 'instagram') {
    const post = RE.instagramPost.exec(pathname);
    if (post) {
      const kind = post[1]!.toLowerCase() === 'reels' ? 'reel' : post[1]!.toLowerCase();
      return {
        platform,
        id: post[2]!,
        params: { kind },
        canonicalUrl: `https://www.instagram.com/${kind}/${post[2]}/`,
      };
    }
    const share = RE.instagramShare.exec(pathname);
    if (share) {
      return {
        platform,
        id: share[1]!,
        params: { share: '1' },
        canonicalUrl: `https://www.instagram.com/share/${share[1]}/`,
      };
    }
    return undefined;
  }

  return undefined;
}
