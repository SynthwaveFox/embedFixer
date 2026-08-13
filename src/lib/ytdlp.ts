import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { config } from '../config.js';

const execFileAsync = promisify(execFile);

/** Subset of yt-dlp's `--dump-single-json` output that we actually use. */
export interface YtdlpFormat {
  format_id?: string;
  url: string;
  ext?: string;
  vcodec?: string;
  acodec?: string;
  width?: number;
  height?: number;
  tbr?: number;
  filesize?: number;
  protocol?: string;
}

export interface YtdlpInfo {
  _type?: 'video' | 'playlist' | string;
  id?: string;
  title?: string;
  description?: string;
  uploader?: string;
  uploader_id?: string;
  uploader_url?: string;
  channel?: string;
  webpage_url?: string;
  thumbnail?: string;
  duration?: number;
  width?: number;
  height?: number;
  ext?: string;
  url?: string;
  vcodec?: string;
  acodec?: string;
  like_count?: number;
  comment_count?: number;
  view_count?: number;
  timestamp?: number;
  age_limit?: number;
  formats?: YtdlpFormat[];
  /** Populated when a -f selector is passed: the format yt-dlp actually chose. */
  requested_downloads?: YtdlpFormat[];
  entries?: YtdlpInfo[];
}

/**
 * Prefer a single progressive file that already carries audio, H.264 first.
 * Instagram also publishes VP9 DASH renditions with the audio split into a
 * separate track; those are useless to us since we hand Discord one URL and
 * do no muxing on this path.
 */
export const PROGRESSIVE_MP4 = 'b[ext=mp4][vcodec^=avc1]/b[ext=mp4]/b';

export class YtdlpError extends Error {
  constructor(message: string, readonly stderr?: string) {
    super(message);
    this.name = 'YtdlpError';
  }
}

let active = 0;
const waiting: Array<() => void> = [];

/**
 * Semaphore around process spawning. The service is public and every cache
 * miss forks a yt-dlp, so an unbounded spawn rate is the easiest way for a
 * stranger to take the box down.
 */
async function withSlot<T>(fn: () => Promise<T>): Promise<T> {
  if (active >= config.ytdlpConcurrency) {
    await new Promise<void>((resolve) => waiting.push(resolve));
  }
  active++;
  try {
    return await fn();
  } finally {
    active--;
    waiting.shift()?.();
  }
}

export function ytdlpLoad() {
  return { active, waiting: waiting.length };
}

/**
 * Ask yt-dlp to describe a URL without downloading anything.
 *
 * yt-dlp is the primary Instagram extractor rather than a fallback: it is
 * maintained against Instagram's changes, which a hand-rolled scraper is not.
 * The cost is a process spawn per cache miss, which the post cache absorbs.
 */
export async function ytdlpInfo(
  url: string,
  { timeoutMs = 20000, format = PROGRESSIVE_MP4 }: { timeoutMs?: number; format?: string } = {},
): Promise<YtdlpInfo> {
  const args = [
    '--dump-single-json',
    '--no-warnings',
    '--no-progress',
    '--ignore-config',
    '--no-playlist-reverse',
    '--socket-timeout',
    '10',
    '-f',
    format,
  ];

  if (config.ytdlpCookies) {
    args.push('--cookies', config.ytdlpCookies);
  }
  if (config.outboundProxy) {
    args.push('--proxy', config.outboundProxy);
  }
  args.push(url);

  return withSlot(async () => {
    try {
      const { stdout } = await execFileAsync(config.ytdlpPath, args, {
        timeout: timeoutMs,
        maxBuffer: 32 * 1024 * 1024,
        windowsHide: true,
      });
      return JSON.parse(stdout) as YtdlpInfo;
    } catch (err) {
      const e = err as { stderr?: string; message?: string; killed?: boolean };
      if (e.killed) throw new YtdlpError('yt-dlp timed out', e.stderr);
      throw new YtdlpError(e.message ?? 'yt-dlp failed', e.stderr);
    }
  });
}

/**
 * The playable file for an entry.
 *
 * Trust yt-dlp's own selection first. Instagram lists its progressive MP4s with
 * no codec metadata at all (format ids "1", "2", "3" with vcodec/acodec
 * undefined) while every codec-tagged format is a video-only DASH rendition —
 * so filtering on codec fields discards the only usable files. yt-dlp's
 * selector knows better; ours only runs when no -f was applied.
 */
export function bestProgressiveMp4(info: YtdlpInfo): YtdlpFormat | undefined {
  const chosen = info.requested_downloads?.[0];
  if (chosen?.url) return chosen;

  const formats = info.formats ?? [];
  const usable = formats.filter(
    (f) =>
      f.url &&
      f.vcodec !== 'none' &&
      f.acodec !== 'none' &&
      (f.ext === 'mp4' || f.protocol === 'https') &&
      f.protocol !== 'm3u8' &&
      f.protocol !== 'm3u8_native',
  );
  usable.sort((a, b) => (b.height ?? 0) - (a.height ?? 0) || (b.tbr ?? 0) - (a.tbr ?? 0));
  if (usable[0]) return usable[0];

  // Single-format responses put the URL on the root object instead.
  if (info.url && info.vcodec !== 'none') {
    return {
      url: info.url,
      ext: info.ext,
      width: info.width,
      height: info.height,
      vcodec: info.vcodec,
      acodec: info.acodec,
    };
  }
  return undefined;
}
