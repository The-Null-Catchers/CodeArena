# 0001. Recover education submission admission from durable attempt history

**Date** December 4, 2026

**Status** Accepted

## Context

The learner reserves a numbered assignment attempt before submitting source. A browser can lose the HTTP response after the API commits the submission and before the learner learns its identifier. A second execution would waste capacity and could create conflicting grading evidence. A timed-out execution can also contain a genuine worker score when some tests passed.

## Decision

Use the existing attempt ID as the correlation key. In education submission admission, the API locks the learner's reservation, verifies ownership, enrollment, project, challenge and deadline, and writes the submission, immutable judging snapshot, attempt link and audit record in a single transaction.

The learner console reads authenticated attempt history immediately after a submission response is unavailable. It matches the reserved attempt ID and opens the linked execution. The link is sufficient to recover queued, running and finalized submissions. The console keeps source in memory when no link can be confirmed and asks the learner to check history. A later manual submit can reuse the same unlinked reservation. It is always subject to normal admission checks.

Grades come from finalized result rows. Completed and timed-out runs with a stored worker result contribute their engine score. Instructor overrides remain subject to the existing completed-execution and role checks.

## Alternatives considered

- Store submission IDs in browser session state. That cannot recover an ID that the browser never received and does not work across sessions.
- Automatically repeat the POST. That adds unnecessary mutation traffic and can obscure failures. Reading history gives the learner the durable link.
- Use a second reconciliation job or generic idempotency-key table. The existing locked attempt and unique link already serve this assignment-specific contract.

## Consistency and failure behavior

The transaction commits both submission and link, or rolls both back. A competing POST using a linked attempt cannot commit another execution. It may receive a conflict or encounter another admission check first. A history read can race an in-flight original request and show an unlinked reservation. An explicit retry of that same reservation still uses the transaction lock and link guard.

If history is unavailable, the current page requires a successful history check before another submission for that assignment. After reload or in a separate tab, the learner can reopen the assignment history. Recovery requires authorization to read that course and attempt. The console does not reconstruct unsent source after reload. Reservation creation is a separate action.

## Consequences

The authenticated attempt history is the source for linking and grading. The browser can recover without a new API or migration. UI status can lag the worker until history is refreshed. Instructor grade summaries count finalized scored timeouts alongside completed results, exposing verdict and score without protected test data. This contract concerns durable admission, while scheduler leases and worker fencing govern execution retries.

## References

[Glossary](../GLOSSARY.md) · [Verification](../VERIFICATION.md) · [API](../API.md)
