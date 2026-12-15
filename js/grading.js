"use strict";
/* Offline Test System: marking rules. */
var OTS = OTS || {};

/* Normalise text for comparing fill-in answers: ignore case, extra spaces,
   quotes at the start and punctuation at the end. */
OTS.norm = function (s) {
  return String(s === null || s === undefined ? "" : s)
    .normalize("NFKC").toLowerCase().replace(/\s+/g, " ").trim()
    .replace(/^["'`]+|[.,;:!?'"`]+$/g, "").trim();
};

OTS.isAnswered = function (q, a) {
  if (q.type === "mcq" || q.type === "tf") return Number.isInteger(a);
  if (q.type === "multi") return Array.isArray(a) && a.length > 0;
  return typeof a === "string" && a.trim() !== "";
};

OTS.fillMatches = function (accepted, given) {
  const g = OTS.norm(given);
  if (!g) return false;
  const gn = Number(g.replace(/,/g, ""));
  return accepted.some(function (a) {
    const n = OTS.norm(a);
    if (n === g) return true;
    const an = Number(n.replace(/,/g, ""));
    return n !== "" && Number.isFinite(an) && Number.isFinite(gn) && an === gn;
  });
};

/* Returns { m: marks, s: status } where status is correct | wrong | blank | review */
OTS.gradeQuestion = function (test, q, a) {
  const max = q.marks || 1;
  if (!OTS.isAnswered(q, a)) return { m: 0, s: "blank" };
  if (q.type === "mcq" || q.type === "tf") return a === q.answer ? { m: max, s: "correct" } : { m: 0, s: "wrong" };
  if (q.type === "multi") {
    const given = Array.from(new Set(a)).sort(function (x, y) { return x - y; });
    const ok = given.length === q.answer.length && given.every(function (v, i) { return v === q.answer[i]; });
    return ok ? { m: max, s: "correct" } : { m: 0, s: "wrong" };
  }
  if (OTS.fillMatches(q.answer, a)) return { m: max, s: "correct" };
  return { m: 0, s: test.reviewFill ? "review" : "wrong" };
};

OTS.gradeAll = function (test, answers) {
  const auto = {};
  let total = 0, max = 0;
  test.questions.forEach(function (q) {
    const g = OTS.gradeQuestion(test, q, answers[q.id]);
    auto[q.id] = g;
    total += g.m;
    max += q.marks || 1;
  });
  return { auto: auto, total: OTS.round2(total), max: OTS.round2(max) };
};

/* Final score of a stored result, including any marks the teacher changed by hand. */
OTS.scoreOf = function (r) {
  let total = 0, pending = 0;
  Object.keys(r.auto).forEach(function (qid) {
    const ov = r.overrides && r.overrides[qid];
    if (typeof ov === "number") total += ov;
    else { total += r.auto[qid].m; if (r.auto[qid].s === "review") pending++; }
  });
  total = OTS.round2(total);
  return { total: total, max: r.max, pct: r.max ? Math.round((total / r.max) * 1000) / 10 : 0, pending: pending };
};

/* Full marks on a question after any teacher changes (used for question analysis). */
OTS.marksFor = function (r, qid) {
  const ov = r.overrides && r.overrides[qid];
  if (typeof ov === "number") return ov;
  return r.auto[qid] ? r.auto[qid].m : 0;
};

OTS.answerText = function (q, a) {
  if (!OTS.isAnswered(q, a)) return "(no answer)";
  if (q.type === "mcq" || q.type === "tf") return q.options[a] === undefined ? "(invalid)" : q.options[a];
  if (q.type === "multi") return a.map(function (i) { return q.options[i]; }).filter(Boolean).join(", ");
  return String(a);
};
OTS.correctText = function (q) {
  if (q.type === "mcq" || q.type === "tf") return q.options[q.answer];
  if (q.type === "multi") return q.answer.map(function (i) { return q.options[i]; }).join(", ");
  return q.answer.join("  /  ");
};
