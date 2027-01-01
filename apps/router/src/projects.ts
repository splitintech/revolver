import { existsSync, readFileSync } from "node:fs";
import {
  appendSeenBy,
  buildMemoryPacket,
  buildStateBlocks,
  buildStateText,
  budgetCentsFor,
  assertDailyIdeateBudget,
  chatgptPacketReady,
  classifyLoopKinds,
  costClassFromKinds,
  cronsForKinds,
  definitionOfDone,
  domainForInput,
  estimateTokens,
  findAgent,
  gateIdeateHandoff,
  generateAuditMarkdown,
  generateAuditZip,
  guidanceFor,
  ideaFingerprint,
  instructionFor,
  listPromptIds,
  loadRenderedPrompt,
  logFilesForAgent,
  mentionMarkup,
  newProjectId,
  projectMetadata,
  promptIdForAgent,
  promptVars,
  seedMemory,
  type CostClass,
  type HqConfig,
  type LoopKind,
  type LoopPhase,
  type MemoryPacket,
  type ProjectState,
  type ProjectStore,
} from "@slack-agent-hq/protocol";

export type SlackGateway = {
  resolveChannelId(channelNameOrId: string): Promise<string>;
  postMessage(args: {
    channel: string;
    text: string;
    thread_ts?: string;
    blocks?: unknown[];
    metadata?: unknown;
  }): Promise<{ ts: string; channel: string }>;
  uploadFile?(args: {
    channel: string;
    thread_ts?: string;
    filename: string;
    data: Buffer;
    title?: string;
  }): Promise<void>;
};

export type OpenProjectInput = {
  domainInput: string;
  parent?: { channel: string; ts: string };
  eventId?: string;
  goal: string;
  config: HqConfig;
  store: ProjectStore;
  slack: SlackGateway;
  firstAgentOverride?: string;
  loopKinds?: LoopKind[];
  costClass?: CostClass;
};

const SLACK_SECTION_CAP = 2900;

function textBlocks(text: string): unknown[] {
  const blocks = [];
  let remaining = text;
  while (remaining.length > SLACK_SECTION_CAP) {
    const lineEnd = remaining.lastIndexOf("\n", SLACK_SECTION_CAP);
    const end = lineEnd >= SLACK_SECTION_CAP / 2 ? lineEnd + 1 : SLACK_SECTION_CAP;
    blocks.push({ type: "section", text: { type: "mrkdwn", text: remaining.slice(0, end) } });
    remaining = remaining.slice(end);
  }
  if (remaining.trim()) blocks.push({ type: "section", text: { type: "mrkdwn", text: remaining } });
  return blocks;
}

export function memoryPacketBlocks(packet: MemoryPacket): unknown[] {
  return [{ type: "divider" }, ...textBlocks(packet.text)];
}

function initialPhase(domainId: string, firstHandle: string): LoopPhase | null {
  if (domainId === "ideate") return "chatgpt_plan";
  const h = firstHandle.replace(/^@/, "").toLowerCase();
  if (h === "chatgpt") return "chatgpt_plan";
  if (h === "codex") return "codex_prd";
  if (h === "cursor") return "build";
  if (h === "claude") return "ui";
  return "ideate";
}

export async function openProjectThread(input: OpenProjectInput): Promise<ProjectState> {
  if (input.parent) {
    const existing = input.store.getByThread(input.parent.channel, input.parent.ts);
    if (existing) {
      if (input.eventId) input.store.claimSlackEvent(input.eventId);
      return existing;
    }
  }
  const domain = domainForInput(
    input.domainInput,
    input.config.domains,
    input.config.integrations,
  );
  if (!domain) {
    throw new Error(
      `Unknown domain "${input.domainInput}". Edit config/domains.yaml (copy from config/examples).`,
    );
  }

  const kinds =
    input.loopKinds ??
    (domain.id === "ideate" ? classifyLoopKinds(input.goal) : []);
  const costClass =
    input.costClass ??
    (domain.id === "ideate" ? costClassFromKinds(kinds, input.goal) : "standard");
  const budget =
    domain.id === "ideate"
      ? budgetCentsFor(costClass, input.config.loops.budgets)
      : budgetCentsFor("standard", input.config.loops.budgets);

  const firstHandle =
    domain.id === "ideate"
      ? input.config.loops.ideate.first_agent || "chatgpt"
      : (input.firstAgentOverride ?? domain.first_agent);
  const first = findAgent(firstHandle, input.config.agents);
  if (!first) {
    throw new Error(`Unknown first agent "${firstHandle}" in config/agents.yaml`);
  }

  if (domain.id === "ideate") {
    assertDailyIdeateBudget(input.store, input.config);
  }

  const channelName = domain.channel.replace(/^#/, "");
  const channelId = input.parent?.channel || await input.slack.resolveChannelId(channelName);
  const fingerprint = ideaFingerprint(input.goal, kinds.length ? kinds : ["generic"]);
  if (domain.id === "ideate" && input.config.loops.ideate.enabled) {
    const dup = input.store.findOpenDuplicate(
      fingerprint,
      input.config.loops.ideate.duplicate_window_hours,
      Date.now(),
      channelId,
    );
    if (dup) {
      if (input.eventId && !input.store.claimSlackEvent(input.eventId)) return dup;
      await input.slack.postMessage({
        channel: dup.channel_id,
        thread_ts: dup.thread_ts,
        text: `Attached duplicate idea (same fingerprint) to \`${dup.project_id}\`. Stay in this thread.\n*Goal:* ${input.goal}`,
      });
      return dup;
    }
  }

  const parent = input.parent ?? await input.slack.postMessage({
    channel: channelId,
    text: `Project: ${input.goal}`,
  });

  let state: ProjectState = {
    project_id: newProjectId(),
    domain: domain.id,
    goal: input.goal,
    status: "open",
    next_agent: first.handle,
    channel_id: parent.channel || channelId,
    thread_ts: parent.ts,
    created_at: new Date().toISOString(),
    loop_kinds: kinds,
    phase: initialPhase(domain.id, first.handle),
    cost_class: costClass,
    budget_usd_cents: budget,
    spent_usd_cents: 0,
    memory_path: null,
    log_dir: null,
    prd_path: null,
    updated_at: new Date().toISOString(),
    fingerprint,
    storm_locked: false,
    sla_nudge_count: 0,
    wave_retries: 0,
  };

  const seeded = seedMemory(state);
  state = {
    ...state,
    memory_path: seeded.memoryPath,
    log_dir: seeded.logDir,
    prd_path: seeded.prdPath,
  };

  input.store.transaction(() => {
    input.store.create(state);
    input.store.ensureLoopRuns(state.project_id, kinds, first.handle);
    input.store.ensureCronSubs(state.project_id, cronsForKinds(kinds, input.config, state.goal));
    if (input.eventId) input.store.claimSlackEvent(input.eventId);
  });
  const mention = mentionMarkup(first);
  const promptId = promptIdForAgent(first.handle);
  const briefing = instructionFor(first.handle, state, promptId);
  const loops = guidanceFor(kinds);
  const packet = buildMemoryPacket(state, input.store, {
    toAgent: first.handle,
    promptId,
  });
  const dispatch = `${mention} you are first. Work in this thread.\n\n${briefing}${loops ? `\n\n${loops}` : ""}`;
  appendSeenBy(state.memory_path, first.handle);
  await postDispatch(input.slack, input.store, state, {
    channel: state.channel_id,
    thread_ts: state.thread_ts,
    text: `${buildStateText(state)}\n\n${dispatch}\n\n${packet.text}`,
    blocks: [...buildStateBlocks(state), ...textBlocks(dispatch), ...memoryPacketBlocks(packet)],
    metadata: projectMetadata(state),
  });

  return state;
}

async function postDispatch(
  slack: SlackGateway,
  store: ProjectStore,
  project: ProjectState,
  message: Parameters<SlackGateway["postMessage"]>[0],
) {
  try {
    await slack.postMessage(message);
  } catch (error) {
    store.update(project.project_id, { storm_locked: true });
    console.error(JSON.stringify({
      event: "router_dispatch_failed",
      project_id: project.project_id,
      channel: project.channel_id,
      thread_ts: project.thread_ts,
      agent: project.next_agent,
    }));
    throw error;
  }
}

export async function handoffInThread(args: {
  channelId: string;
  threadTs: string;
  agentQuery: string;
  config: HqConfig;
  store: ProjectStore;
  slack: SlackGateway;
  via?: "next" | "handoff" | "reaction";
  fromAgent?: string;
  humanSlash?: boolean;
}): Promise<ProjectState> {
  const project =
    args.store.getByThread(args.channelId, args.threadTs) ??
    args.store.getByThread(args.channelId, args.threadTs.replace(/\.?0+$/, ""));
  if (!project) {
    throw new Error("No project thread here. Use /project to open one.");
  }
  if (project.status === "done") throw new Error(`Project ${project.project_id} is closed`);
  if (args.store.listReviews(project.project_id).some((review) => review.decision === "accept")) {
    throw new Error(`Project ${project.project_id} was accepted. Use ROUTER: done to close it.`);
  }
  const agent = findAgent(args.agentQuery, args.config.agents);
  if (!agent) {
    if (/^xai$/i.test(args.agentQuery.replace(/^@/, ""))) {
      throw new Error(
        "xAI is not a Slack member. Keep @Cursor as the visible owner and dispatch xAI from Cursor.",
      );
    }
    throw new Error(`Unknown agent "${args.agentQuery}". Fill config/agents.yaml.`);
  }

  const fromAgent = args.fromAgent ?? project.next_agent;
  const fromHasLog = Boolean(
    project.log_dir && logFilesForAgent(project.log_dir, fromAgent).length,
  );
  const packetReady = chatgptPacketReady(project.memory_path, project.log_dir);
  let prdHeavy = project.cost_class;
  if (project.prd_path && existsSync(project.prd_path)) {
    const tokens = estimateTokens(readFileSync(project.prd_path, "utf8"));
    if (tokens > (args.config.loops.ideate.prd_token_threshold || 8000)) prdHeavy = "heavy";
  }
  const gate = gateIdeateHandoff({
    project: { ...project, cost_class: prdHeavy },
    fromAgent,
    toAgent: agent.handle,
    via: args.via ?? "handoff",
    humanSlash: Boolean(args.humanSlash),
    fromAgentHasLog: fromHasLog,
    chatgptPacketReady: packetReady,
    requireChatgptThenCodex: args.config.loops.ideate.require_chatgpt_then_codex,
  });
  if (!gate.ok) {
    await args.slack.postMessage({
      channel: args.channelId,
      thread_ts: project.thread_ts,
      text: `Handoff blocked: ${gate.reason}`,
    });
    throw new Error(gate.reason);
  }

  const next = args.store.transaction(() => {
    const updated = args.store.update(project.project_id, {
      status: "handoff",
      next_agent: agent.handle,
      phase: gate.phase,
      storm_locked: args.humanSlash ? false : project.storm_locked,
      sla_nudge_count: 0,
      cost_class: prdHeavy,
    });
    if (!updated) throw new Error("Failed to update project state");
    args.store.recordHandoff({
      project_id: project.project_id,
      from_agent: args.fromAgent ?? project.next_agent,
      to_agent: agent.handle,
      via: args.via ?? "handoff",
      ts: new Date().toISOString(),
      slack_ts: project.thread_ts,
      phase: gate.phase,
    });
    return updated;
  });
  const mention = mentionMarkup(agent);
  const promptId = promptIdForAgent(agent.handle);
  const briefing = instructionFor(agent.handle, next, promptId);
  const packet = buildMemoryPacket(next, args.store, {
    fromAgent,
    toAgent: agent.handle,
    promptId,
  });
  const review = agent.handle === "claude"
    ? "\nReply `REVIEW: revise <job-id> <feedback>` or `REVIEW: accept <job-id> <evidence>` to record the decision."
    : "";
  const dispatch = `${mention} your turn. Same thread.\n\n${briefing}${review}`;
  appendSeenBy(next.memory_path, agent.handle);
  await postDispatch(args.slack, args.store, next, {
    channel: args.channelId,
    thread_ts: project.thread_ts,
    text: `${buildStateText(next)}\n\n${dispatch}\n\n${packet.text}`,
    blocks: [...buildStateBlocks(next), ...textBlocks(dispatch), ...memoryPacketBlocks(packet)],
    metadata: projectMetadata(next),
  });
  return next;
}

export async function postMemoryPacket(args: {
  channelId: string;
  threadTs: string;
  store: ProjectStore;
  slack: SlackGateway;
}): Promise<MemoryPacket> {
  const project = args.store.getByThread(args.channelId, args.threadTs);
  if (!project) throw new Error("No project thread here.");
  const packet = buildMemoryPacket(project, args.store, {
    toAgent: project.next_agent,
    promptId: promptIdForAgent(project.next_agent),
  });
  await args.slack.postMessage({
    channel: args.channelId,
    thread_ts: project.thread_ts,
    text: packet.text,
    blocks: memoryPacketBlocks(packet),
  });
  return packet;
}

export function formatPromptList(): string {
  const rows = listPromptIds();
  if (!rows.length) return "No prompts in catalog. Add files under `prompts/`.";
  return rows.map((p) => `• \`${p.id}\` — ${p.agent} (${p.when}) · ${p.file}`).join("\n");
}

export async function postCatalogPrompt(args: {
  channelId: string;
  threadTs: string;
  promptId: string;
  store: ProjectStore;
  slack: SlackGateway;
}): Promise<string> {
  const project = args.store.getByThread(args.channelId, args.threadTs);
  if (!project) throw new Error("No project thread here.");
  const body = loadRenderedPrompt(args.promptId, promptVars(project));
  const packet = buildMemoryPacket(project, args.store, {
    toAgent: project.next_agent,
    promptId: args.promptId,
  });
  const text = `Prompt \`${args.promptId}\`\n\n${body}\n\n${packet.text}`;
  await args.slack.postMessage({
    channel: args.channelId,
    thread_ts: project.thread_ts,
    text,
    blocks: [...textBlocks(`Prompt \`${args.promptId}\`\n\n${body}`), ...memoryPacketBlocks(packet)],
  });
  return text;
}

export async function attachAudit(args: {
  channelId: string;
  threadTs: string;
  store: ProjectStore;
  slack: SlackGateway;
}): Promise<string> {
  const project = args.store.getByThread(args.channelId, args.threadTs);
  if (!project) throw new Error("No project thread here.");
  const md = generateAuditMarkdown(project, args.store);
  const bundle = generateAuditZip(project, args.store);
  await args.slack.postMessage({
    channel: args.channelId,
    thread_ts: project.thread_ts,
    text: `${md.slice(0, 2800)}\n\nAudit zip: \`${bundle.path ?? "in-memory"}\` (same thread).`,
  });
  if (args.slack.uploadFile && bundle.zip.length) {
    await args.slack.uploadFile({
      channel: args.channelId,
      thread_ts: project.thread_ts,
      filename: `audit-${project.project_id}.zip`,
      data: bundle.zip,
      title: `Audit ${project.project_id}`,
    });
  }
  return md;
}

export function markProjectDone(args: {
  channelId: string;
  threadTs: string;
  store: ProjectStore;
  config?: import("@slack-agent-hq/protocol").HqConfig;
}): ProjectState {
  const project = args.store.getByThread(args.channelId, args.threadTs);
  if (!project) throw new Error("No project thread here.");
  const dod = definitionOfDone(project, args.store, args.config);
  if (!dod.ok) {
    throw new Error(`Not done yet: ${dod.missing.join("; ")}`);
  }
  return args.store.transaction(() => {
    const unsubscribed = args.store.unsubscribeCrons(project.project_id);
    const next = args.store.update(project.project_id, { phase: "done", status: "done" });
    if (!next) throw new Error("Failed to mark done");
    return Object.assign(next, { unsubscribed });
  });
}
