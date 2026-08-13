import { fetchJson } from '../lib/fetch.js';
import { type Media, type Post, type Resolver, ResolveError, type ResolveTarget } from '../types.js';

/**
 * The syndication endpoint that powers Twitter's own embed widget. No auth, no
 * cookies, no guest token — it just needs a token derived from the tweet id.
 * This is the same door fxtwitter/react-tweet use.
 */
function syndicationToken(id: string): string {
  return ((Number(id) / 1e6) * Math.PI).toString(6 ** 2).replace(/(0+|\.)/g, '');
}

interface SynVariant {
  bitrate?: number;
  content_type: string;
  url: string;
}

interface SynMedia {
  type: 'photo' | 'video' | 'animated_gif';
  media_url_https: string;
  url?: string;
  original_info?: { width: number; height: number };
  video_info?: {
    aspect_ratio?: [number, number];
    duration_millis?: number;
    variants: SynVariant[];
  };
}

interface SynTweet {
  __typename?: string;
  tombstone?: { text?: { text?: string } };
  id_str?: string;
  text?: string;
  created_at?: string;
  favorite_count?: number;
  conversation_count?: number;
  possibly_sensitive?: boolean;
  mediaDetails?: SynMedia[];
  photos?: Array<{ url: string; width: number; height: number }>;
  video?: { variants?: SynVariant[]; aspectRatio?: [number, number]; durationMs?: number; poster?: string };
  entities?: { urls?: Array<{ url: string; expanded_url: string; display_url: string }> };
  note_tweet?: { note_tweet_results?: { result?: { text?: string } } };
  user?: {
    name?: string;
    screen_name?: string;
    profile_image_url_https?: string;
  };
}

/** Highest-bitrate progressive MP4. HLS variants are useless to Discord. */
function bestMp4(variants: SynVariant[]): SynVariant | undefined {
  return variants
    .filter((v) => v.content_type === 'video/mp4')
    .sort((a, b) => (b.bitrate ?? 0) - (a.bitrate ?? 0))[0];
}

function dimsFrom(media: SynMedia): { width: number; height: number } {
  if (media.original_info?.width && media.original_info.height) {
    return { width: media.original_info.width, height: media.original_info.height };
  }
  const ratio = media.video_info?.aspect_ratio;
  if (ratio && ratio[0] > 0 && ratio[1] > 0) {
    // Normalise to a sane pixel size that keeps the aspect ratio Discord needs.
    const scale = 720 / Math.min(ratio[0], ratio[1]);
    return { width: Math.round(ratio[0] * scale), height: Math.round(ratio[1] * scale) };
  }
  return { width: 1280, height: 720 };
}

/**
 * Twitter appends a t.co link for the tweet's own media to the text. It is
 * noise inside a Discord embed, so drop it and expand any other shortened link.
 */
function cleanText(tweet: SynTweet): string {
  let text = tweet.note_tweet?.note_tweet_results?.result?.text ?? tweet.text ?? '';
  for (const media of tweet.mediaDetails ?? []) {
    if (media.url) text = text.replaceAll(media.url, '');
  }
  for (const link of tweet.entities?.urls ?? []) {
    if (link.expanded_url) text = text.replaceAll(link.url, link.expanded_url);
  }
  return text.trim();
}

export const twitterResolver: Resolver = {
  platform: 'twitter',

  async resolve(target: ResolveTarget): Promise<Post> {
    const id = target.id;
    const url =
      `https://cdn.syndication.twimg.com/tweet-result?id=${encodeURIComponent(id)}` +
      `&lang=en&token=${syndicationToken(id)}`;

    let tweet: SynTweet;
    try {
      tweet = await fetchJson<SynTweet>(url, {
        headers: { Accept: 'application/json' },
        timeoutMs: 7000,
      });
    } catch (err) {
      throw new ResolveError('Could not reach X', 502, String(err));
    }

    if (tweet.__typename === 'TweetTombstone' || tweet.tombstone) {
      throw new ResolveError(
        'Tweet unavailable',
        404,
        tweet.tombstone?.text?.text ?? 'It may be deleted, private, or age-restricted.',
      );
    }
    if (!tweet.id_str && !tweet.text && !tweet.mediaDetails) {
      throw new ResolveError('Tweet not found', 404);
    }

    const media: Media[] = [];
    for (const m of tweet.mediaDetails ?? []) {
      const { width, height } = dimsFrom(m);
      if (m.type === 'photo') {
        media.push({ kind: 'photo', url: m.media_url_https, width, height });
        continue;
      }
      const variant = bestMp4(m.video_info?.variants ?? []);
      if (!variant) continue;
      media.push({
        kind: m.type === 'animated_gif' ? 'gif' : 'video',
        // video.twimg.com is unsigned and hotlinkable — no proxy needed, no bandwidth cost.
        url: variant.url,
        width,
        height,
        durationMs: m.video_info?.duration_millis,
        thumbnailUrl: m.media_url_https,
      });
    }

    const handle = tweet.user?.screen_name ?? target.params.handle ?? 'i';

    return {
      platform: 'twitter',
      id,
      canonicalUrl: `https://x.com/${handle}/status/${id}`,
      text: cleanText(tweet),
      author: {
        name: tweet.user?.name ?? handle,
        handle,
        url: `https://x.com/${handle}`,
        avatarUrl: tweet.user?.profile_image_url_https,
      },
      createdAt: tweet.created_at,
      media,
      stats: {
        likes: tweet.favorite_count,
        replies: tweet.conversation_count,
      },
      nsfw: tweet.possibly_sensitive,
      themeColor: '#000000',
    };
  },
};
