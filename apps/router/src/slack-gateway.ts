import type { ConversationsListResponse, WebClient } from "@slack/web-api";
import type { SlackGateway } from "./projects.ts";

const channelCaches = new WeakMap<WebClient, Map<string, string>>();

export function channelAllowed(channelId: string | undefined): boolean {
  const channels = (process.env.SLACK_ROUTER_CHANNEL_IDS ?? "").split(",").map((id) => id.trim()).filter(Boolean);
  return channels.length === 0 || Boolean(channelId && channels.includes(channelId));
}

function requireChannel(channelId: string): string {
  if (!channelAllowed(channelId)) throw new Error("Channel is outside the router allowlist");
  return channelId;
}

export function slackGateway(client: WebClient): SlackGateway {
  const channelCache = channelCaches.get(client) ?? new Map<string, string>();
  channelCaches.set(client, channelCache);
  return {
    async resolveChannelId(channelNameOrId) {
      if (/^[CG][A-Z0-9]+$/.test(channelNameOrId)) {
        return requireChannel(channelNameOrId);
      }
      const name = channelNameOrId.replace(/^#/, "").toLowerCase();
      const cached = channelCache.get(name);
      if (cached) return requireChannel(cached);
      let cursor: string | undefined;
      do {
        const page: ConversationsListResponse = await client.conversations.list({
          types: "public_channel,private_channel",
          exclude_archived: true,
          limit: 200,
          cursor,
        });
        for (const ch of page.channels ?? []) {
          if (ch.name && ch.id) channelCache.set(ch.name.toLowerCase(), ch.id);
        }
        cursor = page.response_metadata?.next_cursor || undefined;
      } while (cursor);
      const id = channelCache.get(name);
      if (!id) {
        throw new Error(
          `Channel #${name} not found. Create it (or run npm run bootstrap) and invite @router.`,
        );
      }
      return requireChannel(id);
    },
    async postMessage(args) {
      const result = await client.chat.postMessage({
        channel: requireChannel(args.channel),
        text: args.text,
        thread_ts: args.thread_ts,
        blocks: args.blocks as never,
        metadata: args.metadata as never,
      });
      if (!result.ts || !result.channel) {
        throw new Error("Slack chat.postMessage did not return ts/channel");
      }
      return { ts: result.ts, channel: result.channel };
    },
    async uploadFile(args) {
      const file = {
        channel_id: requireChannel(args.channel),
        filename: args.filename,
        file: args.data,
        title: args.title ?? args.filename,
      };
      await client.filesUploadV2(args.thread_ts ? { ...file, thread_ts: args.thread_ts } : file);
    },
  };
}
