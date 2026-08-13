/**
 * Crawlers that read OpenGraph tags instead of rendering the page.
 * Anything matching gets the meta-tag page; everything else gets a 302 to the
 * original post, so a human clicking the link in Discord lands on the real site.
 */
const CRAWLER_PATTERNS = [
  /discordbot/i,
  /telegrambot/i,
  /twitterbot/i,
  /slackbot/i,
  /slack-imgproxy/i,
  /whatsapp/i,
  /facebookexternalhit/i,
  /redditbot/i,
  /bsky/i,
  /revoltchat/i,
  /guildedbot/i,
  /iframely/i,
  /embedly/i,
  /skypeuripreview/i,
  /vkshare/i,
  /mattermost/i,
  /synapse/i,
  /element/i,
  /googlebot/i,
  /bingbot/i,
  /pinterest/i,
  /linkedinbot/i,
  /^curl\//i,
  /^wget\//i,
];

export function isCrawler(userAgent: string | undefined | null): boolean {
  if (!userAgent) return true; // No UA at all is almost always a bot.
  return CRAWLER_PATTERNS.some((re) => re.test(userAgent));
}

export function isDiscord(userAgent: string | undefined | null): boolean {
  return !!userAgent && /discordbot/i.test(userAgent);
}
