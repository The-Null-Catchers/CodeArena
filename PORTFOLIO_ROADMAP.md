# CodeArena portfolio roadmap

Baseline reviewed on November 17, 2026. Repository roadmap published on November 18, 2026.

This roadmap applies to this repository and follows the shared Null Catchers portfolio plan. Verify the documented state against the current code and runs before starting work.

**Estimated initial demo effort** 35–55 hours for a developer familiar with the project. The estimate excludes external reviews, store accounts, target environment setup, and later milestones.

## Project priorities

**Documented state** Docker execution covers eight languages, scheduling, quotas, bounded output, judging, and collaboration rooms. Education uses a durable attempt link for learner submissions, with a read-based recovery flow after a lost response.

**P0 — Demo (CI-verified on 2026-12-06)** The learner flow from attempt reservation through real-worker judging and instructor grade display is verified on the CI host. The suite recovers an admitted execution after its response is lost and confirms one submission, one linked attempt and one instructor grade. Target-host qualification remains required before accepting external code.

**P1 — Validation and depth** Demonstrate Accepted, Wrong Answer, Time Limit, protected hidden test inputs, worker recovery, and browser reconnect in a collaboration room. Specify measurement conditions when reporting resource or queue results.

**P2 — Later** Evaluate stronger isolation such as gVisor against host compatibility. Treat SQL judging as a separate feature and describe collaboration according to its actual guarantees.

**Acceptance criteria** Grades match the linked execution, retries preserve the same attempt, hidden tests stay private, and worker interruption follows documented recovery behavior.

**Demo scenario** Publish a challenge-backed assignment → submit as a learner → lose and recover the admission response → see Accepted → review the instructor gradebook. The separate live-worker timeout case demonstrates a partially earned score. [ROADMAP](https://github.com/The-Null-Catchers/CodeArena/blob/main/docs/ROADMAP.md), [Verification](https://github.com/The-Null-Catchers/CodeArena/blob/main/docs/VERIFICATION.md).

## Completed milestones

The education acceptance milestone is verified on CI commit `6e3d2d76906821b820e51b158a584d401b0a3f5b` and documented in [PR #107](https://github.com/The-Null-Catchers/CodeArena/pull/107) and [verification run 47648761567](https://github.com/The-Null-Catchers/CodeArena/actions/runs/47648761567):

- [x] Exercise a project-owned challenge with independent instructor and learner Chromium sessions.
- [x] Drop the response after the API commits and verify recovery of the original submission, one linked attempt and one instructor grade.
- [x] Run a real bounded Python 3.13 timeout, preserve the earned 25/100 score, and verify hidden-test privacy across results, events, learner history, gradebook and CSV.
- [x] Verify configured-origin CORS preflights for `PATCH`, `PUT` and `DELETE`.

The [product roadmap](docs/ROADMAP.md) describes the education scope. The [verification record](docs/VERIFICATION.md) distinguishes CI-host evidence from deployment qualification.

## Remaining milestones

1. Complete target-host qualification on the intended Linux Docker host before accepting external code.
2. Complete the media demo coverage and capture reproducible portfolio evidence.

## Portfolio acceptance checklist

- [ ] Another person can reproduce the primary workflow from a clean checkout using the README and test credentials or fixtures.
- [ ] The demo tells one complete story with a defined user, problem, and saved result.
- [x] Tests cover the main flow, an important failure, and access boundaries when multiple accounts are involved. *(Integration and Chromium suites cover execution and grading; the fleet suite kills a worker mid-run; separate instructor and learner sessions and hidden-test privacy cover the access boundary.)*
- [ ] Demo data is labeled synthetic and reproducible. Review screenshots and recordings for secrets and customer data.
- [ ] Include four to six real screenshots where appropriate, a 60–120 second recording, and working links. Identify the revision used for capture.
- [x] The README describes implemented capabilities, setup, architecture, limits, tests, and the demo.
- [x] A short case study explains two engineering decisions, a considered alternative, and how the system handles an actual failure. *(See the [case study](docs/CASE_STUDY.md): PostgreSQL admission with Redis delivery, attempt-based response recovery, and a worker killed mid-execution.)*
- [ ] Release evidence records the commit SHA, CI, prerequisites, and limits. Performance data includes workload, hardware, and method.
- [ ] Licensing and contributor attribution are settled before distribution. Choose the license for each repository individually.

A hosted demo is optional. Code execution, server administration, and secret management can be demonstrated through a recording and a reproducible isolated environment. Keep public demo access scoped to the activities it needs.

## Implementation and follow-up

- Break P0 into tasks with expected behavior, acceptance criteria, and a suitable test.
- Verify existing functionality first. Update this plan when evidence tied to a commit or PR closes a milestone.
- Record the fixture source, the revision used for evidence, and the tested limits.
- Review the final diff and verify required checks for its exact SHA before merging. Follow branch protection.
- For documentation-only changes with no applicable workflow, verify content and links and record the checks actually performed.
- Tie performance, security, and readiness claims to supporting evidence.
