# CodeArena: engineering case study

## Problem and user

An instructor publishes a programming assignment; a learner submits code; the code must run in isolation, be judged against hidden tests, and produce exactly one grade the instructor can trust. The same engine serves developers through an API and SDK. CodeArena accepts untrusted source, runs it in a locked-down Docker sandbox on a trusted worker, and stores a traceable lifecycle from admission to verdict.

## Decision 1: PostgreSQL admits work; Redis only delivers it

A submission is accepted when its row, its quota reservation and an outbox record commit in one PostgreSQL transaction; the API then answers `202`. The scheduler leases submissions to workers with capacity and dispatches through BullMQ from the outbox. Workers renew leases; a lease left stale for 15 seconds returns the submission to `queued`, and a submission is assigned at most three times.

**Alternative considered:** make the BullMQ job the record of the submission. That is less code, but a Redis outage or data loss could then lose accepted work, and quotas would be checked in one store and consumed in another. The cost of the PostgreSQL admission record is a scheduler, lease bookkeeping and an outbox. The fleet suite stops Redis during execution and checks that work completes or cancels, the outbox is retained, and dispatch resumes without restarting workers.

## Decision 2: recover a lost response from the attempt, not by retrying the POST

A learner's browser can lose the HTTP response after the submission has committed. Retrying the POST would run the code twice and could leave two conflicting grades. Instead, the learner reserves a numbered attempt first; admission writes the submission, the immutable judging snapshot and the attempt link in one transaction under a lock on that reservation. When the response is lost, the console reads the learner's attempt history and opens the linked submission ([ADR 0001](adr/0001-education-admission-recovery.md)).

**Alternatives considered:** keeping the submission ID in browser state (useless if the browser never received it), automatic POST retries (extra mutations that hide failures) and a generic idempotency-key table (duplicating what the locked attempt already guarantees). The Chromium education suite drops the response after the commit and verifies one submission, one linked attempt and one instructor grade.

## An actual failure: a worker dies mid-execution

`tests/fleet/recovery.test.ts` runs in CI against two real workers with one slot each. It submits a program that sleeps for 3 seconds and prints `recovered`, waits until it is running, then `SIGKILL`s the worker's container with its restart policy disabled, so no shutdown handler runs.

What the system does:

1. The dead worker stops renewing its lease. The scheduler marks it `offline`, records the submission as re-queued because it was interrupted, and leases it again with a higher attempt number.
2. The surviving worker runs it from the start.
3. The test then tries to write a result as the old worker and old attempt. The transition is refused, because finalization checks both the worker and the attempt.
4. The submission completes once: one `completed` event and exactly one result, verdict `accepted`, stdout `recovered`.
5. When the killed worker starts again, it removes the sandbox containers it had abandoned.

The same suite checks that two workers never take more jobs than their slots. Limits: these are CI-host results with a short program, not a load test; a host that disappears for good needs an external janitor before its worker ID is reused, and the target-host qualification in the [verification record](VERIFICATION.md) is still open.
