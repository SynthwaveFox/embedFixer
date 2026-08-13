export type Platform = 'twitter' | 'reddit' | 'instagram';

export interface MediaVideo {
  kind: 'video' | 'gif';
  /** Direct, Discord-playable MP4. Must be H.264/AAC with a real content-type. */
  url: string;
  width: number;
  height: number;
  durationMs?: number;
  /** Poster frame. */
  thumbnailUrl?: string;
  /**
   * True when `url` points at a CDN that is signed, short-lived or refuses
   * hotlinking — meaning we must serve it through our own /media proxy.
   */
  needsProxy?: boolean;
}

export interface MediaPhoto {
  kind: 'photo';
  url: string;
  width: number;
  height: number;
  needsProxy?: boolean;
}

export type Media = MediaVideo | MediaPhoto;

/** Platform-agnostic shape every resolver produces. */
export interface Post {
  platform: Platform;
  /** Canonical URL on the original site — where humans get redirected. */
  canonicalUrl: string;
  id: string;
  text: string;
  author: {
    name: string;
    handle: string;
    url?: string;
    avatarUrl?: string;
  };
  createdAt?: string;
  media: Media[];
  stats?: {
    likes?: number;
    replies?: number;
    reposts?: number;
    views?: number;
  };
  nsfw?: boolean;
  /** Accent colour for the Discord embed bar. */
  themeColor?: string;
}

export interface ResolveTarget {
  platform: Platform;
  id: string;
  /** Everything the resolver needs beyond the id (subreddit, handle, ...). */
  params: Record<string, string>;
  canonicalUrl: string;
}

export interface Resolver {
  platform: Platform;
  resolve(target: ResolveTarget): Promise<Post>;
}

/** A resolver failure we can explain to the user rather than a 500. */
export class ResolveError extends Error {
  constructor(
    message: string,
    readonly status: number = 502,
    readonly detail?: string,
  ) {
    super(message);
    this.name = 'ResolveError';
  }
}
