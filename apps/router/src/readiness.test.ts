import { spawn, type ChildProcess } from "node:child_process";
import { createHmac } from "node:crypto";
import { once } from "node:events";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";
import { loadHqConfig, ProjectStore, type ProjectState } from "@slack-agent-hq/protocol";

const root = fileURLToPath(new URL("../../..", import.meta.url));
const channel = "CQUALIFY";
const ops = "UOPERATOR";
const signingSecret = "fixture-signing-secret";
const jobsSecret = "fixture-jobs-secret";
const goal = "Write one receipt line with three pipe-separated fields and a trailing newline";
const plan = "Use title, quantity, and status. Test that exactly three fields are emitted.";
const peerUsers = {
  chatgpt: "UCHATGPT",
  codex: "UCODEX",
  cursor: "UCURSOR",
  claude: "UCLAUDE",
};

type SlackPost = { channel: string; thread_ts?: string; text: string; blocks?: string; metadata?: string };
type RouterPorts = { events: number; jobs: number };

function listen(server: Server) {
  server.listen(0, "127.0.0.1");
  return once(server, "listening");
}

function serverUrl(server: Server) {
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}

function routerProcess(env: NodeJS.ProcessEnv) {
  const script = `
    import { once } from "node:events";
    import { startRouter } from "./apps/router/src/index.ts";
    const { app, events, http, store } = await startRouter({
      slackApiUrl: process.env.REVOLVER_FIXTURE_SLACK_API, retryConfig: { retries: 0 },
    });
    if (!http.listening) await once(http, "listening");
    process.send({ events: events.address().port, jobs: http.address().port });
    process.on("message", async () => {
      await app.stop();
      await new Promise((resolve) => http.close(resolve));
      store.close();
      process.disconnect();
    });
  `;
  return spawn(process.execPath, ["--import", "tsx", "--input-type=module", "-e", script], {
    cwd: root, env, stdio: ["ignore", "pipe", "pipe", "ipc"],
  });
}

it.each(["first deployment", "clean repeat"])("qualifies a Slack project through review and recovery on %s", async (run) => {
  const workspace = mkdtempSync(join(tmpdir(), "revolver-readiness-"));
  const config = loadHqConfig(root);
  for (const agent of config.agents) {
    if (agent.handle in peerUsers) agent.slack_user_id = peerUsers[agent.handle as keyof typeof peerUsers];
  }
  config.loops.ideate.max_retries_per_wave = 2;
  writeFileSync(join(workspace, "agents.yaml"), JSON.stringify({ agents: config.agents }));
  writeFileSync(join(workspace, "domains.yaml"), JSON.stringify({ domains: config.domains }));
  writeFileSync(join(workspace, "loops.yaml"), JSON.stringify(config.loops));
  writeFileSync(join(workspace, "integrations.yaml"), JSON.stringify({ integrations: [] }));

  const posts: SlackPost[] = [];
  const commandReplies: string[] = [];
  const transcript: string[] = [];
  let router: ChildProcess | undefined;
  let ports!: RouterPorts;
  let unavailable = false;
  const slack = createServer(async (request, response) => {
    const chunks: Buffer[] = [];
    for await (const chunk of request) chunks.push(Buffer.from(chunk));
    const raw = Buffer.concat(chunks).toString();
    if (request.url === "/slash-response") {
      commandReplies.push(JSON.parse(raw).text);
      response.writeHead(200);
      response.end("ok");
      return;
    }
    const body = Object.fromEntries(new URLSearchParams(raw));
    const json = (value: unknown) => {
      response.writeHead(200, { "content-type": "application/json" });
      response.end(JSON.stringify(value));
    };
    switch (request.url) {
      case "/api/auth.test":
        json({ ok: true, team_id: "TQUALIFY", user_id: "UROUTER", bot_id: "BROUTER" });
        return;
      case "/api/conversations.list":
        json({ ok: true, channels: [{ id: channel, name: "ideate" }] });
        return;
      case "/api/chat.postMessage": {
        const post = body as SlackPost;
        if (unavailable && post.text.includes("<@UCURSOR> your turn")) {
          json({ ok: false, error: "agent_unavailable" });
          return;
        }
        posts.push(post);
        json({ ok: true, channel: post.channel, ts: `1820000100.${String(posts.length).padStart(6, "0")}` });
        return;
      }
      default:
        json({ ok: false, error: `unexpected_fixture_method:${request.url}` });
    }
  });

  const dbPath = join(workspace, "project.sqlite");
  let store: ProjectStore | undefined;
  const start = async () => {
    router = routerProcess({
      ...process.env,
      CONFIG_DIR: workspace,
      PROJECT_DB_PATH: dbPath,
      MEMORY_ROOT: join(workspace, "memory"),
      SLACK_BOT_TOKEN: "xoxb-fixture",
      SLACK_SIGNING_SECRET: signingSecret,
      SLACK_APP_TOKEN: "",
      SLACK_BOT_ID: "BROUTER",
      SLACK_ROUTER_CHANNEL_IDS: channel,
      SLACK_ROUTER_OPERATOR_IDS: ops,
      AGENT_ROUTER_JOBS_SECRET: jobsSecret,
      REVOLVER_FIXTURE_SLACK_API: `${serverUrl(slack)}/api/`,
      ROUTER_BIND_HOST: "127.0.0.1",
      SLACK_EVENTS_PORT: "0",
      PORT: "0",
    });
    const child = router;
    child.stdout!.on("data", (data) => transcript.push(String(data)));
    child.stderr!.on("data", (data) => transcript.push(String(data)));
    const [message] = await Promise.race([
      once(child, "message"),
      once(child, "exit").then(() => { throw new Error(transcript.join("")); }),
    ]);
    ports = message as RouterPorts;
    store ??= new ProjectStore(dbPath);
  };
  const stop = async () => {
    if (!router || router.exitCode !== null || router.signalCode !== null) return;
    const exit = once(router, "exit");
    router.send("stop");
    expect(await exit).toEqual([0, null]);
  };
  const parentTs = "1820000000.100000";
  let eventIndex = 0;
  const message = (text: string, opts: { user?: string; bot?: string; thread?: string; dest?: string; ts?: string } = {}) => {
    eventIndex++;
    return {
      type: "event_callback",
      team_id: "TQUALIFY",
      api_app_id: "AQUALIFY",
      event_id: `EvQualification${eventIndex}`,
      event_time: 1820000000,
      event: {
        type: "message", channel: opts.dest ?? channel, channel_type: "channel",
        text, ts: opts.ts ?? `1820000001.${String(eventIndex).padStart(6, "0")}`,
        thread_ts: opts.thread,
        user: opts.user ?? ops, bot_id: opts.bot, subtype: opts.bot ? "bot_message" : undefined,
      },
    };
  };
  const send = async (event: ReturnType<typeof message>, retry = false, valid = true) => {
    const timestamp = String(Math.floor(Date.now() / 1000));
    const body = JSON.stringify(event);
    const signature = createHmac("sha256", signingSecret).update(`v0:${timestamp}:${body}`).digest("hex");
    const response = await fetch(`http://127.0.0.1:${ports.events}/slack/events`, {
      method: "POST", body,
      headers: {
        "content-type": "application/json", "x-slack-request-timestamp": timestamp,
        "x-slack-signature": valid ? `v0=${signature}` : "v0=invalid",
        ...(retry ? { "x-slack-retry-num": "1", "x-slack-retry-reason": "http_timeout" } : {}),
      },
    });
    expect(response.status).toBe(valid ? 200 : 401);
    await response.text();
  };
  const agent = (handle: keyof typeof peerUsers, text: string, thread = parentTs) =>
    message(text, { user: peerUsers[handle], bot: `B${handle.toUpperCase()}`, thread });
  const waitPost = (text: string, after = 0) => expect.poll(() =>
    posts.slice(after).find((post) => post.text.includes(text)),
  ).toBeDefined();
  const job = async (id: string, status: "failed" | "succeeded", project: ProjectState, url?: string, secret = jobsSecret) => {
    const response = await fetch(`http://127.0.0.1:${ports.jobs}/hooks/jobs`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-agent-router-secret": secret },
      body: JSON.stringify({ job_id: id, project_id: project.project_id, peer: "cursor", runtime: "receipt-fixture", status, url }),
    });
    return { status: response.status, body: await response.json() };
  };

  try {
    await listen(slack);
    await start();
    const kickoff = message(goal, { ts: parentTs });
    await send(kickoff, false, false);
    await send(message(goal, { dest: "CUNAPPROVED" }));
    expect(posts).toHaveLength(0);
    expect(store!.listOpen()).toHaveLength(0);
    await Promise.all([send(kickoff), send(kickoff, true)]);
    await waitPost("<@UCHATGPT> you are first");
    const [project] = store!.listOpen();
    expect(project).toMatchObject({ channel_id: channel, thread_ts: parentTs, phase: "chatgpt_plan", next_agent: "chatgpt" });
    expect(posts).toHaveLength(1);
    expect(posts[0]?.text).toContain(goal);
    expect(posts[0]?.blocks).toContain("<@UCHATGPT> you are first");
    expect(JSON.parse(posts[0]!.metadata!).event_payload.project_id).toBe(project!.project_id);

    const log = (role: string, revision: number, body: string) =>
      writeFileSync(join(project!.log_dir!, `${role}-${revision}.md`), body);
    const original = project!;
    log("chatgpt", 1, plan);
    const handoff = agent("chatgpt", "NEXT: @Codex");
    await send(handoff);
    await waitPost("<@UCODEX> your turn");
    expect(posts.at(-1)?.text).toContain(plan);
    expect(store!.getById(original.project_id)?.phase).toBe("codex_prd");

    await stop();
    await start();
    await send(kickoff, true);
    await send(handoff, true);
    const countBeforeInspect = posts.length;
    for (const [command, text] of [["/job", "ar-observer cursor fixture succeeded"], ["/budget", "bump 100"], ["/spend", "5 fixture test"], ["/ack", "design"]]) {
      const body = new URLSearchParams({
        command, text, team_id: "TQUALIFY", api_app_id: "AQUALIFY", user_id: "UOBSERVER",
        channel_id: channel, thread_ts: parentTs, response_url: serverUrl(slack) + "/slash-response",
        trigger_id: "qualification",
      }).toString();
      const ts = String(Math.floor(Date.now() / 1000));
      const signature = createHmac("sha256", signingSecret).update(`v0:${ts}:${body}`).digest("hex");
      const reply = await fetch(`http://127.0.0.1:${ports.events}/slack/events`, {
        method: "POST", body, headers: { "content-type": "application/x-www-form-urlencoded", "x-slack-request-timestamp": ts, "x-slack-signature": `v0=${signature}` },
      });
      expect(reply.status).toBe(200);
    }
    await expect.poll(() => commandReplies.filter(text => text.includes("configured operator")).length).toBe(4);
    expect(store!.getJob("ar-observer")).toBeNull();
    await send(message("Job ar-unknown555 https://fixture.example.test/unassigned", { user: "UOBSERVER", thread: parentTs }));
    await send(message("ROUTER: status", { thread: parentTs }));
    await waitPost("outstanding @codex", countBeforeInspect);
    expect(store!.getJob("ar-unknown555")).toBeNull();
    expect(posts.filter((post) => post.text.includes("<@UCODEX> your turn"))).toHaveLength(1);
    expect(readFileSync(join(original.log_dir!, "slack-thread.jsonl"), "utf8").match(/NEXT: @Codex/g)).toHaveLength(1);

    log("codex", 1, "Approved receipt field order and line ending.");
    writeFileSync(original.prd_path!, plan);
    unavailable = true;
    await send(agent("codex", "NEXT: @Cursor"));
    await expect.poll(() => store!.getById(original.project_id)?.storm_locked).toBe(true);
    expect(store!.getById(original.project_id)?.next_agent).toBe("cursor");
    unavailable = false;
    await send(message("ROUTER: resume", { thread: parentTs }));
    await waitPost("<@UCURSOR> your turn");
    expect(posts.at(-1)?.text).toContain(plan);

    expect((await job("ar-denied", "failed", original, undefined, "bad")).status).toBe(401);
    const retriesFrom = posts.length;
    for (let attempt = 1; attempt <= 3; attempt++) {
      expect((await job(`ar-unavailable-${attempt}`, "failed", original)).body)
        .toMatchObject({ applied: true, retries: attempt, blocked: attempt === 3 });
    }
    expect((await job("ar-unavailable-3", "failed", original)).body).toMatchObject({ applied: false, retries: 3, blocked: true });
    expect(posts.slice(retriesFrom).filter((post) => post.text.includes("Phase blocked"))).toHaveLength(1);
    await send(message("ROUTER: resume", { thread: parentTs, user: "UUNAUTHORIZED" }));
    const beforeRestore = posts.length;
    await send(message("ROUTER: status", { thread: parentTs }));
    await waitPost("handoff/blocked", beforeRestore);
    expect(posts).toHaveLength(beforeRestore + 1);
    const beforeResume = posts.length;
    await send(message("ROUTER: resume", { thread: parentTs }));
    await waitPost("<@UCURSOR> your turn", beforeResume);
    expect(store!.getById(original.project_id)).toMatchObject({ phase: "build", wave_retries: 0, storm_locked: false });

    const artifacts = new Map<string, string>();
    const buildAndSubmit = async (revision: number, artifact: string) => {
      const id = `ar-receipt-${revision}`;
      const target = join(workspace, `receipt-v${revision}.txt`);
      writeFileSync(target, artifact);
      artifacts.set(id, target);
      const url = `https://fixture.example.test/receipt-v${revision}.txt`;
      log("cursor", revision, `Receipt artifact ${url} for job ${id}`);
      expect((await job(id, "succeeded", original, url)).body).toMatchObject({ applied: true });
      const index = posts.length;
      await send(agent("cursor", "NEXT: @Claude"));
      await waitPost("<@UCLAUDE> your turn", index);
      expect(posts.at(-1)?.text).toContain(goal);
      expect(posts.at(-1)?.text).toContain(url);
      expect(posts.at(-1)?.text).toContain(id);
      expect(posts.at(-1)?.blocks).toContain(url);
      expect(posts.at(-1)?.blocks).toContain("<@UCLAUDE> your turn");
      return id;
    };
    const first = await buildAndSubmit(1, "receipt|3\n");
    expect(readFileSync(artifacts.get(first)!, "utf8").trim().split("|")).toHaveLength(2);
    await send(message(`REVIEW: accept ${first} Spoofed acceptance`, { thread: parentTs }));
    const beforeRevision = posts.length;
    const revise = agent("claude", `REVIEW: revise ${first} Add the third status field.`);
    log("claude", 1, "First receipt contains only two fields.");
    await send(revise);
    await waitPost("Latest review: revise", beforeRevision);
    expect(posts.at(-1)?.text).toContain("Add the third status field.");
    await stop();
    await start();
    await send(revise, true);
    const second = await buildAndSubmit(2, "receipt|3|ready\n");
    expect(readFileSync(artifacts.get(second)!, "utf8")).toBe("receipt|3|ready\n");
    const accept = agent("claude", `REVIEW: accept ${second} Three fields and final newline verified.`);
    log("claude", 2, "Verified receipt against the original field and newline contract.");
    await Promise.all([send(accept), send(accept, true)]);
    await waitPost(`job \`${second}\` · <https://fixture.example.test/receipt-v2.txt|artifact>`);
    expect(store!.listReviews(original.project_id)).toEqual([
      expect.objectContaining({ decision: "revise", job_id: first, reviewer: peerUsers.claude }),
      expect.objectContaining({ decision: "accept", job_id: second, reviewer: peerUsers.claude }),
    ]);
    await send(message(run === "first deployment" ? "ROUTER: done" : "ROUTER: stop", { thread: parentTs }));
    await waitPost(run === "first deployment" ? "after definition-of-done checks" : "Stopped dispatch");
    const beforeClosed = posts.length;
    await send(agent("claude", "NEXT: @Cursor"));
    await send(message("ROUTER: status", { thread: parentTs }));
    await waitPost("done/done", beforeClosed);
    expect(posts).toHaveLength(beforeClosed + 1);
    expect(store!.getById(original.project_id)?.status).toBe("done");
    expect(store!.listOpen()).toHaveLength(0);
    expect(posts.every((post) => post.thread_ts === parentTs && post.channel === channel)).toBe(true);
    expect(posts.filter((post) => post.text.startsWith("Accepted "))).toHaveLength(1);
    expect(transcript.join("")).toContain(`"event_id":"${kickoff.event_id}","project_id":"${original.project_id}"`);
    expect(transcript.join("")).toContain("router_dispatch_failed");
    console.log(`${run}: channel=${channel} thread=${parentTs} project=${original.project_id} accepted=${second}`);
  } finally {
    if (router?.exitCode === null && router.signalCode === null) {
      const exit = once(router, "exit");
      router.kill();
      await exit;
    }
    store?.close();
    slack.close();
    rmSync(workspace, { recursive: true, force: true });
  }
}, 45_000);
