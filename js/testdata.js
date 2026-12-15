"use strict";
/* Offline Test System: test and result data, validation, import and export.
   Everything read from a file is treated as untrusted and cleaned here. */
var OTS = OTS || {};

OTS.TYPES = { mcq: "Multiple choice", multi: "Multiple select", tf: "True / False", fill: "Fill in the blank" };
OTS.LIMITS = { maxQuestions: 500 };

/* ---------- stored data ---------- */
OTS.getTests = function () { return OTS.store.get("tests", []); };
OTS.saveTests = function (t) { OTS.store.set("tests", t); };
OTS.getResults = function () { return OTS.store.get("results", []); };
OTS.saveResults = function (r) { OTS.store.set("results", r); };
OTS._remoteTests = OTS._remoteTests || {};
OTS.findTest = function (id) {
  return OTS._remoteTests[id] || OTS.getTests().find(function (t) { return t.id === id; });
};

OTS.newTest = function () {
  return {
    id: OTS.uid(), source: "created", title: "Untitled test", subject: "", instructions: "",
    durationMinutes: 0, shuffleQuestions: true, shuffleOptions: true, passMark: 50,
    showResult: "score", reviewFill: true, visible: false, questions: [], updatedAt: Date.now()
  };
};

/* ---------- questions ---------- */
OTS.cleanQuestion = function (q, i, label) {
  label = label || "Question " + (i + 1);
  if (!q || typeof q !== "object") throw new Error(label + " is not valid");
  const type = String(q.type || "");
  if (!OTS.TYPES[type]) throw new Error(label + ': unknown type "' + type + '"');
  const text = String(q.text === undefined || q.text === null ? "" : q.text).trim().slice(0, 2000);
  if (!text) throw new Error(label + " has no question text");
  let marks = Number(q.marks);
  if (!(marks > 0)) marks = 1;
  marks = Math.min(100, OTS.round2(marks));
  const id = typeof q.id === "string" && /^[A-Za-z0-9_-]{1,40}$/.test(q.id) ? q.id : "q" + OTS.uid() + i;
  const out = { id: id, type: type, text: text, marks: marks, options: [], answer: null };
  if (q.answer === undefined || q.answer === null) throw new Error(label + ": no correct answer is set");

  if (type === "mcq" || type === "multi") {
    const opts = Array.isArray(q.options)
      ? q.options.map(function (o) { return String(o === null || o === undefined ? "" : o).trim().slice(0, 500); }) : [];
    if (opts.length < 2 || opts.length > 8) throw new Error(label + ": needs between 2 and 8 options");
    if (opts.some(function (o) { return !o; })) throw new Error(label + ": options cannot be empty");
    out.options = opts;
    if (type === "mcq") {
      const a = Number(q.answer);
      if (!Number.isInteger(a) || a < 0 || a >= opts.length) throw new Error(label + ": the correct option is not valid");
      out.answer = a;
    } else {
      const list = Array.isArray(q.answer) ? q.answer.map(Number) : [];
      const set = Array.from(new Set(list)).filter(function (n) { return Number.isInteger(n) && n >= 0 && n < opts.length; })
        .sort(function (x, y) { return x - y; });
      if (!set.length) throw new Error(label + ": choose at least one correct option");
      out.answer = set;
    }
  } else if (type === "tf") {
    out.options = ["True", "False"];
    let a = q.answer;
    if (typeof a === "boolean") a = a ? 0 : 1;
    a = Number(a);
    if (a !== 0 && a !== 1) throw new Error(label + ": the answer must be True or False");
    out.answer = a;
  } else {
    const list = (Array.isArray(q.answer) ? q.answer : [q.answer])
      .map(function (s) { return String(s === null || s === undefined ? "" : s).trim().slice(0, 200); })
      .filter(Boolean);
    if (!list.length) throw new Error(label + ": add at least one accepted answer");
    out.answer = list;
  }
  return out;
};

/* ---------- whole tests ---------- */
OTS.sanitizeTest = function (raw) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new Error("This file is not a test file.");
  let key = raw.key;
  if (typeof key === "string") {
    try { key = OTS.decode(key); } catch (e) { throw new Error("The answer key in this file is damaged."); }
  }
  const qs = Array.isArray(raw.questions) ? raw.questions : null;
  if (!qs || !qs.length) throw new Error("No questions were found in this file.");
  if (qs.length > OTS.LIMITS.maxQuestions) throw new Error("Too many questions (the limit is " + OTS.LIMITS.maxQuestions + ").");

  const seen = new Set();
  const questions = qs.map(function (q, i) {
    const src = Object.assign({}, q);
    if (src.answer === undefined && key && typeof key === "object") src.answer = key[src.id];
    const c = OTS.cleanQuestion(src, i);
    while (seen.has(c.id)) c.id = "q" + OTS.uid() + i + "x";
    seen.add(c.id);
    return c;
  });

  const num = function (v, d, lo, hi) { const n = Number(v); return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : d; };
  const title = String(raw.title || "").trim().slice(0, 200) || "Untitled test";
  return {
    id: typeof raw.id === "string" && /^[A-Za-z0-9_-]{1,60}$/.test(raw.id) ? raw.id : OTS.uid(),
    source: raw.source === "loaded" ? "loaded" : "created",
    title: title,
    subject: String(raw.subject || "").trim().slice(0, 120),
    instructions: String(raw.instructions || "").trim().slice(0, 2000),
    durationMinutes: Math.round(num(raw.durationMinutes, 0, 0, 600)),
    shuffleQuestions: raw.shuffleQuestions !== false,
    shuffleOptions: raw.shuffleOptions !== false,
    passMark: num(raw.passMark, 50, 0, 100),
    showResult: ["score", "answers", "none"].indexOf(raw.showResult) >= 0 ? raw.showResult : "score",
    reviewFill: raw.reviewFill !== false,
    visible: raw.visible !== false,
    questions: questions,
    updatedAt: Date.now()
  };
};

/* The file given to students. Correct answers are packed into an encoded "key"
   so they are not readable if the file is opened in a text editor. This hides
   answers from casual viewing only; it is not secure against a determined student. */
OTS.exportTest = function (test) {
  const key = {};
  const questions = test.questions.map(function (q) {
    key[q.id] = q.answer;
    return { id: q.id, type: q.type, text: q.text, marks: q.marks, options: q.options };
  });
  return {
    format: "offline-test", version: 1, id: test.id, title: test.title, subject: test.subject,
    instructions: test.instructions, durationMinutes: test.durationMinutes,
    shuffleQuestions: test.shuffleQuestions, shuffleOptions: test.shuffleOptions,
    passMark: test.passMark, showResult: test.showResult, reviewFill: test.reviewFill,
    questions: questions, key: OTS.encode(key)
  };
};

/* ---------- CSV import ---------- */
OTS.CSV_TEMPLATE =
  "type,question,option1,option2,option3,option4,option5,option6,answer,marks\r\n" +
  "mcq,What is a database?,A place to store and organise information,A language used to style web pages,Software used to write code,A web browser,,,A,1\r\n" +
  "multi,\"Which of these are code editors? (Select all that apply)\",Visual Studio Code,Sublime Text,Wix,Squarespace,,,A;B,2\r\n" +
  "tf,CSS is used to style web pages.,,,,,,,TRUE,1\r\n" +
  "fill,SQL is a special language used to ______ a database.,,,,,,,query,1\r\n" +
  "fill,Which HTML tag creates the largest heading?,,,,,,,<h1>|h1,1\r\n";

OTS.normType = function (s) {
  const t = String(s || "").toLowerCase().replace(/[^a-z]/g, "");
  if (["mcq", "mc", "multiplechoice", "single"].indexOf(t) >= 0) return "mcq";
  if (["multi", "multiselect", "multipleselect", "checkbox"].indexOf(t) >= 0) return "multi";
  if (["tf", "truefalse", "trueorfalse"].indexOf(t) >= 0) return "tf";
  if (["fill", "fillin", "fillintheblank", "blank", "shortanswer"].indexOf(t) >= 0) return "fill";
  return t;
};

OTS.questionsFromCSV = function (text) {
  const rows = OTS.parseCSV(text);
  const errors = [];
  if (rows.length < 2) return { questions: [], errors: ["The file has no question rows."] };
  const head = rows[0].map(function (c) { return c.trim().toLowerCase(); });
  const iType = head.indexOf("type"), iQ = head.indexOf("question"), iAns = head.indexOf("answer"), iMarks = head.indexOf("marks");
  const optCols = [];
  head.forEach(function (c, i) { if (/^option\s*\d+$/.test(c)) optCols.push(i); });
  if (iType < 0 || iQ < 0 || iAns < 0) {
    return { questions: [], errors: ["The first row must have the headings: type, question, option1 ... option6, answer, marks."] };
  }
  const questions = [];
  rows.slice(1).forEach(function (r, n) {
    const label = "Row " + (n + 2);
    try {
      const type = OTS.normType(r[iType]);
      const ans = String(r[iAns] || "").trim();
      const opts = optCols.map(function (i) { return String(r[i] || "").trim(); }).filter(Boolean);
      const q = { type: type, text: r[iQ], marks: iMarks >= 0 && String(r[iMarks] || "").trim() ? Number(r[iMarks]) : 1 };
      const toIdx = function (tok) {
        tok = tok.trim();
        if (/^[a-hA-H]$/.test(tok)) return tok.toUpperCase().charCodeAt(0) - 65;
        if (/^[1-8]$/.test(tok)) return Number(tok) - 1;
        const at = opts.findIndex(function (o) { return o.toLowerCase() === tok.toLowerCase(); });
        if (at < 0) throw new Error(label + ': answer "' + tok + '" does not match any option');
        return at;
      };
      if (type === "mcq") { q.options = opts; q.answer = toIdx(ans); }
      else if (type === "multi") { q.options = opts; q.answer = ans.split(/[;|]/).filter(function (s) { return s.trim(); }).map(toIdx); }
      else if (type === "tf") {
        if (/^(true|t|yes|y|1)$/i.test(ans)) q.answer = 0;
        else if (/^(false|f|no|n|0)$/i.test(ans)) q.answer = 1;
        else throw new Error(label + ": a true/false answer must be TRUE or FALSE");
      } else if (type === "fill") q.answer = ans.split("|").map(function (s) { return s.trim(); }).filter(Boolean);
      else throw new Error(label + ': unknown type "' + (r[iType] || "") + '"');
      questions.push(OTS.cleanQuestion(q, questions.length, label));
    } catch (e) { errors.push(e.message); }
  });
  return { questions: questions, errors: errors };
};

/* ---------- results ---------- */
/* The part of a result covered by the submission code. */
OTS.canon = function (r) {
  const ents = function (o) { return Object.keys(o).sort().map(function (k) { return [k, o[k]]; }); };
  return JSON.stringify([r.testId, r.name, r.index, r.startedAt, r.submittedAt, r.max,
    r.tabLeaves | 0, r.autoSubmitted ? 1 : 0, ents(r.answers), ents(r.auto)]);
};

OTS.sanitizeResult = function (raw, opts) {
  opts = opts || {};
  if (!raw || typeof raw !== "object" || Array.isArray(raw) || (raw.format !== "offline-test-result" && !opts.internal)) {
    throw new Error("This is not a result file.");
  }
  const str = function (v, max) { return String(v === null || v === undefined ? "" : v).slice(0, max); };
  const idRe = /^[A-Za-z0-9_-]{1,60}$/;
  const testId = str(raw.testId, 60);
  if (!idRe.test(testId)) throw new Error("The test ID in this result file is not valid.");
  const name = str(raw.name, 120).trim(), index = str(raw.index, 60).trim();
  if (!name || !index) throw new Error("The student name or index number is missing.");
  const submittedAt = Number(raw.submittedAt);
  if (!Number.isFinite(submittedAt)) throw new Error("The submission time is missing.");
  const max = Number(raw.max);
  if (!(max >= 0) || !Number.isFinite(max)) throw new Error("The total marks are missing.");

  const auto = {};
  Object.keys(raw.auto || {}).forEach(function (k) {
    const v = raw.auto[k];
    if (!idRe.test(k) || !v || !(Number(v.m) >= 0) || ["correct", "wrong", "blank", "review"].indexOf(v.s) < 0) {
      throw new Error("The marks in this result file are damaged.");
    }
    auto[k] = { m: Number(v.m), s: v.s };
  });
  const answers = {};
  Object.keys(raw.answers || {}).forEach(function (k) {
    const v = raw.answers[k];
    const ok = idRe.test(k) && (Number.isInteger(v) || typeof v === "string" ||
      (Array.isArray(v) && v.every(Number.isInteger)));
    if (!ok) throw new Error("The answers in this result file are damaged.");
    answers[k] = typeof v === "string" ? v.slice(0, 2000) : v;
  });

  const clean = {
    testId: testId, testTitle: str(raw.testTitle, 200), name: name, index: index,
    startedAt: Number.isFinite(Number(raw.startedAt)) ? Number(raw.startedAt) : submittedAt,
    submittedAt: submittedAt, max: max, auto: auto, answers: answers,
    tabLeaves: Number.isInteger(raw.tabLeaves) && raw.tabLeaves >= 0 ? raw.tabLeaves : 0,
    autoSubmitted: raw.autoSubmitted === true, code: str(raw.code, 30), overrides: {}
  };
  if (opts.keepOverrides && raw.overrides && typeof raw.overrides === "object") {
    Object.keys(raw.overrides).forEach(function (k) {
      const n = Number(raw.overrides[k]);
      if (idRe.test(k) && Number.isFinite(n) && n >= 0) clean.overrides[k] = n;
    });
  }
  clean.verified = clean.code !== "" && clean.code === OTS.code(OTS.canon(clean));
  clean.importedAt = Date.now();
  /* every stored result gets its own ID, because a tampered copy can share the original's code */
  clean.rid = opts.internal && typeof raw.rid === "string" && idRe.test(raw.rid) ? raw.rid : OTS.uid() + Math.random().toString(36).slice(2, 5);
  return clean;
};

/* Two results are the same only if every protected field matches, not just the code. */
OTS.sameResult = function (a, b) { return a.code === b.code && OTS.canon(a) === OTS.canon(b); };
