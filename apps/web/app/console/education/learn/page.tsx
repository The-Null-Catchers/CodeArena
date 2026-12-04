"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { api } from "../../../../lib/api";

type Project = { id: string; name: string };
type Course = { id: string; title: string; description: string };
type Assignment = { id: string; title: string; instructions: string; challenge_id: string | null; max_attempts: number; due_at: string | null };
type Runtime = { id: string; language: string; version: string; enabled: boolean };
type Attempt = { id: string; attempt_number: number; submitted_at: string; submission_id: string | null; execution_state: string | null; verdict: string | null; score: number | null; override_score: string | null };
type Admission = { id: string; recovered: boolean };
type LegacyLink = { projectId: string; assignmentId: string; attemptId: string; submissionId: string };

export default function LearnerEducationPage() {
  const [projects, setProjects] = useState<Project[]>([]);
  const [runtimes, setRuntimes] = useState<Runtime[]>([]);
  const [runtimeId, setRuntimeId] = useState("");
  const [source, setSource] = useState("");
  const [submitAttemptId, setSubmitAttemptId] = useState("");
  const [legacyLink, setLegacyLink] = useState<LegacyLink | null>(null);
  const [admission, setAdmission] = useState<Admission | null>(null);
  const [unconfirmedAttempts, setUnconfirmedAttempts] = useState<Record<string, string>>({});
  const [projectId, setProjectId] = useState("");
  const [courses, setCourses] = useState<Course[]>([]);
  const [courseId, setCourseId] = useState("");
  const [assignments, setAssignments] = useState<Assignment[]>([]);
  const [attempts, setAttempts] = useState<Record<string, Attempt[]>>({});
  const [error, setError] = useState("");
  const [busyId, setBusyId] = useState("");
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    try {
      const stored = sessionStorage.getItem("ca_education_pending_link");
      if (stored) {
        const link: LegacyLink | null = JSON.parse(stored);
        if (link?.projectId && link.assignmentId && link.attemptId && link.submissionId) setLegacyLink(link);
      }
    } catch { sessionStorage.removeItem("ca_education_pending_link"); }
    api("/v1/runtimes").then((data) => {
      const available: Runtime[] = (data.items || []).filter((r: Runtime) => r.enabled);
      setRuntimes(available);
      setRuntimeId(available[0]?.id || "");
    }).catch((e) => setError((e as Error).message));
    api("/v1/projects").then((data) => {
      const items: Project[] = data.items || [];
      setProjects(items);
      setProjectId(items[0]?.id || "");
    }).catch((e) => setError((e as Error).message)).finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    setCourses([]);
    setCourseId("");
    setAdmission(null);
    setAssignments([]);
    setAttempts({});
    if (!projectId) return;
    let current = true;
    setLoading(true);
    setError("");
    api(`/v1/education/projects/${projectId}/courses`).then((data) => {
      if (current) setCourses(data.items || []);
    }).catch((e) => { if (current) setError((e as Error).message); })
      .finally(() => { if (current) setLoading(false); });
    return () => { current = false; };
  }, [projectId]);

  useEffect(() => {
    setSubmitAttemptId("");
    setAdmission(null);
    setAssignments([]);
    setAttempts({});
    if (!courseId) return;
    let current = true;
    setLoading(true);
    setError("");
    api(`/v1/education/courses/${courseId}/assignments`).then((data) => {
      if (current) setAssignments(data.items || []);
    }).catch((e) => { if (current) setError((e as Error).message); })
      .finally(() => { if (current) setLoading(false); });
    return () => { current = false; };
  }, [courseId]);

  async function refreshAttempts(assignmentId: string) {
    const data: { items: Attempt[] } = await api(
      `/v1/education/assignments/${assignmentId}/attempts`,
      { cache: "no-store", signal: AbortSignal.timeout(15000) },
    );
    setAttempts((old) => ({ ...old, [assignmentId]: data.items }));
    return data.items;
  }

  function showAdmission(id: string, recovered: boolean) {
    setAdmission({ id, recovered });
    setSubmitAttemptId("");
    setSource("");
  }

  async function reconcileAdmission(assignmentId: string, attemptId: string) {
    const history = await refreshAttempts(assignmentId);
    const attempt = history.find((item) => item.id === attemptId);
    if (!attempt) {
      setError("The reserved attempt could not be confirmed. Check attempt history before submitting again.");
      return;
    }
    setUnconfirmedAttempts((old) => {
      const next = { ...old };
      delete next[assignmentId];
      return next;
    });
    if (attempt.submission_id) showAdmission(attempt.submission_id, true);
    else setError("No execution is linked yet. You can check history again or explicitly retry this same attempt.");
  }

  async function reserve(assignmentId: string) {
    setBusyId(assignmentId);
    setError("");
    try {
      await api(`/v1/education/assignments/${assignmentId}/attempts`, {
        method: "POST", body: JSON.stringify({}),
      });
      await refreshAttempts(assignmentId);
    } catch (e) { setError((e as Error).message); }
    finally { setBusyId(""); }
  }

  async function viewAttempts(assignmentId: string) {
    setBusyId(assignmentId);
    setError("");
    try {
      const unconfirmed = unconfirmedAttempts[assignmentId];
      if (unconfirmed) await reconcileAdmission(assignmentId, unconfirmed);
      else await refreshAttempts(assignmentId);
    } catch (e) { setError((e as Error).message); }
    finally { setBusyId(""); }
  }

  async function retryLegacyLink(link: LegacyLink) {
    if (link.projectId !== projectId) return;
    setBusyId(link.assignmentId);
    setError("");
    try {
      await api(`/v1/education/attempts/${link.attemptId}/submission`, {
        method: "PUT", body: JSON.stringify({ submissionId: link.submissionId }),
      });
      sessionStorage.removeItem("ca_education_pending_link");
      setLegacyLink(null);
      setSubmitAttemptId("");
      setSource("");
      await refreshAttempts(link.assignmentId);
    } catch (e) { setError((e as Error).message); }
    finally { setBusyId(""); }
  }

  async function submitCode(assignment: Assignment, attempt: Attempt) {
    if (!assignment.challenge_id || !projectId || !runtimeId || !source.trim() ||
        attempt.submission_id || unconfirmedAttempts[assignment.id] || legacyLink?.attemptId === attempt.id) return;
    setBusyId(assignment.id);
    setError("");
    setAdmission(null);
    try {
      const [language, ...versionParts] = runtimeId.split(":");
      let admitted: { id: string };
      try {
        admitted = await api("/v1/submissions", {
          method: "POST",
          signal: AbortSignal.timeout(15000),
          body: JSON.stringify({
            projectId, language, version: versionParts.join(":"), source,
            stdin: "", mode: "challenge", challengeId: assignment.challenge_id,
            educationAttemptId: attempt.id,
          }),
        });
        if (typeof admitted.id !== "string" || !admitted.id)
          throw new Error("Admission response is incomplete");
      } catch {
        setUnconfirmedAttempts((old) => ({ ...old, [assignment.id]: attempt.id }));
        try {
          await reconcileAdmission(assignment.id, attempt.id);
        } catch {
          setError("Admission could not be confirmed. Check attempt history before submitting again.");
        }
        return;
      }
      showAdmission(admitted.id, false);
      // A failed history read cannot undo an acknowledged admission. Mark the
      // local row linked while we wait for the authoritative history to refresh.
      setAttempts((old) => ({
        ...old,
        [assignment.id]: (old[assignment.id] ?? []).map((item) =>
          item.id === attempt.id ? { ...item, submission_id: admitted.id } : item),
      }));
      await refreshAttempts(assignment.id).catch(() => {
        setError("Execution admitted. Use View my attempts to refresh its status.");
      });
    } finally { setBusyId(""); }
  }

  return (
    <>
      <div className="page-title"><div>
        <h1>My learning</h1>
        <p>View enrolled courses, published assignments and your private attempt history.</p>
      </div><span className="pill">LEARNER WORKSPACE</span></div>
      <p className="muted">Reserve an attempt, then submit code. Admission and assignment linking are atomic; grades follow the execution verdict.</p>
      {error && <div className="error" role="alert">{error}</div>}
      {admission && <p role="status">
        {admission.recovered ? "Execution recovered from attempt history: " : "Execution admitted: "}
        <Link href={`/console/submissions/${admission.id}`}>{admission.id}</Link>
      </p>}
      {legacyLink?.projectId === projectId && <section className="panel" style={{ padding: 16, marginBottom: 16 }}>
        <p>An older submission still needs to be attached to its reserved attempt.</p>
        <button className="button" disabled={Boolean(busyId)}
          onClick={() => void retryLegacyLink(legacyLink)}>Retry linking submission</button>
      </section>}
      <section className="panel" style={{ padding: 16, marginBottom: 16 }}>
        <div className="form-row" style={{ flexWrap: "wrap" }}>
          <label>Project
            <select aria-label="Learning project" disabled={Boolean(busyId)} value={projectId} onChange={(e) => setProjectId(e.target.value)}>
              {projects.map((project) => <option key={project.id} value={project.id}>{project.name}</option>)}
            </select>
          </label>
          <label>Enrolled course
            <select aria-label="Enrolled course" disabled={Boolean(busyId)} value={courseId} onChange={(e) => setCourseId(e.target.value)}>
              <option value="">Select a course</option>
              {courses.map((course) => <option key={course.id} value={course.id}>{course.title}</option>)}
            </select>
          </label>
        </div>
        {loading && <p className="muted" role="status">Loading learning data…</p>}
        {!loading && !projects.length && <p className="muted">No projects available.</p>}
        {!loading && projectId && !courses.length && <p className="muted">No visible enrolled courses.</p>}
      </section>
      {courseId && <section className="panel">
        <div className="panel-head">PUBLISHED ASSIGNMENTS</div>
        {!loading && !assignments.length && <p className="muted" style={{ padding: 16 }}>No visible assignments.</p>}
        {assignments.map((assignment) => {
          const history = attempts[assignment.id];
          const remaining = Math.max(0, assignment.max_attempts - (history?.length ?? 0));
          const due = assignment.due_at ? new Date(assignment.due_at) : null;
          const expired = Boolean(due && due.getTime() <= Date.now());
          return <div key={assignment.id} style={{ padding: 16, borderBottom: "1px solid var(--border, #293345)" }}>
            <h3>{assignment.title}</h3>
            {assignment.instructions && <p>{assignment.instructions}</p>}
            <p className="muted">Maximum attempts: {assignment.max_attempts} · Deadline: {due ? due.toLocaleString() : "None"}</p>
            <div className="form-row" style={{ flexWrap: "wrap" }}>
              <button className="button" disabled={Boolean(busyId)} onClick={() => void viewAttempts(assignment.id)}>
                {busyId === assignment.id ? "Loading…" : "View my attempts"}
              </button>
              <button className="button primary" disabled={Boolean(busyId) || Boolean(unconfirmedAttempts[assignment.id]) || expired || Boolean(history && remaining === 0)}
                onClick={() => void reserve(assignment.id)}>Reserve attempt</button>
            </div>
            {expired && <p className="muted">Deadline has passed; new attempts are unavailable.</p>}
            {history && <div style={{ marginTop: 12 }}>
              <p className="muted">Used {history.length} of {assignment.max_attempts} attempts.</p>
              {!history.length ? <p className="muted">No attempts yet.</p> :
                <div className="table-wrap"><table><thead><tr><th>Attempt</th><th>Created</th><th>Execution</th><th>Result</th><th>Score</th></tr></thead>
                  <tbody>{history.map((attempt) => <tr key={attempt.id}>
                    <td>{attempt.attempt_number}</td><td>{new Date(attempt.submitted_at).toLocaleString()}</td>
                    <td>{attempt.submission_id
                      ? <Link href={`/console/submissions/${attempt.submission_id}`}>{attempt.execution_state || "Pending"}</Link>
                      : "Not linked"}</td>
                    <td>{attempt.verdict || "—"}</td>
                    <td>{attempt.override_score ?? attempt.score ?? "—"}</td>
                  </tr>)}</tbody></table></div>}
              {assignment.challenge_id && history.some((attempt) => !attempt.submission_id) && (
                <div className="panel" style={{ padding: 16, marginTop: 12 }}>
                  <h4>Submit code for a reserved attempt</h4>
                  <label>Unlinked attempt
                    <select aria-label="Reserved attempt" value={submitAttemptId}
                      onChange={(e) => setSubmitAttemptId(e.target.value)}>
                      <option value="">Select an attempt</option>
                      {history.filter((attempt) => !attempt.submission_id).map((attempt) =>
                        <option key={attempt.id} value={attempt.id}>Attempt {attempt.attempt_number}</option>)}
                    </select>
                  </label>
                  <label>Runtime
                    <select aria-label="Execution runtime" value={runtimeId} onChange={(e) => setRuntimeId(e.target.value)}>
                      {runtimes.map((runtime) =>
                        <option value={runtime.id} key={runtime.id}>{runtime.language} {runtime.version}</option>)}
                    </select>
                  </label>
                  <label>Solution source code
                    <textarea className="field" aria-label="Solution source code"
                      value={source} onChange={(e) => setSource(e.target.value)}
                      maxLength={65536} spellCheck={false}
                      style={{ display: "block", width: "100%", minHeight: 180, fontFamily: "monospace" }} />
                  </label>
                  <button className="button primary" disabled={Boolean(busyId) || Boolean(unconfirmedAttempts[assignment.id]) || legacyLink?.attemptId === submitAttemptId || !runtimeId || !source.trim() || !submitAttemptId}
                    onClick={() => {
                      const selected = history.find((attempt) => attempt.id === submitAttemptId);
                      if (selected && window.confirm("Submit this solution for judging?"))
                        void submitCode(assignment, selected);
                    }}>Submit for grading</button>
                </div>
              )}
            </div>}
          </div>;
        })}
      </section>}
    </>
  );
}
