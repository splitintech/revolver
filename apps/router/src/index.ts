import type { AppOptions } from "@slack/bolt";
import { loadHqConfig, ProjectStore } from "@slack-agent-hq/protocol";
import { createRouterApp } from "./app.ts";
import { startHookServer } from "./http.ts";
import { slackGateway } from "./slack-gateway.ts";

export async function startRouter(clientOptions?: AppOptions["clientOptions"]) {
  const config = loadHqConfig();
  const store = new ProjectStore();
  const app = createRouterApp(config, store, clientOptions);
  const port = Number(process.env.PORT || 3000);
  const slack = slackGateway(app.client);
  const host = process.env.ROUTER_BIND_HOST || undefined;
  const events = process.env.SLACK_APP_TOKEN
    ? await app.start({ port: Number(process.env.SLACK_EVENTS_PORT || 3001) })
    : await app.start({ host, port: Number(process.env.SLACK_EVENTS_PORT || 3001) });
  const http = startHookServer({
    port,
    host,
    config,
    store,
    slack,
  });
  console.log(`@router listening (${process.env.SLACK_APP_TOKEN ? "socket mode" : "HTTP events"}) and HTTP jobs :${port}`);
  return { app, events, http, store };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  startRouter().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
