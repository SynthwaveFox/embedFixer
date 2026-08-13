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
/** Collapse concurrent requests for the same post into a single upstream call. */
const inflight = new Map<string, Promise<Post>>();

export async function resolvePost(target: ResolveTarget): Promise<Post> {
  const key = `${target.platform}:${target.id}`;

  const cached = postCache.get(key);
  if (cached) return cached;

  const pending = inflight.get(key);
  if (pending) return pending;

  const promise = resolvers[target.platform]
    .resolve(target)
    .then((post) => {
      postCache.set(key, post);
      return post;
    })
    .finally(() => {
      inflight.delete(key);
    });

  inflight.set(key, promise);
  return promise;
}

export function cacheStats() {
  return { posts: postCache.size, inflight: inflight.size };
}
