import React, { useState, useEffect, useCallback } from "react";
import { safeGet, safeSet, safeSetRetry, safeDelete, safeList } from "./lib/storage.js";

const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36);

async function loadAssignments(code) {
  const keys = await safeList(`class:${code}:assignment:`, true);
  const items = (await Promise.all(keys.map((k) => safeGet(k, true)))).filter(Boolean).map((v) => JSON.parse(v));
  items.sort((a, b) => b.createdAt - a.createdAt);
  return items;
}

async function loadSubmissions(code, assignmentId) {
  const keys = await safeList(`class:${code}:submission:${assignmentId}:`, true);
  const items = (await Promise.all(keys.map((k) => safeGet(k, true)))).filter(Boolean).map((v) => JSON.parse(v));
  items.sort((a, b) => a.submittedAt - b.submittedAt);
  return items;
}

export function Panel({ title, onClose, accent, children }) {
  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center px-0 sm:px-6" style={{ background: "rgba(7,16,38,0.55)" }}>
      <div className="w-full sm:max-w-2xl max-h-[88vh] overflow-y-auto rounded-t-2xl sm:rounded-2xl" style={{ background: "#FFFCF6" }}>
        <div className="sticky top-0 flex items-center justify-between px-5 py-4" style={{ background: accent, borderTopLeftRadius: 16, borderTopRightRadius: 16 }}>
          <div className="font-extrabold text-lg" style={{ color: "#FFFCF6", fontFamily: "Fraunces, serif" }}>
            {title}
          </div>
          <button onClick={onClose} className="text-2xl leading-none" style={{ color: "#FFFCF6" }}>
            ×
          </button>
        </div>
        <div className="p-5">{children}</div>
      </div>
    </div>
  );
}

/* ================= TEACHER SIDE ================= */

export function TeacherClasswork({ code, onClose, colors }) {
  const [assignments, setAssignments] = useState(null);
  const [title, setTitle] = useState("");
  const [instructions, setInstructions] = useState("");
  const [posting, setPosting] = useState(false);
  const [err, setErr] = useState("");
  const [openId, setOpenId] = useState(null);
  const [submissions, setSubmissions] = useState({});
  const [gradeDrafts, setGradeDrafts] = useState({});
  const [counts, setCounts] = useState({}); // assignmentId -> number waiting to be graded

  const refreshCounts = useCallback(async () => {
    const keys = await safeList(`class:${code}:pending:`, true);
    const c = {};
    keys.forEach((k) => {
      const aid = k.slice(`class:${code}:pending:`.length).split(":")[0];
      c[aid] = (c[aid] || 0) + 1;
    });
    setCounts(c);
  }, [code]);

  const refresh = useCallback(async () => {
    setAssignments(await loadAssignments(code));
    refreshCounts();
  }, [code, refreshCounts]);

  useEffect(() => {
    refresh();
  }, [refresh]);

  const post = async () => {
    if (!title.trim()) return setErr("Give it a title.");
    setErr("");
    setPosting(true);
    const id = uid();
    const ok = await safeSetRetry(
      `class:${code}:assignment:${id}`,
      JSON.stringify({ id, title: title.trim(), instructions: instructions.trim(), createdAt: Date.now() }),
      true
    );
    setPosting(false);
    if (!ok) return setErr("Couldn't post — check your connection and try again.");
    setTitle("");
    setInstructions("");
    refresh();
  };

  const openAssignment = async (a) => {
    if (openId === a.id) {
      setOpenId(null);
      return;
    }
    setOpenId(a.id);
    const subs = await loadSubmissions(code, a.id);
    setSubmissions((prev) => ({ ...prev, [a.id]: subs }));
    const drafts = {};
    subs.forEach((s) => {
      drafts[s.pupilId] = { grade: s.grade ?? "", feedback: s.feedback ?? "" };
    });
    setGradeDrafts((prev) => ({ ...prev, ...drafts }));
  };

  const saveGrade = async (assignmentId, sub) => {
    const draft = gradeDrafts[sub.pupilId] || {};
    const updated = { ...sub, grade: draft.grade === "" || draft.grade === undefined ? null : Number(draft.grade), feedback: draft.feedback || "", gradedAt: Date.now() };
    const ok = await safeSetRetry(`class:${code}:submission:${assignmentId}:${sub.pupilId}`, JSON.stringify(updated), true);
    if (ok) {
      // graded, so it no longer needs the teacher's attention
      if (updated.grade !== null) await safeDelete(`class:${code}:pending:${assignmentId}:${sub.pupilId}`, true);
      setSubmissions((prev) => ({
        ...prev,
        [assignmentId]: prev[assignmentId].map((s) => (s.pupilId === sub.pupilId ? updated : s)),
      }));
      refreshCounts();
    }
  };

  const deleteAssignment = async (a) => {
    const subKeys = await safeList(`class:${code}:submission:${a.id}:`, true);
    await Promise.all(subKeys.map((k) => safeDelete(k, true)));
    const pendKeys = await safeList(`class:${code}:pending:${a.id}:`, true);
    await Promise.all(pendKeys.map((k) => safeDelete(k, true)));
    await safeDelete(`class:${code}:assignment:${a.id}`, true);
    setOpenId(null);
    refresh();
  };

  return (
    <Panel title="📋 Classwork & Homework" onClose={onClose} accent={colors.ink}>
      <div className="rounded-2xl p-4" style={{ background: "#fff", boxShadow: "0 2px 10px rgba(15,31,74,0.08)" }}>
        <div className="text-xs font-extrabold mb-2" style={{ color: colors.ink }}>
          POST NEW CLASSWORK
        </div>
        <input
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="Title — e.g. Fractions worksheet"
          className="w-full rounded-xl border px-3 py-2 outline-none text-sm"
          style={{ borderColor: "#E4DEC9" }}
        />
        <textarea
          value={instructions}
          onChange={(e) => setInstructions(e.target.value)}
          placeholder="Instructions for pupils…"
          rows={3}
          className="mt-2 w-full rounded-xl border px-3 py-2 outline-none text-sm resize-none"
          style={{ borderColor: "#E4DEC9" }}
        />
        {err && <div className="mt-2 text-xs font-semibold" style={{ color: colors.coral }}>{err}</div>}
        <button
          onClick={post}
          disabled={posting}
          className="mt-2 px-4 py-2 rounded-full text-xs font-extrabold disabled:opacity-60"
          style={{ background: colors.gold, color: colors.ink }}
        >
          {posting ? "Posting…" : "+ Post classwork"}
        </button>
      </div>

      <div className="mt-5 space-y-2">
        {assignments === null && <div className="text-xs" style={{ color: "#9A907A" }}>Loading…</div>}
        {assignments?.length === 0 && <div className="text-xs" style={{ color: "#9A907A" }}>Nothing posted yet.</div>}
        {assignments?.map((a) => {
          const subs = submissions[a.id] || [];
          const gradedCount = subs.filter((s) => s.grade !== null && s.grade !== undefined).length;
          const waiting = counts[a.id] || 0;
          return (
            <div key={a.id} className="rounded-xl overflow-hidden" style={{ background: "#fff", boxShadow: "0 2px 8px rgba(15,31,74,0.06)" }}>
              <button onClick={() => openAssignment(a)} className="w-full text-left px-4 py-3 flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="font-bold text-sm" style={{ color: colors.ink }}>
                    {a.title}
                  </div>
                  <div className="text-[11px]" style={{ color: "#9A907A" }}>
                    {openId === a.id ? `${subs.length} submission${subs.length === 1 ? "" : "s"}` : "Tap to see submissions"}
                    {openId === a.id && subs.length > 0 ? ` · ${gradedCount} graded` : ""}
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  {waiting > 0 && (
                    <span className="text-[11px] font-extrabold px-2 py-0.5 rounded-full" style={{ background: colors.gold, color: colors.ink }}>
                      {waiting} to grade
                    </span>
                  )}
                  <span style={{ color: colors.gold }}>{openId === a.id ? "▲" : "▼"}</span>
                </div>
              </button>
              {openId === a.id && (
                <div className="px-4 pb-4">
                  {a.instructions && (
                    <p className="text-xs mb-3 whitespace-pre-wrap" style={{ color: "#6B6250" }}>
                      {a.instructions}
                    </p>
                  )}
                  {subs.length === 0 && <div className="text-xs" style={{ color: "#9A907A" }}>No submissions yet.</div>}
                  <div className="space-y-3">
                    {subs.map((s) => (
                      <div key={s.pupilId} className="rounded-lg p-3" style={{ background: "#F8F6EE" }}>
                        <div className="flex items-center gap-2 text-xs font-bold" style={{ color: colors.ink }}>
                          <span className="text-base">{s.avatar}</span> {s.pupilName}
                          {(s.grade === null || s.grade === undefined) && (
                            <span className="text-[10px] px-1.5 py-0.5 rounded-full" style={{ background: colors.gold, color: colors.ink }}>
                              NEW
                            </span>
                          )}
                        </div>
                        <p className="mt-1 text-xs whitespace-pre-wrap" style={{ color: "#3B3626" }}>
                          {s.answerText}
                        </p>
                        <div className="mt-2 flex items-center gap-2 flex-wrap">
                          <input
                            type="number"
                            min="0"
                            max="100"
                            value={gradeDrafts[s.pupilId]?.grade ?? ""}
                            onChange={(e) =>
                              setGradeDrafts((prev) => ({ ...prev, [s.pupilId]: { ...prev[s.pupilId], grade: e.target.value } }))
                            }
                            placeholder="Grade"
                            className="w-20 rounded-lg border px-2 py-1 text-xs outline-none"
                            style={{ borderColor: "#E4DEC9" }}
                          />
                          <input
                            value={gradeDrafts[s.pupilId]?.feedback ?? ""}
                            onChange={(e) =>
                              setGradeDrafts((prev) => ({ ...prev, [s.pupilId]: { ...prev[s.pupilId], feedback: e.target.value } }))
                            }
                            placeholder="Feedback (optional)"
                            className="flex-1 min-w-[120px] rounded-lg border px-2 py-1 text-xs outline-none"
                            style={{ borderColor: "#E4DEC9" }}
                          />
                          <button
                            onClick={() => saveGrade(a.id, s)}
                            className="text-xs font-bold px-3 py-1.5 rounded-full"
                            style={{ background: colors.ink, color: colors.gold }}
                          >
                            Save
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                  <button onClick={() => deleteAssignment(a)} className="mt-3 text-xs font-bold" style={{ color: colors.coral }}>
                    Delete this classwork
                  </button>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </Panel>
  );
}

/* ================= PUPIL SIDE ================= */

export function PupilClasswork({ code, pupilId, pupilName, avatar, onClose, colors }) {
  const [assignments, setAssignments] = useState(null);
  const [mySubs, setMySubs] = useState({});
  const [drafts, setDrafts] = useState({});
  const [busyId, setBusyId] = useState(null);
  const [errId, setErrId] = useState(null);

  const refresh = useCallback(async () => {
    const items = await loadAssignments(code);
    setAssignments(items);
    const subs = {};
    await Promise.all(
      items.map(async (a) => {
        const v = await safeGet(`class:${code}:submission:${a.id}:${pupilId}`, true);
        if (v) subs[a.id] = JSON.parse(v);
      })
    );
    setMySubs(subs);
  }, [code, pupilId]);

  useEffect(() => {
    refresh();
  }, [refresh]);

  const submit = async (a) => {
    const answerText = (drafts[a.id] || "").trim();
    if (!answerText) return;
    setBusyId(a.id);
    setErrId(null);
    const record = { pupilId, pupilName, avatar, answerText, submittedAt: Date.now(), grade: null, feedback: "", gradedAt: null };
    const ok = await safeSetRetry(`class:${code}:submission:${a.id}:${pupilId}`, JSON.stringify(record), true);
    if (ok) {
      // tell the teacher there's something new to grade
      await safeSetRetry(
        `class:${code}:pending:${a.id}:${pupilId}`,
        JSON.stringify({ assignmentId: a.id, assignmentTitle: a.title, pupilId, pupilName, avatar, submittedAt: record.submittedAt }),
        true
      );
      setMySubs((prev) => ({ ...prev, [a.id]: record }));
    } else {
      setErrId(a.id);
    }
    setBusyId(null);
  };

  return (
    <Panel title="📋 Classwork & Homework" onClose={onClose} accent={colors.sky}>
      <div className="flex items-center justify-between gap-2 mb-3">
        <div className="text-xs" style={{ color: "#9A907A" }}>
          {avatar} {pupilName}
        </div>
        <button onClick={refresh} className="text-xs font-bold px-3 py-1 rounded-full" style={{ background: "#F1EEE3", color: colors.ink }}>
          ↻ Refresh
        </button>
      </div>
      {assignments === null && <div className="text-xs" style={{ color: "#9A907A" }}>Loading…</div>}
      {assignments?.length === 0 && <div className="text-sm" style={{ color: "#9A907A" }}>Nothing posted yet — check back soon!</div>}
      <div className="space-y-3">
        {assignments?.map((a) => {
          const sub = mySubs[a.id];
          return (
            <div key={a.id} className="rounded-xl p-4" style={{ background: "#fff", boxShadow: "0 2px 8px rgba(15,31,74,0.06)" }}>
              <div className="font-bold text-sm" style={{ color: colors.ink }}>
                {a.title}
              </div>
              {a.instructions && (
                <p className="mt-1 text-xs whitespace-pre-wrap" style={{ color: "#6B6250" }}>
                  {a.instructions}
                </p>
              )}
              {!sub ? (
                <>
                  <textarea
                    value={drafts[a.id] || ""}
                    onChange={(e) => setDrafts((prev) => ({ ...prev, [a.id]: e.target.value }))}
                    placeholder="Type your answer here…"
                    rows={3}
                    className="mt-2 w-full rounded-xl border px-3 py-2 outline-none text-sm resize-none"
                    style={{ borderColor: "#DCE6F5" }}
                  />
                  {errId === a.id && (
                    <div className="mt-1 text-xs font-semibold" style={{ color: colors.coral }}>
                      Couldn't send it — check your connection and tap Submit again. Your answer is still here.
                    </div>
                  )}
                  <button
                    onClick={() => submit(a)}
                    disabled={busyId === a.id}
                    className="mt-2 px-4 py-2 rounded-full text-xs font-extrabold disabled:opacity-60"
                    style={{ background: colors.sky, color: "#fff" }}
                  >
                    {busyId === a.id ? "Submitting…" : "Submit"}
                  </button>
                </>
              ) : (
                <div className="mt-2 rounded-lg p-3" style={{ background: "#F8F6EE" }}>
                  <div className="text-[11px] font-bold" style={{ color: "#9A907A" }}>
                    YOUR ANSWER — SUBMITTED ✓
                  </div>
                  <p className="mt-1 text-xs whitespace-pre-wrap" style={{ color: "#3B3626" }}>
                    {sub.answerText}
                  </p>
                  {sub.grade !== null && sub.grade !== undefined ? (
                    <div className="mt-2 text-xs font-bold" style={{ color: colors.grass }}>
                      Grade: {sub.grade}/100{sub.feedback ? ` — ${sub.feedback}` : ""}
                    </div>
                  ) : (
                    <div className="mt-2 text-xs" style={{ color: "#9A907A" }}>
                      Your teacher will grade it soon. Tap Refresh later to see your grade.
                    </div>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </Panel>
  );
}
