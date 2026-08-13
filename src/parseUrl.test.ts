import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseTarget } from './lib/parseUrl.js';

const H = {
  x: 'x.embed.snfx.dev',
  ig: 'ig.embed.snfx.dev',
  r: 'r.embed.snfx.dev',
  bare: 'embed.snfx.dev',
};

test('twitter: subdomain swap', () => {
  const t = parseTarget(H.x, '/jack/status/20');
  assert.equal(t?.platform, 'twitter');
  assert.equal(t?.id, '20');
  assert.equal(t?.canonicalUrl, 'https://x.com/jack/status/20');
});

test('twitter: trailing /photo/1 and /video/1 are ignored', () => {
  assert.equal(parseTarget(H.x, '/jack/status/20/photo/1')?.id, '20');
  assert.equal(parseTarget(H.x, '/jack/status/20/video/1')?.id, '20');
});

test('twitter: /i/status form without a handle', () => {
  const t = parseTarget(H.x, '/i/status/1234567890');
  assert.equal(t?.platform, 'twitter');
  assert.equal(t?.id, '1234567890');
});

test('twitter: sniffed from a bare host with no hint', () => {
  const t = parseTarget(H.bare, '/SomeUser/status/999');
  assert.equal(t?.platform, 'twitter');
});

test('instagram: reel, post and tv all resolve', () => {
  assert.equal(parseTarget(H.ig, '/reel/Cxyz-123')?.id, 'Cxyz-123');
  assert.equal(parseTarget(H.ig, '/p/AbCdEf1')?.id, 'AbCdEf1');
  assert.equal(parseTarget(H.ig, '/tv/AbCdEf1')?.id, 'AbCdEf1');
  assert.equal(parseTarget(H.ig, '/reels/AbCdEf1')?.params.kind, 'reel');
});

test('instagram: username-prefixed reel link', () => {
  const t = parseTarget(H.ig, '/some.user/reel/AbCdEf1');
  assert.equal(t?.platform, 'instagram');
  assert.equal(t?.id, 'AbCdEf1');
});

test('reddit: full comments permalink', () => {
  const t = parseTarget(H.r, '/r/videos/comments/abc123/some_title_here/');
  assert.equal(t?.platform, 'reddit');
  assert.equal(t?.id, 'abc123');
  assert.equal(t?.params.subreddit, 'videos');
});

test('reddit: share link is flagged for redirect resolution', () => {
  const t = parseTarget(H.r, '/r/videos/s/AbCd12Ef34');
  assert.equal(t?.params.share, '1');
});

test('reddit path is not mistaken for a twitter handle', () => {
  const t = parseTarget(H.bare, '/r/videos/comments/abc123/title');
  assert.equal(t?.platform, 'reddit');
});

test('full URL pasted after the slash', () => {
  const t = parseTarget(H.bare, '/https://www.instagram.com/reel/AbCdEf1/');
  assert.equal(t?.platform, 'instagram');
  assert.equal(t?.id, 'AbCdEf1');
});

test('path prefix form', () => {
  assert.equal(parseTarget(H.bare, '/x/jack/status/20')?.platform, 'twitter');
  assert.equal(parseTarget(H.bare, '/ig/reel/AbCdEf1')?.platform, 'instagram');
});

test('query strings and fragments are stripped', () => {
  const t = parseTarget(H.ig, '/reel/AbCdEf1/?igshid=abc#foo');
  assert.equal(t?.id, 'AbCdEf1');
});

test('garbage returns undefined', () => {
  assert.equal(parseTarget(H.bare, '/favicon.ico'), undefined);
  assert.equal(parseTarget(H.bare, '/'), undefined);
});
