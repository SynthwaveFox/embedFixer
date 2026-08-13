import { bestProgressiveMp4, ytdlpInfo, YtdlpError, type YtdlpInfo } from '../lib/ytdlp.js';
import { type Media, type Post, type Resolver, ResolveError, type ResolveTarget } from '../types.js';

/**
 * Instagram's CDN signs its media URLs, expires them within hours and rejects
 * requests whose Referer is not instagram.com — so every asset must be served
 * back through our own /media proxy rather than handed to Discord directly.
 */
const NEEDS_PROXY = true;

function mediaFromEntry(entry: YtdlpInfo): Media | undefined {
  const format = bestProgressiveMp4(entry);
  if (format) {
    return {
      kind: 'video',
      url: format.url,
      width: format.width ?? entry.width ?? 1080,
      height: format.height ?? entry.height ?? 1920,
      durationMs: entry.duration ? Math.round(entry.duration * 1000) : undefined,
      thumbnailUrl: entry.thumbnail,
      needsProxy: NEEDS_PROXY,
    };
  }
  // A carousel slide with no video is a still image; yt-dlp exposes it as the
  // thumbnail. Better to show the picture than to drop the slide entirely.
  if (entry.thumbnail) {
    return {
      kind: 'photo',
      url: entry.thumbnail,
      width: entry.width ?? 1080,
      height: entry.height ?? 1080,
      needsProxy: NEEDS_PROXY,
    };
  }
  return undefined;
}

/** yt-dlp puts the caption in `description`, falling back to a generated title. */
function captionOf(info: YtdlpInfo): string {
  const description = info.description?.trim();
  if (description) return description;
  const title = info.title?.trim();
  // yt-dlp synthesises titles like "Video by someuser" when there is no caption.
  if (title && !/^(video|photo) by /i.test(title)) return title;
  return '';
}

function explainFailure(err: unknown): ResolveError {
  const stderr = err instanceof YtdlpError ? (err.stderr ?? '') : String(err);

  if (/login required|requires? login|rate-limit reached/i.test(stderr)) {
    return new ResolveError(
      'Instagram wants a login for this one',
      403,
      'Anonymous extraction was refused. A session cookie would get past this.',
    );
  }
  // Instagram returns an empty media response both for posts that do not exist
  // and for requests it has decided not to serve, so do not claim to know which.
  if (/empty media response/i.test(stderr)) {
    return new ResolveError(
      'Instagram returned nothing for that post',
      404,
      'The post may not exist, or Instagram declined to serve it anonymously.',
    );
  }
  if (/private|not available|unavailable|no video/i.test(stderr)) {
    return new ResolveError(
      'Post unavailable',
      404,
      'It may be private, deleted, or age-restricted.',
    );
  }
  if (/timed out|timeout/i.test(stderr)) {
    return new ResolveError('Instagram timed out', 504);
  }
  return new ResolveError('Could not read that Instagram post', 502, stderr.slice(0, 300));
}

export const instagramResolver: Resolver = {
  platform: 'instagram',

  async resolve(target: ResolveTarget): Promise<Post> {
    const kind = target.params.kind === 'p' ? 'p' : 'reel';
    const canonicalUrl =
      target.params.share === '1'
        ? target.canonicalUrl
        : `https://www.instagram.com/${kind}/${target.id}/`;

    let info: YtdlpInfo;
    try {
      info = await ytdlpInfo(canonicalUrl);
    } catch (err) {
      throw explainFailure(err);
    }

    // Carousels come back as a playlist; single posts as one video object.
    const entries = info.entries?.length ? info.entries : [info];
    const media = entries
      .map(mediaFromEntry)
      .filter((m): m is Media => m !== undefined);

    if (media.length === 0) {
      throw new ResolveError('No media found on that post', 404);
    }

    // On Instagram yt-dlp reports the @username as `channel` and the display
    // name as `uploader` — the reverse of what the field names suggest.
    // `uploader_id` is a numeric account id and is never the handle.
    const handle = info.channel ?? info.uploader ?? 'instagram';
    const displayName = info.uploader ?? info.channel ?? handle;

    return {
      platform: 'instagram',
      id: target.id,
      canonicalUrl: info.webpage_url ?? canonicalUrl,
      text: captionOf(info),
      author: {
        name: displayName,
        handle,
        url: info.uploader_url ?? `https://www.instagram.com/${handle}/`,
      },
      createdAt: info.timestamp ? new Date(info.timestamp * 1000).toISOString() : undefined,
      media,
      stats: {
        likes: info.like_count,
        replies: info.comment_count,
        views: info.view_count,
      },
      nsfw: (info.age_limit ?? 0) > 0,
      themeColor: '#e1306c',
    };
  },
};
