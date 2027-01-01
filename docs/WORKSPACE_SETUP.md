# Workspace setup (any Slack team)

This product is not SplitIn-only. Point `config/*.yaml` at **your** channels and bot IDs.

## 1. Slack CLI

```zsh
# already installed at ~/.slack/bin/slack on this machine (v4.6.0)
curl -fsSL https://downloads.slack-edge.com/slack-cli/install.sh | bash
~/.slack/bin/slack login
~/.slack/bin/slack auth list
```

Paste `/slackauthticket …` in the workspace you want, then `slack login --ticket … --challenge …`.

## 2. Vendor members (install, do not rebuild)

| Member | Install |
|---|---|
| `@Cursor` | [Cursor Slack](https://cursor.com/docs/integrations/slack) — Cloud Agents. Confirm with `@Cursor help`. |
| `@Claude` | Claude Tag (Team/Enterprise). Legacy Claude in Slack retired 3 Aug 2026. |
| `@Codex` | ChatGPT settings → Codex Slack app. |
| `@ChatGPT` | Workspace agent / Slack Code when the seat is live. |

Invite them into each domain channel. Set `@Cursor settings` per channel (default repo). Add Cloud Agent routing rules (keyword → repo) in the Cursor dashboard.

## 3. Specialist Slack apps (this folder)

Create five apps from the YAML in `manifests/` (api.slack.com → Create New App → From a manifest), or `slack create` then paste the manifest:

- `router.yaml` → `@router`
- `triage.yaml` → `@triage`
- `ci.yaml` → `@ci`
- `inbox.yaml` → `@inbox` (optional)
- `watchdog.yaml` → `@watchdog`

Enable Socket Mode on each. Copy Bot User OAuth Token, Signing Secret, App-Level Token, and Bot ID into `.env`.

Fill `config/agents.yaml` `slack_user_id` values so mentions are `<@U…>` instead of plain text.

## 4. Channels

```zsh
npm run bootstrap -- --dry-run
# with SLACK_BOT_TOKEN set (and without --dry-run) this creates:
# #intake #eng #ops-legal #ops-inbox #incidents #ideate #agent-hq-test
```

First SplitIn install can remap ids in a private `config/domains.yaml` (`mates`, `payments`, …). Other orgs keep the generic names.

Pin `docs/HANDOFF.md` in domain channels. Bootstrap pins the ideate one-pager plus `@ChatGPT` `@Codex` `@Cursor` `@Claude` instructions in `#ideate`. Re-copy `config/examples/*.yaml` if your private `config/` predates the ideate LOOP.

If you already installed, merge the `ideate` domain and `loops.yaml` `ideate` / `budgets` / `nags` / `crons` keys from examples, then reinstall the router Slack app from `manifests/router.yaml` so `/loop` `/audit` `/done` `/ack` `/job` `/budget` exist.

## 5. Integrations, loops, and Cursor automations

Add GitHub, Pencil, Railway, or any later MCP/CLI/API as a **row** in `config/integrations.yaml` (copy from `config/examples/integrations.yaml`).

- Webhook kinds listen on `path` (e.g. GitHub `https://<host>:3000/hooks/github`, Railway `/hooks/railway`). Put the secret name in `secret_env` and the value in `.env`.
- MCP/CLI/API kinds do not get a Slack member. Install them on the agents listed in `attach_to` (`@Cursor`, `@Claude`, …) and keep follow-up in the project thread.
- Cursor Dashboard → Slack automations for repetitive **coding** only. List each automation in `config/loops.yaml` so it does not double-fire with a webhook.
- `@triage` cron comes from `loops.yaml` (default 09:00).

## 6. First thread

In `#agent-hq-test`: `/project eng Landing CTA regression`

Then reply `NEXT: @Claude`. `@router` must mention Claude in **that** thread.

In `#ideate`: `/loop auto PWA desktop with Deno` (or just post the idea). `@ChatGPT` is first. Pins: [docs/pins/](pins/).

## Isolated project-thread acceptance profile

Run the local profile from a clean checkout with Node 22.13 or later. It uses a disposable workspace, on-disk SQLite, Slack’s signed HTTP event format through Bolt, and a loopback Slack Web API. The role and job responses come from a deterministic receipt fixture.

```zsh
npm ci
CONFIG_DIR=config/examples npm run phase0
npm run typecheck
npm test -- apps/router/src/readiness.test.ts
```

The test starts the real router in child processes, confirms the job and artifact versions, restarts the router, and repeats the scenario in a second clean workspace.

### Configure the Slack pilot

1. In a workspace approved for this test, install the router app from [its manifest](../manifests/router.yaml). Invite the router and the four configured agents to a dedicated private channel. The pilot thread uses `message.groups` with `groups:history`, `groups:read`, and `chat:write`. For a public test channel use `message.channels` with `channels:history` and `channels:read`. The router manifest also includes permissions for its slash commands, reactions, and file uploads.
2. Set the `ideate` domain channel to the test channel in a private copy of `config/domains.yaml`. Set the four Slack bot user IDs under `slack_user_id` in `agents.yaml` and pin the provider versions selected by the workspace administrator. The exercised order is ChatGPT for the initial plan, Codex for the PRD, Cursor for implementation, and Claude for review.
3. Set `SLACK_BOT_TOKEN`, `SLACK_SIGNING_SECRET`, `SLACK_APP_TOKEN` (Socket Mode, with app-level `connections:write`), and `SLACK_BOT_ID`. Set `SLACK_ROUTER_CHANNEL_IDS` to the test channel ID and `SLACK_ROUTER_OPERATOR_IDS` to the participating operator IDs. Set `AGENT_ROUTER_JOBS_SECRET` and give the selected job adapter that secret. For HTTP event delivery, use `SLACK_EVENTS_PORT` and expose `/slack/events` via your HTTPS ingress. The job API listens on `PORT`. `ROUTER_BIND_HOST` controls the bind address for the job API and HTTP Events receiver.
4. Give the router one writer process and persist both `PROJECT_DB_PATH` and `MEMORY_ROOT`. Share the permitted disposable workspace with the role operators or provider adapter so they can write `PRD.md` and the required role log files before handing off. Keep all specialist app tokens unset for this profile. Start with `npm start` from the product root so the launcher reads the private `.env` file.

### Run and inspect one review

1. Post the synthetic goal as an ordinary top-level message in the mapped channel. For example, ask for a one-line sample receipt with exactly three pipe-delimited fields and a final newline. The original message becomes the parent. Record the project ID from the router reply and the `event_id`, `channel` and `thread_ts` from its `router_slack_event` log.
2. In the thread, ChatGPT records a plan and replies `NEXT: @Codex`. Codex records a bounded PRD and replies `NEXT: @Cursor`. The implementer runs in the disposable workspace and links its job by sending a callback to `POST /hooks/jobs` with the `x-agent-router-secret` header. Include `project_id`, a unique `job_id` for this attempt, `peer: cursor`, `runtime`, `status: succeeded`, and an authorized artifact `url`. Cursor adds its log and replies `NEXT: @Claude`.
3. Claude checks the original task and linked artifact and records its review log. To exercise revision, reply `REVIEW: revise <job-id> <feedback>`. Cursor receives the feedback, builds a new artifact revision and links a fresh job ID. The reviewer replies `REVIEW: accept <new-job-id> <evidence>` after verifying the revised artifact. The router posts the accepted job ID and artifact link in the same thread.
4. An authorized operator can reply `ROUTER: status` for the phase, outstanding role, retry count, current job and review, or `ROUTER: memory` for the current packet. `GET /hooks/jobs` with the same secret lists jobs on open projects. Use `ROUTER: done` to apply the definition-of-done checks and close an accepted project, or `ROUTER: stop` to close dispatch immediately and unsubscribe router cron records. Cancel any already-running provider job in its own console. Type these controls as ordinary replies in the project thread. [Slack custom slash-command behavior](https://docs.slack.dev/interactivity/implementing-slash-commands/)

### Recover after a restart or outage

Keep the SQLite database and memory directory together when restarting the router. The initial Slack event and project commit together. Redelivery after an interrupted commit can create the project, and redelivery after a successful commit reuses its original thread. Duplicate idea detection uses the destination channel. Cursor or a configured human operator can link a job from a thread message. A repeated terminal job callback uses the recorded result. Use a fresh job ID for a new provider attempt. Failed attempts beyond `max_retries_per_wave` block automatic retries and prompt an operator to restore the provider.

Check `ROUTER: status`, the thread history and the provider job records, then reply `ROUTER: resume` when the outstanding dispatch needs to be sent again. If Slack accepted a post immediately before the router lost its connection, that reply may already be visible. Confirm delivery or job creation before resuming. If a dispatch failed, `router_dispatch_failed` records the project, thread, and outstanding agent. Record the accepted job link and close the thread after the provider returns.

For live acceptance, record the Slack permalink, provider and prompt versions, job attempt IDs, reviewer outcome, and a second operator’s clean run. Keep the credentials and private thread evidence in the authorized workspace.
