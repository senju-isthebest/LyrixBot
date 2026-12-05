const { safeRequest } = require('./safeFetch');
const { EmbedBuilder } = require('discord.js');
const { getAllEnabledRssFeeds, setRssFeedLastItem, isFeatureEnabled, recordRssFeedCheck } = require('./database');
const { COLOR_PRIMARY } = require('./config');
const { applyGuildBranding } = require('./guildBranding');

function extractTag(xml, tag) {
  const match = xml.match(new RegExp(`<${tag}[^>]*>([\\s\\S]*?)</${tag}>`, 'i'));
  if (!match) return null;
  return match[1]
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/<[^>]+>/g, '')
    .trim();
}

function extractLink(itemXml) {
  const hrefMatch = itemXml.match(/<link[^>]*href=["']([^"']+)["']/i);
  if (hrefMatch) return hrefMatch[1];
  const textMatch = itemXml.match(/<link[^>]*>([^<]+)<\/link>/i);
  return textMatch ? textMatch[1].trim() : null;
}

function parseFeedItems(xml) {
  const isAtom = xml.includes('<feed');
  const tag = isAtom ? 'entry' : 'item';
  const blocks = xml.match(new RegExp(`<${tag}[\\s\\S]*?</${tag}>`, 'gi')) || [];

  return blocks.map(block => ({
    guid: extractTag(block, 'id') || extractTag(block, 'guid') || extractLink(block) || extractTag(block, 'title'),
    title: extractTag(block, 'title') || 'بدون عنوان',
    link: extractLink(block),
    author: extractTag(block, 'author') || extractTag(block, 'dc:creator') || null,
  })).filter(item => item.guid);
}

async function checkSingleRssFeed(client, feed) {
  try {
    const res = await safeRequest(
      feed.feed_url,
      { headers: { 'User-Agent': 'LyrixBot RSS Relay' } },
      { maxBytes: 5 * 1024 * 1024, testAllowlistIps: ['127.0.0.1'] }
    );
    if (res.status < 200 || res.status >= 300) {
      const error = `HTTP ${res.status}`;
      recordRssFeedCheck(feed.id, { success: false, error });
      return { success: false, error };
    }
    const xml = res.buffer.toString('utf8');

    const items = parseFeedItems(xml);
    if (items.length === 0) {
      recordRssFeedCheck(feed.id, { success: true });
      return { success: true };
    }

    if (!feed.last_item_guid) {
      setRssFeedLastItem(feed.id, items[0].guid);
      recordRssFeedCheck(feed.id, { success: true });
      return { success: true };
    }

    const lastKnownIndex = items.findIndex(i => i.guid === feed.last_item_guid);
    const newItems = lastKnownIndex === -1 ? items.slice(0, 1) : items.slice(0, lastKnownIndex);

    if (client) {
      if (newItems.length > 0) {
        const guild = client.guilds.cache.get(feed.guild_id);
        const channel = guild?.channels.cache.get(feed.channel_id);

        if (channel) {
          for (const item of newItems.reverse()) { // الأقدم أولاً بالنشر
            const embed = new EmbedBuilder()
              .setColor(COLOR_PRIMARY)
              .setTitle(item.title.slice(0, 250))
              .setURL(item.link || null)
              .setFooter({ text: feed.label || 'RSS' })
              .setTimestamp();
            if (item.author) embed.setAuthor({ name: item.author });
            applyGuildBranding(embed, feed.guild_id, { fallbackColor: COLOR_PRIMARY, footer: feed.label || 'RSS' });

            await channel.send({ embeds: [embed] }).catch(() => {});
          }
        }
      }
      if (newItems.length > 0) setRssFeedLastItem(feed.id, items[0].guid);
    }

    recordRssFeedCheck(feed.id, { success: true });
    return { success: true };
  } catch (err) {
    console.error(`[RSSRelay:${feed.id}]`, err.message);
    recordRssFeedCheck(feed.id, { success: false, error: err.message });
    return { success: false, error: err.message };
  }
}

async function checkDueRssFeeds(client) {
  const feeds = getAllEnabledRssFeeds();
  if (feeds.length === 0) return;

  for (const feed of feeds) {
    if (!isFeatureEnabled(feed.guild_id, 'rss_relay')) continue;
    await checkSingleRssFeed(client, feed);
  }
}

module.exports = { checkDueRssFeeds, checkSingleRssFeed, parseFeedItems };
