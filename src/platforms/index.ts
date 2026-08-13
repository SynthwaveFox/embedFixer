import { TtlCache } from '../lib/cache.js';
import { type Platform, type Post, type Resolver, ResolveError, type ResolveTarget } from '../types.js';
import { instagramResolver } from './instagram.js';
import { twitterResolver } from './twitter.js';

const notImplemented = (platform: Platform): Resolver => ({
  platform,
  async resolve() {
    throw new ResolveError(`${platform} support is not wired up yet`, 501);
  },
});

const resolvers: Record<Platform, Resolver> = {
  twitter: twitterResolver,
  reddit: notImplemented('reddit'),
  instagram: instagramResolver,
};

const postCache = new TtlCache<Post>();

/**
 * Failures are cached too, briefly. Without this, a dead or bogus link spawns a
 * fresh yt-dlp on every single request — so anyone can pin the spawn semaphore
 * with a handful of junk URLs and starve real traffic. Kept short so a post
 * that was merely rate-limited recovers quickly.
 */
const failureCache = new TtlCache<ResolveError>(60_000);

/** Collapse concurrent requests for the same post into a single upstream call. */
const inflight = new Map<string, Promise<Post>>();

export async function resolvePost(target: ResolveTarget): Promise<Post> {
  const key = `${target.platform}:${target.id}`;

  const cached = postCache.get(key);
  if (cached) return cached;

  const failed = failureCache.get(key);
  if (failed) throw failed;

  const pending = inflight.get(key);
  if (pending) return pending;

  const promise = resolvers[target.platform]
    .resolve(target)
    .then((post) => {
      postCache.set(key, post);
      return post;
    })
    .catch((err: unknown) => {
      // Only remember failures we understand. An unexpected crash might be
      // transient and local to us, so it should not stick to the post.
      if (err instanceof ResolveError) failureCache.set(key, err);
      throw err;
    })
    .finally(() => {
      inflight.delete(key);
    });

  inflight.set(key, promise);
  return promise;
}

export function cacheStats() {
  return { posts: postCache.size, failures: failureCache.size, inflight: inflight.size };
}
