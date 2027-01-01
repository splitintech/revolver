import { appendFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import type { JobRow, ProjectState } from "./types.ts";
import type { ProjectStore } from "./store.ts";

export type JobUpdate = {
  job_id: string;
  project_id?: string;
  peer?: string;
  runtime?: string;
  status: JobRow["status"];
  url?: string | null;
  error?: string | null;
  prompt_hash?: string | null;
};

export function extractJobRef(text: string): { jobId?: string; url?: string } {
  const url = text.match(/https?:\/\/[^\s)]+/)?.[0];
  const cursorId = text.match(/\bbc-[a-zA-Z0-9]+\b/)?.[0];
  const ar = text.match(/\bar-[a-zA-Z0-9-]+\b/)?.[0];
  const session =
    text.match(/\bsession_[a-zA-Z0-9]+\b/)?.[0] ?? text.match(/\bcse_[a-zA-Z0-9]+\b/)?.[0];
  return { jobId: ar || cursorId || session, url };
}

export function applyJobUpdate(
  store: ProjectStore,
  update: JobUpdate,
  maxRetries: number,
): {
  project: ProjectState;
  job: JobRow;
  failedHandoffToCursor: boolean;
  blocked: boolean;
  retries: number;
  applied: boolean;
} {
  if (!["queued", "running", "succeeded", "failed"].includes(update.status)) {
    throw new Error(`Invalid status for job ${update.job_id}`);
  }
  const prior = store.getJob(update.job_id);
  if (prior && update.project_id && prior.project_id !== update.project_id) {
    throw new Error(`Job ${update.job_id} belongs to a different project`);
  }
  const projectId = update.project_id ?? prior?.project_id;
  const project = projectId ? store.getById(projectId) : null;
  if (!project) {
    throw new Error(`No project for job ${update.job_id}`);
  }
  if (project.status === "done" && !prior) {
    throw new Error(`Project ${project.project_id} is closed`);
  }
  const terminal = prior?.status === "failed" || prior?.status === "succeeded";
  if (prior && (project.status === "done" || terminal || (prior.status === "running" && update.status === "queued"))) {
    return {
      project, job: prior, failedHandoffToCursor: false,
      blocked: project.phase === "blocked", retries: project.wave_retries, applied: false,
    };
  }
  const job: JobRow = {
    job_id: update.job_id,
    project_id: project.project_id,
    peer: update.peer ?? prior?.peer ?? "cursor",
    runtime: update.runtime ?? prior?.runtime ?? "composer-2.5",
    status: update.status,
    url: update.url ?? prior?.url ?? null,
    prompt_hash: update.prompt_hash ?? prior?.prompt_hash ?? null,
  };
  if (prior && prior.status === job.status && prior.peer === job.peer && prior.runtime === job.runtime
    && prior.url === job.url && prior.prompt_hash === job.prompt_hash) {
    return {
      project, job: prior, failedHandoffToCursor: false,
      blocked: project.phase === "blocked", retries: project.wave_retries, applied: false,
    };
  }
  const result = store.transaction(() => {
    store.recordJob(job);
    if (update.status === "failed") {
      return store.incrementWaveRetry(project.project_id, maxRetries);
    }
    return { retries: project.wave_retries, blocked: project.phase === "blocked" };
  });
  if (project.log_dir) {
    mkdirSync(project.log_dir, { recursive: true });
    appendFileSync(join(project.log_dir, "jobs.jsonl"), `${JSON.stringify({ ...job, error: update.error })}\n`);
  }
  return {
    project: store.getById(project.project_id)!,
    job,
    failedHandoffToCursor: update.status === "failed" && !result.blocked,
    ...result,
    applied: true,
  };
}
