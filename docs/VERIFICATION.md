# Verification record

## Education acceptance in PR #107

### Final implementation verification

Commit `6e3d2d76906821b820e51b158a584d401b0a3f5b` passed all three required jobs on GitHub Actions. The following results come from that run. [CI run 47648761567](https://github.com/The-Null-Catchers/CodeArena/actions/runs/47648761567)

| Required job | Result | Evidence |
| --- | --- | --- |
| `quality` | Passed | 71 unit tests |
| `infrastructure-smoke` | Passed | Compose infrastructure startup and readiness checks |
| `execution-security` | Passed | 78 integration tests, 13 Docker security tests, 2 Chromium E2E scenarios, 3 worker fleet tests, and 3 Redis tests |

The integration and Chromium scenarios verified recovery of the original submission ID from durable attempt history after a fault dropped the response following the admission commit. The instructor and learner used independent Chromium contexts to verify publication and grading, with one submission, one linked attempt, and one instructor grade. The integration suite also verified a real Python 3.13 `time_limit_exceeded` verdict with 25/100 earned points, hidden-test privacy across results, events, learner history, the gradebook, and CSV, and console write preflights for the configured origin. [Execution evidence](https://github.com/The-Null-Catchers/CodeArena/actions/runs/47648761567/artifacts/15987856388) · [Infrastructure evidence](https://github.com/The-Null-Catchers/CodeArena/actions/runs/47648761567/artifacts/15987372670)

These results apply to the CI host. Target-host qualification remains an outstanding release gate, and media demo coverage remains pending.

### Earlier verification runs

The initial live education test failed because its input and expected output contained literal backslash–`n` characters. The corrected fixture uses the newline bytes that Python removes from `input()` and adds with `print()`. The fixture-only commit `99664977067bb4f415941a8078707e17293b62c9` passed [CI run 47355656100](https://github.com/The-Null-Catchers/CodeArena/actions/runs/47355656100).

Both real-worker cases passed on `53a9da1980175ebba0dfcc28f24fa80647b26d9b` in [run 47359355569](https://github.com/The-Null-Catchers/CodeArena/actions/runs/47359355569). That run stopped before Chromium because the per-user budget probe received a shared IP-throttle response during its own application-budget assertions. The test harness now retries only the pre-admission IP throttle for those probes and checks the application budget response code explicitly.

All 77 integration tests and 13 Docker security tests passed on `53008200830c43bc38e5f10536a15eaf4cde4cb9` in [run 47362496044](https://github.com/The-Null-Catchers/CodeArena/actions/runs/47362496044). Chromium reached its API setup but its original request deadline expired while waiting for the one-minute registration throttle. The browser fixture now accommodates the real retry interval.

On the second attempt of [run 47368419787](https://github.com/The-Null-Catchers/CodeArena/actions/runs/47368419787), commit `c54b3b20051ee4af846522bdfe8272b364097996` passed 77 integration tests and 13 Docker security tests. Chromium reached course publishing and exposed a cross-origin preflight failure. The API now explicitly allows the methods used by the console at the configured web origin. Integration coverage checks education preflights and the origin boundary.

The follow-up suite exercises post-commit response loss via a test-only proxy and Chromium interception. It recovers the already linked submission from attempt history, checks that a second job is not admitted, tests a real Python 3.13 wall deadline, and compares learner history with the instructor summary and CSV. The API and worker use `time_limit_exceeded` as the Time Limit verdict. See the [recovery decision](adr/0001-education-admission-recovery.md) and [PR checks](https://github.com/The-Null-Catchers/CodeArena/pull/107/checks). Education PNGs are attached to the CI Playwright report after login, while tracing is disabled for the credential-bearing browser scenario.

## Recent interview and monitoring CI evidence

PR [#72](https://github.com/The-Null-Catchers/CodeArena/pull/72) merged after all three checks succeeded on commit `c5b62e1e0eaed39c93989a9117d01e7e2807a445`: concurrent authenticated WebSocket operations were verified against live API/database services. PR [#73](https://github.com/The-Null-Catchers/CodeArena/pull/73) merged after all three checks succeeded on commit `58d323adb45de4505ee5eb0ce08d52d2f7b8cc66`: reconnecting and replaying a previously acknowledged operation does not duplicate the persisted edit. This does not qualify sustained load or production-host resilience.

PR [#68](https://github.com/The-Null-Catchers/CodeArena/pull/68) added `promtool` verification of Prometheus settings and scheduler alert rules within infrastructure CI. Alertmanager delivery and production alert tuning remain unverified.

## Verified Redis recovery

Bounded Redis commands, independent BullMQ worker connections, database cancellation polling, atomic stream retention and a dedicated SSE deadline are implemented. New real-Redis probes cover successful publication, an open connection whose server stops responding, and reconnect after offline rejection. A live two-worker fleet scenario stops the Compose broker during execution, checks completion/cancellation and a retained dispatch outbox, then checks resumption without worker restarts, single completion, usage records and sandbox cleanup.

GitHub Actions run [36751926401](https://github.com/The-Null-Catchers/CodeArena/actions/runs/36751926401), commit `1ff4ec421c6eb0856173f93ab8c0474dfd42e9d4`, passed all three jobs, including the live Redis outage scenario and three dedicated Redis probes. Total: **77 tests passed** (30 unit, 12 sandbox security, 28 integration, one Chromium, three fleet, three Redis). Extended outages, Redis data loss and sustained load remain separate release gates.

## Verified judging snapshots

GitHub Actions run [36759232285](https://github.com/The-Null-Catchers/CodeArena/actions/runs/36759232285), commit `a5071eb40ca2cc72d21c717747063b70b534f334`, passed all three jobs and **82 tests** (30 unit, 12 sandbox security, 33 integration, one Chromium, three fleet, three Redis). The five new integration cases qualify migration from an old schema, admission rollback, deletion/replacement of original tests before execution, preserved scoring/hidden visibility, immutable SQL guards and later admissions using changed definitions.

## Runtime snapshot changes

New admissions capture an advertised immutable Docker image ID and the complete trusted runtime definition. Scheduling requires a worker advertising that ID; execution ignores tag/environment overrides for captured IDs. Existing pending submissions are pinned on first claim and labeled `legacy-first-claim`; no historical image is invented for old completed executions. New unit, real-Docker and API/scheduler regressions require green CI before this new behavior is qualified.

## Verified execution evidence

GitHub Actions run [36735179122](https://github.com/The-Null-Catchers/CodeArena/actions/runs/36735179122), commit `6e49aae39a3b919c1c9943d2b4f18cc18c45ea3e`, completed successfully on 2026-09-30:

- 30 unit tests, ESLint, backend/web TypeScript checks, production builds, SDK/CLI build, and backend/web Docker builds.
- All eight runtime images built successfully.
- Core Compose services started: PostgreSQL, Redis, migrations/seed, mail, API, scheduler, worker, and web.
- 12 real Docker security tests passed: non-root identity, filesystem read-only/space quota, secret exclusion, network isolation, process/memory/output/time limits, bounded UTF-8 output, cancellation and cleanup.
- 28 API/integration tests passed: real execution of Python, JavaScript, TypeScript, C, C++, Java, Go and Rust under default limits; compilation-error persistence for all six compiled languages; hidden-test protection; scoped keys; concurrent quotas; refresh rotation; cancellation; hard-limit validation.
- One Chromium E2E passed: register, challenge, Monaco source, real run/output, submission judging, verdict and submission details.
- Two live fleet tests passed with separate worker IDs and one slot each: distributed execution without slot overbooking, abrupt worker termination, lease expiry, recovery on the surviving worker, stale-attempt transition rejection while the new attempt is running, one final result, and cleanup of abandoned sandboxes after restart.

Total: **73 tests passed**. This evidence qualifies these concrete cases on the CI Docker host; it does not replace target-host qualification, load testing or a security assessment.

## Local environment

Node 24.19.0; pnpm through Corepack. Docker executable/socket unavailable locally; live Docker, database/API and browser evidence above comes from GitHub Actions rather than this workspace. Local unit tests, lint, typechecks and production builds passed.

## Limits of this evidence

Full Compose infrastructure smoke checks also passed in run [36735179122](https://github.com/The-Null-Catchers/CodeArena/actions/runs/36735179122), commit `6e49aae39a3b919c1c9943d2b4f18cc18c45ea3e`: the pinned MinIO source image built; all Compose services started; API readiness through Caddy, Prometheus readiness, Grafana database health and MinIO readiness returned successfully. This verifies startup/readiness, not an artifact API or monitoring load behavior.

Extended Redis outages/data loss, sustained load and deployment-host qualification remain pending. One earlier matrix run hit a Docker setup timeout on a Rust compilation-error case; a later complete run passed. Sandbox phase/correlation logging was added, and extended soak testing remains a release gate. No production deployment or protected-main policy is claimed. Later product modules remain in ROADMAP.md.

## Required release gates

1. `pnpm install --frozen-lockfile`, lint, typecheck, unit tests, production build.
2. Build all eight runtime images on a patched dedicated Linux Docker host.
3. Start Compose, migrate/seed, confirm all services ready.
4. Run `pnpm test:security` against real containers: identity/filesystem/secrets/network/PID/memory/output/timeouts/cancellation/cleanup.
5. Run `pnpm test:integration` and `pnpm test:e2e` against the actual stack.
6. Qualify each compiled language, compile errors, UTF-8 output, workspace exhaustion, worker crash/retry, Redis reconnects, worker drain, concurrent tenant quotas, and webhook delivery/replay.
7. Run at least two workers with unique IDs, prove no overbooking and stale-attempt write protection.
8. Configure protected main branch and require green CI in the actual GitHub repository. Branch protection cannot be established by this source archive alone.

No mocked execution results are presented as completed functionality. Validation claims above are scoped to actual successful workflow runs, not workflow definitions.
