const env = process.env;

export const config = {
  publicOrigin: (env.PUBLIC_ORIGIN ?? 'http://localhost:3000').replace(/\/+$/, ''),
  port: Number(env.PORT ?? 3000),
  brandName: env.BRAND_NAME ?? 'snfx',
  cacheTtlMs: Number(env.CACHE_TTL_SECONDS ?? 1800) * 1000,
  outboundProxy: env.OUTBOUND_PROXY || undefined,
  ytdlpPath: env.YTDLP_PATH || 'yt-dlp',
  /**
   * Cap on simultaneous yt-dlp processes. Each cache miss spawns one, and the
   * endpoint is public, so without a ceiling a burst of unique links is a
   * fork bomb with extra steps.
   */
  ytdlpConcurrency: Number(env.YTDLP_CONCURRENCY ?? 4),
  /** Netscape-format cookies.txt. Lifts Instagram's success rate a lot. */
  ytdlpCookies: env.YTDLP_COOKIES || undefined,
} as const;

/** Absolute URL on our own origin. */
export function selfUrl(path: string): string {
  return config.publicOrigin + (path.startsWith('/') ? path : `/${path}`);
}
