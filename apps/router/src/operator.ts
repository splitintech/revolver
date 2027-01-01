import {
  phaseForAgent, redactSecrets,
  type HqConfig, type ProjectState, type ProjectStore,
} from "@slack-agent-hq/protocol";
import { handoffInThread, markProjectDone, postMemoryPacket, type SlackGateway } from "./projects.ts";

export function operatorAllowed(user: string | undefined): boolean {
  const operators = (process.env.SLACK_ROUTER_OPERATOR_IDS ?? "").split(",").map((id) => id.trim()).filter(Boolean);
  return Boolean(user && (!operators.length || operators.includes(user)));
}

export async function handleThreadControl(args: {
  config: HqConfig;
  store: ProjectStore;
  slack: SlackGateway;
  project: ProjectState;
  text: string;
  ts: string;
  user?: string;
  peer?: string;
  isBot: boolean;
}): Promise<boolean> {
  const { config, store, slack, project, text } = args;
  const channelId = project.channel_id;
  const threadTs = project.thread_ts;
  const reply = (body: string) => slack.postMessage({ channel: channelId, thread_ts: threadTs, text: body });
  const operator = text.trim().match(/^ROUTER:\s*(status|memory|resume|stop|done)$/i)?.[1]?.toLowerCase();
  if (operator) {
    if (args.isBot || !operatorAllowed(args.user)) return true;
    if (operator === "status") {
      const job = store.listJobs(project.project_id).at(-1);
      const review = store.listReviews(project.project_id).at(-1);
      await reply([
        `Project \`${project.project_id}\` · ${project.status}/${project.phase ?? "open"} · outstanding @${project.next_agent}`,
        `Failed attempts: ${project.wave_retries} · dispatch lock: ${project.storm_locked ? "on" : "off"}`,
        job && `Latest job: \`${job.job_id}\` (${job.status})${job.url ? ` · ${job.url}` : ""}`,
        review && `Latest review: ${review.decision} \`${review.job_id}\` · ${review.notes}`,
      ].filter(Boolean).join("\n"));
      return true;
    }
    if (operator === "memory") {
      await postMemoryPacket({ channelId, threadTs, store, slack });
      return true;
    }
    if (project.status === "done") return true;
    if (operator === "stop") {
      store.transaction(() => {
        store.unsubscribeCrons(project.project_id);
        store.update(project.project_id, { phase: "done", status: "done" });
      });
      await reply(`Stopped dispatch for \`${project.project_id}\`. Cron subscriptions were closed. Cancel any active job at its provider.`);
      return true;
    }
    if (operator === "done") {
      try {
        markProjectDone({ channelId, threadTs, store, config });
        await reply(`Closed \`${project.project_id}\` after definition-of-done checks. Cron subscriptions were closed.`);
      } catch (error) {
        await reply(error instanceof Error ? error.message : "Could not close project");
      }
      return true;
    }
    if (project.phase === "blocked" && project.wave_retries > config.loops.ideate.max_retries_per_wave) {
      if (project.cost_class !== "local_only" && project.spent_usd_cents >= project.budget_usd_cents) {
        await reply("Project is over budget. Restore the budget before resuming dispatch.");
        return true;
      }
      store.update(project.project_id, {
        phase: phaseForAgent(project.next_agent, null),
        wave_retries: 0,
      });
    }
    const lastReview = store.listReviews(project.project_id).at(-1);
    const latestJob = store.listJobs(project.project_id).at(-1);
    const outstanding = project.next_agent === "claude" && lastReview?.decision === "revise"
      && lastReview.job_id === latestJob?.job_id ? "cursor" : project.next_agent;
    await handoffInThread({
      channelId, threadTs, agentQuery: outstanding, config, store, slack, humanSlash: true,
    });
    return true;
  }

  const review = text.trim().match(/^REVIEW:\s*(revise|accept)\s+([\w-]+)\s+([\s\S]+)$/i);
  if (!review) return false;
  if (project.status === "done" || project.storm_locked || project.next_agent !== "claude" || args.peer !== "claude") {
    return true;
  }
  const decision = review[1]!.toLowerCase() as "revise" | "accept";
  const jobId = review[2]!;
  const notes = redactSecrets(review[3]!.trim()).slice(0, 700);
  const jobs = store.listJobs(project.project_id);
  const existing = store.listReviews(project.project_id);
  if (existing.some((row) => row.decision === "accept" || row.job_id === jobId)) return true;
  const job = jobs.at(-1);
  if (!job || job.job_id !== jobId || job.peer !== "cursor" || job.status !== "succeeded"
    || !job.url || !/^https?:\/\/[^\s<>|]+$/i.test(job.url) || !URL.canParse(job.url)) {
    await reply("Review requires the latest successful Cursor job in this project, with its artifact URL linked.");
    return true;
  }
  if (!store.recordReview({
    project_id: project.project_id, job_id: jobId, decision, reviewer: args.user ?? args.peer,
    notes, slack_ts: args.ts,
  })) return true;
  if (decision === "revise") {
    await handoffInThread({ channelId, threadTs, agentQuery: "cursor", config, store, slack, fromAgent: "claude", via: "next" });
  } else {
    await reply(`Accepted \`${project.project_id}\` · job \`${jobId}\` · <${job.url}|artifact>\n${notes}\nAn operator can reply \`ROUTER: done\` to close the project.`);
  }
  return true;
}
