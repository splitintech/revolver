# revolver functional readiness audit

30 December 2026 · Reviewed `main` at [55ada9c9d2](https://github.com/splitintech/revolver/commit/55ada9c9d223d21aead5e87df680a14794bbb1da).

**The project-thread planning and review runtime passes its local tests. Live multi-agent delivery remains unverified.**

Self-hosted Node processes route work in Slack, maintain shared memory packets, and load versioned prompts for planners, implementers and reviewers. Slack and the chosen model or agent host are external dependencies.

## User workflows and backend coverage

| Workflow | Evidence at this revision | Remaining boundary |
| --- | --- | --- |
| Route and hand off work | The local protocol and workflow suite passed. Source includes router, inbox, triage, watchdog and CI components. | Install the apps in an authorised workspace and follow one task through planning, implementation and review in the same thread. |
| Carry project context | Workspace setup and handoff documents define the prompt catalog and handoff responsibilities. The tests use local state and fixtures. | Compare the reviewed outcome and recovered context after restarting the router and replaying an event. |

## Verification record

| Check | Entry point | Observed result |
| --- | --- | --- |
| tests | `npm test` | Passed · 72 passed (72) |

GitHub reported **success** on the reviewed commit.

- [check (22)](https://github.com/splitintech/revolver/actions/runs/51585750371/job/159438589417) — success.
- [check (24)](https://github.com/splitintech/revolver/actions/runs/51585750371/job/159438589716) — success.

## Distribution and hosted evidence

GitHub listed no published release for this repository at the time of review. The source revision is identified above.

The [public engineering page](https://www.splitin.net/engineering/open-internal-tools/revolver) returned HTTP 200 with Vercel’s `react-request-ssr` response header and a heading in the original HTML. This checks the product page. The workflow results above describe the executable itself.

## Acceptance still open

Collect a Slack thread, an agent job identifier and a final reviewer outcome for one consented test project. Check retries do not duplicate messages.

## Reviewed source

- [docs/HANDOFF.md](https://github.com/splitintech/revolver/blob/55ada9c9d223d21aead5e87df680a14794bbb1da/docs/HANDOFF.md)
- [docs/IDEATE_LOOP_ENGINEERING.md](https://github.com/splitintech/revolver/blob/55ada9c9d223d21aead5e87df680a14794bbb1da/docs/IDEATE_LOOP_ENGINEERING.md)
- [docs/WORKSPACE_SETUP.md](https://github.com/splitintech/revolver/blob/55ada9c9d223d21aead5e87df680a14794bbb1da/docs/WORKSPACE_SETUP.md)
- [scripts/phase0.test.ts](https://github.com/splitintech/revolver/blob/55ada9c9d223d21aead5e87df680a14794bbb1da/scripts/phase0.test.ts)
- [apps/router/package.json](https://github.com/splitintech/revolver/blob/55ada9c9d223d21aead5e87df680a14794bbb1da/apps/router/package.json)
