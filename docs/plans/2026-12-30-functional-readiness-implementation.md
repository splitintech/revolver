# revolver implementation and acceptance plan

30 December 2026 · Proposed work · [Functional readiness audit](https://github.com/splitintech/revolver/blob/2589348f7cbf9f21784c18d2d39ab46f644160c3/docs/audits/2026-12-30-functional-readiness.md) · [Planning baseline](https://github.com/splitintech/revolver/commit/2589348f7cbf9f21784c18d2d39ab46f644160c3).

**Starting point.** The project-thread planning and review runtime passes its local tests. Live multi-agent delivery remains unverified.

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

## Verification

- Run the workflow and routing suite. `npm test`.
- Validate the workspace contracts. `npm run typecheck`.
- Exercise the documented local preflight with a test configuration. `npm run phase0`.

## Recovery and handoff

Pause dispatch for that project before repairing state. Recover the last committed packet and reviewer decision by thread ID, then resume only the outstanding handoff.

## Source and test references

- [docs/HANDOFF.md](https://github.com/splitintech/revolver/blob/2589348f7cbf9f21784c18d2d39ab46f644160c3/docs/HANDOFF.md)
- [docs/IDEATE_LOOP_ENGINEERING.md](https://github.com/splitintech/revolver/blob/2589348f7cbf9f21784c18d2d39ab46f644160c3/docs/IDEATE_LOOP_ENGINEERING.md)
- [docs/WORKSPACE_SETUP.md](https://github.com/splitintech/revolver/blob/2589348f7cbf9f21784c18d2d39ab46f644160c3/docs/WORKSPACE_SETUP.md)
- [scripts/phase0.test.ts](https://github.com/splitintech/revolver/blob/2589348f7cbf9f21784c18d2d39ab46f644160c3/scripts/phase0.test.ts)
- [apps/router/package.json](https://github.com/splitintech/revolver/blob/2589348f7cbf9f21784c18d2d39ab46f644160c3/apps/router/package.json)
