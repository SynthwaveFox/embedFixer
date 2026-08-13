const env = process.env;

export const config = {
  publicOrigin: (env.PUBLIC_ORIGIN ?? 'http://localhost:3000').replace(/\/+$/, ''),
  port: Number(env.PORT ?? 3000),
  brandName: env.BRAND_NAME ?? 'snfx',
  cacheTtlMs: Number(env.CACHE_TTL_SECONDS ?? 1800) * 1000,
  outboundProxy: env.OUTBOUND_PROXY || undefined,
} as const;

/** Absolute URL on our own origin. */
export function selfUrl(path: string): string {
  return config.publicOrigin + (path.startsWith('/') ? path : `/${path}`);
}
