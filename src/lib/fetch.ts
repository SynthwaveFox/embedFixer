import { ProxyAgent, type Dispatcher } from 'undici';
import { config } from '../config.js';

let agent: Dispatcher | undefined;
if (config.outboundProxy) {
  agent = new ProxyAgent(config.outboundProxy);
}

export const DESKTOP_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

export interface FetchOptions {
  headers?: Record<string, string>;
  timeoutMs?: number;
  method?: string;
  body?: string;
  /** Instagram/Reddit sometimes answer differently to datacenter IPs; allow bypass. */
  noProxy?: boolean;
  redirect?: 'follow' | 'manual' | 'error';
}

/**
 * Outbound fetch with a timeout, a browser UA and optional egress proxy.
 * Every platform call goes through here so proxy/UA policy lives in one place.
 */
export async function httpFetch(url: string, opts: FetchOptions = {}): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), opts.timeoutMs ?? 8000);
  try {
    return await fetch(url, {
      method: opts.method ?? 'GET',
      headers: { 'User-Agent': DESKTOP_UA, ...opts.headers },
      body: opts.body,
      signal: controller.signal,
      redirect: opts.redirect ?? 'follow',
      // @ts-expect-error -- undici-specific, ignored by the types on global fetch
      dispatcher: opts.noProxy ? undefined : agent,
    });
  } finally {
    clearTimeout(timer);
  }
}

export async function fetchJson<T = unknown>(url: string, opts: FetchOptions = {}): Promise<T> {
  const res = await httpFetch(url, opts);
  if (!res.ok) {
    throw new Error(`GET ${url} -> HTTP ${res.status}`);
  }
  return (await res.json()) as T;
}

export async function fetchText(url: string, opts: FetchOptions = {}): Promise<string> {
  const res = await httpFetch(url, opts);
  if (!res.ok) {
    throw new Error(`GET ${url} -> HTTP ${res.status}`);
  }
  return await res.text();
}
