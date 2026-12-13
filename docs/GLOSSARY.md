# CodeArena glossary

| Term | Meaning |
| --- | --- |
| Organization | Tenant boundary that owns projects and defines member roles. |
| Project | Scope for submissions, challenges, education courses, access checks and execution quotas. |
| Course | Project-owned set of assignments with an explicit enrollment roster. |
| Enrollment | Course membership granted to an existing organization member by an authorized instructor. |
| Assignment | Course task with publication state, optional challenge and deadline, and a per-learner attempt limit. |
| Learner attempt | Durable numbered reservation owned by one learner for one assignment. It can link to one submission. |
| Submission | Durable request to execute source using a specific runtime. Its identifier is distinct from an education attempt. |
| Admission | Database transaction that checks eligibility, records the submission, captures judging inputs, and links the education attempt when present. |
| Admission recovery | Reading the learner's durable attempt history to find the original submission after a lost submission response. |
| Judging snapshot | Immutable admission-time copy of test inputs, expected outputs, limits, visibility, scoring and the judging strategy. |
| Hidden test | Protected test case whose inputs and expected outputs stay outside learner result and event payloads. |
| Verdict | Recorded worker assessment such as `accepted`, `wrong_answer`, or `time_limit_exceeded`. |
| Time Limit | Worker verdict `time_limit_exceeded`. A final time-limit result has state `timed_out` and can retain points from tests that passed. |
| Engine score | Percentage derived from immutable test weights and the recorded outcomes. |
| Grade override | Audited instructor score on an eligible completed execution. The engine score remains available. |
| Gradebook | Instructor projection of an assignment's enrollments, attempt totals and recorded scores. |
| Dispatch outbox | Durable dispatch record written with scheduler state before delivery to BullMQ. |
| Worker lease | Time-bounded scheduler assignment giving a trusted worker the right to process a submission. |
| Attempt fencing | Guard that rejects an obsolete worker dispatch when writing submission state. It applies to worker dispatch attempts. |
| Sandbox | Disposable constrained runtime container that executes submitted code. |
| SSE | Server-sent events that carry bounded execution updates, with a durable database snapshot for reconciliation. |
