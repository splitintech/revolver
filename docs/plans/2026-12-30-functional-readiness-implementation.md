# revolver implementation and acceptance plan

1 January 2027 · Local implementation qualified · [Functional readiness audit](https://github.com/splitintech/revolver/blob/2589348f7cbf9f21784c18d2d39ab46f644160c3/docs/audits/2026-12-30-functional-readiness.md) · [Planning baseline](https://github.com/splitintech/revolver/commit/2589348f7cbf9f21784c18d2d39ab46f644160c3).

**Result.** The signed Slack event path, provider callback path, two clean project runs, and restart recovery are covered by the local acceptance fixture. An authorized Slack workspace and selected providers are still needed for live acceptance.

**Accountable roles.** Workflow maintainer owns thread states, handoffs and memory packets. A test workspace administrator and the selected agents’ operators own live acceptance.

**Prepare before starting.** Prepare a dedicated Slack project/channel, consenting test participants and a synthetic task with a known stopping condition. Pin the configured prompts, agent versions and workspace mappings.

## Remaining audit items

| Audited workflow | Open work recorded in the audit | Steps |
| --- | --- | --- |
| Route and hand off work | Install the apps in an authorised workspace and follow one task through planning, implementation and review in the same thread. | 1, 2, 3, 5 |
| Carry project context | Compare the reviewed outcome and recovered context after restarting the router and replaying an event. | 1, 3, 4, 5 |

## Implementation sequence

### 1. Define a single project trace

Map the inbound Slack event, project thread, planning packet, implementing agent and reviewer to existing router/runtime states. Run the fixture suite and record the expected transition order and stable identifiers.

**Acceptance.** A disposable task has one project identity, one parent thread and an explicit accepted or rejected final outcome.

### 2. Connect an authorised workspace

Configure the documented Slack apps, event delivery and one provider/agent per required role. Verify the expected thread can be read and replied to, with routing limited to the test channel.

**Acceptance.** A real Slack event creates exactly one project thread and a discoverable planner handoff, with correlation IDs in the operator log.

### 3. Execute a full review loop

Have the planner create a bounded task, the implementer return an artifact in a disposable workspace and a reviewer request a correction before accepting it. Inspect the transmitted memory packets and scope at each stage.

**Acceptance.** The final reviewer sees the original request and latest artifact, the revision history is recoverable, and the Slack outcome links to the matching agent job.

### 4. Resume after retries and interruption

Restart the router between handoffs, replay an event, and make one configured agent temporarily unavailable. If state is lost or replies duplicate, fix idempotency and durable state in the owning runtime and add the matching fixture.

**Acceptance.** Resume returns to the outstanding role, preserves thread and context, and produces one final decision. Unavailable agents surface a bounded explicit operator action.

### 5. Document the supported operator profile

Record which app permissions, agents and stores were qualified, how to inspect a running task and how to stop the workflow. Repeat once from a clean deployment using the published workspace guide.

**Acceptance.** A second operator can complete the synthetic task, locate the result and close the thread without manually reconstructing a memory packet.

## Implementation and local evidence

| Step | Qualification outcome |
| --- | --- |
| 1. Project trace | One Slack channel and one parent timestamp identify a single SQLite project through ChatGPT planning, Codex PRD, Cursor build, Claude review, Cursor revision and Claude acceptance. The event fixture asserts the state, channel, thread and correlated job. |
| 2. Workspace | A real Bolt HTTP receiver verifies a signed Slack-formatted event. The Slack Web API client reads the configured channel and replies through a loopback service. Wrong signatures and destinations are rejected. Live Slack workspace installation is pending. |
| 3. Review | The fixture writes two versions of an original receipt artifact to its disposable workspace. Claude’s scripted review requests the missing field in revision 1 and accepts the verified revision 2. The visible handoff packet contains the original request and current artifact. SQLite retains both review decisions, and the final Slack reply links the accepted job. |
| 4. Recovery | Actual router child processes restart between role handoffs using the same database and memory directory. Replayed Slack events and terminal callbacks add no duplicate handoff, review or retry. An unavailable dispatch is recoverable, and a failed-job wave stops at the configured retry bound until an authorized operator resumes it. |
| 5. Operator profile | A second fresh local deployment repeats the trace and exercises the thread controls. The [workspace guide](../WORKSPACE_SETUP.md#isolated-project-thread-acceptance-profile) specifies permissions, event ingress, persistence, provider identity, inspection and stop. A second human operator and production provider versions still need a consented live trial. |

## Verification

On 1 January 2027, Node 22.22 passed the initial 74 tests, TypeScript validation and Phase 0 with synthetic agent IDs. The reviewed Node 24.13 suite passed 75 tests in 20 files. Both clean traces produced an accepted `ar-receipt-2` job on their original local thread. A database failure before the initial commit left the Slack event available for retry. Identical goals received in two channels created separate projects, and an observer's message could not register a job.

- Run the focused end-to-end profile with `npm test -- apps/router/src/readiness.test.ts`.
- Run the full workflow suite with `npm test`, validate TypeScript contracts with `npm run typecheck`, and validate the documented setup with `CONFIG_DIR=config/examples npm run phase0`.
- Record the real Slack permalink, provider job IDs and prompt versions, the final decision and a second operator’s clean run when the dedicated channel and agents are available.

## Recovery and handoff

Use `ROUTER: status` to locate the outstanding role, job and review by thread. Check delivery in Slack and provider records before using `ROUTER: resume`. Keep the persisted database and memory directory together. The [operator recovery instructions](../WORKSPACE_SETUP.md#recover-after-a-restart-or-outage) describe retry bounds and how to close dispatch.

## Source and test references

- [docs/HANDOFF.md](https://github.com/splitintech/revolver/blob/2589348f7cbf9f21784c18d2d39ab46f644160c3/docs/HANDOFF.md)
- [docs/IDEATE_LOOP_ENGINEERING.md](https://github.com/splitintech/revolver/blob/2589348f7cbf9f21784c18d2d39ab46f644160c3/docs/IDEATE_LOOP_ENGINEERING.md)
- [docs/WORKSPACE_SETUP.md](https://github.com/splitintech/revolver/blob/2589348f7cbf9f21784c18d2d39ab46f644160c3/docs/WORKSPACE_SETUP.md)
- [scripts/phase0.test.ts](https://github.com/splitintech/revolver/blob/2589348f7cbf9f21784c18d2d39ab46f644160c3/scripts/phase0.test.ts)
- [apps/router/package.json](https://github.com/splitintech/revolver/blob/2589348f7cbf9f21784c18d2d39ab46f644160c3/apps/router/package.json)
