"use strict";
/* Offline Test System: teacher side (PIN, tests, question editor, results). */
(function () {
  const h = OTS.h;
  const V = OTS.views;

  /* ---------- PIN ---------- */
  OTS.pinHash = function (pin) { return OTS.hash("pin|" + pin).toString(36); };
  OTS.isUnlocked = function () {
    try { return sessionStorage.getItem("ots_unlocked") === "1"; } catch (e) { return !!OTS._unlocked; }
  };
  OTS.unlock = function () { OTS._unlocked = true; try { sessionStorage.setItem("ots_unlocked", "1"); } catch (e) { /* ignore */ } };
  OTS.lock = function () { OTS._unlocked = false; try { sessionStorage.removeItem("ots_unlocked"); } catch (e) { /* ignore */ } };

  V.teacherLogin = function () {
    if (OTS.isUnlocked()) { OTS.state = { view: "teacherDash", tab: "tests" }; return V.teacherDash(OTS.state); }
    const saved = OTS.store.get("pin", null);
    const pinIn = h("input", { type: "password", id: "pin", autocomplete: "off", required: true, minlength: "4" });
    const pin2 = saved ? null : h("input", { type: "password", id: "pin2", autocomplete: "off", required: true, minlength: "4" });
    const msg = h("p", { class: "error", role: "alert" });
    return h("section", { class: "panel narrow" },
      h("button", { class: "btn ghost", onclick: function () { OTS.go("home"); } }, "← Back"),
      h("h1", null, "Teacher area"),
      h("form", { class: "card", onsubmit: function (e) {
        e.preventDefault();
        const p = pinIn.value;
        if (saved) {
          if (OTS.pinHash(p) !== saved) { msg.textContent = "Wrong PIN."; return; }
        } else {
          if (p.length < 4) { msg.textContent = "Use at least 4 characters."; return; }
          if (p !== pin2.value) { msg.textContent = "The two PINs do not match."; return; }
          OTS.store.set("pin", OTS.pinHash(p));
        }
        OTS.unlock();
        OTS.go("teacherDash", { tab: "tests" });
      } },
        h("p", { class: "muted" }, saved ? "Enter your PIN to open the teacher area." : "First time here? Create a PIN. It keeps students out of the teacher area on this device."),
        h("div", { class: "field" }, h("label", { for: "pin" }, saved ? "PIN" : "Create a PIN"), pinIn),
        pin2 ? h("div", { class: "field" }, h("label", { for: "pin2" }, "Repeat PIN"), pin2) : null,
        msg,
        h("button", { class: "btn primary", type: "submit" }, saved ? "Open" : "Create PIN and open")),
      saved ? h("button", { class: "btn ghost", onclick: function () {
        if (confirm("Reset the PIN? This DELETES all tests and results stored on this device. Export a backup first if you need them.")) {
          OTS.store.clearAll(); OTS.lock(); OTS.toast("Teacher data erased. You can create a new PIN.", "info"); OTS.go("teacherLogin");
        }
      } }, "Forgot PIN?") : null);
  };

  V.teacherDash = function (st) {
    const tab = st.tab || "tests";
    const tabs = [["tests", "Tests"], ["results", "Results"], ["settings", "Settings"]];
    return h("section", { class: "panel wide" },
      h("div", { class: "row between" },
        h("h1", null, "Teacher area"),
        h("button", { class: "btn secondary", onclick: function () { OTS.lock(); OTS.go("home"); } }, "Lock & exit")),
      h("div", { class: "tabs", role: "tablist" }, tabs.map(function (t) {
        return h("button", { class: "tab" + (t[0] === tab ? " active" : ""), role: "tab", "aria-selected": t[0] === tab ? "true" : "false",
          onclick: function () { OTS.go("teacherDash", { tab: t[0] }); } }, t[1]);
      })),
      tab === "tests" ? testsTab(st) : tab === "results" ? resultsTab(st) : settingsTab(st));
  };

  function totalMarks(t) { return OTS.round2(t.questions.reduce(function (s, q) { return s + q.marks; }, 0)); }

  /* ---------- Tests tab ---------- */
  function testsTab() {
    const tests = OTS.getTests();

    async function onImport(e) {
      const f = e.target.files[0];
      e.target.value = "";
      if (!f) return;
      try {
        const text = (await f.text()).replace(/^﻿/, "").trim();
        const name = f.name.replace(/\.[^.]+$/, "");
        let test, notes = [];
        if (text.charAt(0) === "{" || text.charAt(0) === "[") {
          let raw;
          try { raw = JSON.parse(text); } catch (err) { throw new Error("This file is not valid JSON."); }
          if (Array.isArray(raw)) raw = { title: name, questions: raw };
          test = OTS.sanitizeTest(raw);
        } else {
          const res = OTS.questionsFromCSV(text);
          if (!res.questions.length) throw new Error(res.errors[0] || "No questions were found in this file.");
          notes = res.errors;
          test = Object.assign(OTS.newTest(), { title: name || "Imported test", questions: res.questions });
        }
        test.source = "created";
        test.visible = false;
        const all = OTS.getTests();
        const dup = all.findIndex(function (t) { return t.id === test.id; });
        if (dup >= 0) {
          if (confirm('A test called "' + all[dup].title + '" with the same ID is already here. OK = replace it, Cancel = keep both.')) all[dup] = test;
          else { test.id = OTS.uid(); test.title += " (copy)"; all.push(test); }
        } else all.push(test);
        OTS.saveTests(all);
        if (notes.length) alert(notes.length + " row(s) were skipped:\n\n" + notes.slice(0, 10).join("\n") + (notes.length > 10 ? "\n..." : ""));
        OTS.toast("Imported " + test.questions.length + " question(s).", "ok");
        OTS.go("teacherEdit", { testId: test.id });
      } catch (err) { OTS.toast(err.message || "Could not import that file.", "error"); }
    }
    const fileIn = h("input", { type: "file", accept: ".csv,.json,text/csv,application/json", class: "hidden", onchange: onImport });

    return h("div", null,
      h("div", { class: "row wrap" },
        h("button", { class: "btn primary", onclick: function () {
          const t = OTS.newTest(); const all = OTS.getTests(); all.push(t); OTS.saveTests(all);
          OTS.go("teacherEdit", { testId: t.id, editQ: "new" });
        } }, "+ New test"),
        h("button", { class: "btn secondary", onclick: function () { fileIn.click(); } }, "Import questions (CSV or JSON)"),
        h("button", { class: "btn ghost", onclick: function () {
          OTS.download("question-template.csv", "﻿" + OTS.CSV_TEMPLATE, "text/csv");
        } }, "Download CSV template"),
        fileIn),
      tests.length === 0 ? h("p", { class: "muted pad" }, "No tests yet. Create one, or import a CSV file of questions.") :
        h("div", { class: "list" }, tests.map(function (t) {
          const serverCode = OTS.store.get("lan_code_" + t.id, "");
          return h("div", { class: "item col" },
            h("div", { class: "row between wrap" },
              h("div", { class: "grow" }, h("strong", null, t.title),
                h("div", { class: "muted" }, t.questions.length + " questions · " + totalMarks(t) + " marks · " +
                  (t.durationMinutes ? t.durationMinutes + " min" : "no time limit") + (t.source === "loaded" ? " · loaded from file" : ""))),
              h("label", { class: "inline" },
                h("input", { type: "checkbox", checked: t.visible !== false, onchange: function (e) {
                  const all = OTS.getTests(); const x = all.find(function (z) { return z.id === t.id; });
                  if (x) { x.visible = e.target.checked; OTS.saveTests(all); }
                } }), " Open for students on this device")),
            serverCode ? h("p", { class: "muted" }, "LAN test code for students: ", h("strong", null, serverCode)) : null,
            h("div", { class: "row wrap" },
              h("button", { class: "btn", onclick: function () { OTS.go("teacherEdit", { testId: t.id }); } }, "Edit"),
              h("button", { class: "btn primary", onclick: async function () {
                if (!t.questions.length) { OTS.toast("Add at least one question before publishing.", "error"); return; }
                try {
                  const response = await OTS.api("/api/tests", {
                    method: "POST",
                    admin: true,
                    body: JSON.stringify({ test: OTS.exportTest(t) })
                  });
                  OTS.store.set("lan_code_" + t.id, response.code);
                  OTS.toast("Published. Students can enter code " + response.code + ".", "ok");
                  OTS.go("teacherDash", { tab: "tests" });
                } catch (err) {
                  OTS.toast(err.message || "Could not publish the test to the host.", "error");
                }
              } }, serverCode ? "Update on host" : "Publish to LAN"),
              h("button", { class: "btn secondary", onclick: function () {
                if (!t.questions.length) { OTS.toast("Add at least one question before exporting.", "error"); return; }
                OTS.download(OTS.slug(t.title) + "-test.json", JSON.stringify(OTS.exportTest(t), null, 2));
              } }, "Export test file"),
              h("button", { class: "btn secondary", onclick: function () {
                const all = OTS.getTests();
                const copy = JSON.parse(JSON.stringify(t));
                copy.id = OTS.uid(); copy.title = t.title + " (copy)"; copy.visible = false; copy.source = "created";
                all.push(copy); OTS.saveTests(all); OTS.go("teacherDash", { tab: "tests" });
              } }, "Duplicate"),
              h("button", { class: "btn danger-outline", onclick: function () {
                if (!confirm('Delete "' + t.title + '"? Results already collected are kept.')) return;
                OTS.saveTests(OTS.getTests().filter(function (x) { return x.id !== t.id; }));
                OTS.go("teacherDash", { tab: "tests" });
              } }, "Delete")));
        })),
      h("div", { class: "notice" }, h("strong", null, "Sharing a test: "), "publish it to the LAN host and give students the 6-digit code, or export the test file to share it manually."));
  }

  /* ---------- Test editor ---------- */
  function field(label, input, hint) {
    return h("div", { class: "field" }, h("label", null, label), input, hint ? h("small", { class: "muted" }, hint) : null);
  }

  V.teacherEdit = function (st) {
    const tests = OTS.getTests();
    const test = tests.find(function (t) { return t.id === st.testId; });
    if (!test) return h("section", { class: "panel" }, h("p", null, "Test not found."),
      h("button", { class: "btn", onclick: function () { OTS.go("teacherDash", { tab: "tests" }); } }, "Back"));
    const persist = function () { test.updatedAt = Date.now(); OTS.saveTests(tests); };
    const rerender = function () { OTS.render(true); };

    const text = function (key, attrs) {
      return h("input", Object.assign({ type: "text", value: test[key], oninput: function (e) { test[key] = e.target.value; persist(); },
        onchange: function (e) { if (key === "title" && !e.target.value.trim()) { test.title = "Untitled test"; e.target.value = test.title; persist(); } } }, attrs));
    };
    const num = function (key, lo, hi) {
      return h("input", { type: "number", min: lo, max: hi, step: "1", value: test[key], onchange: function (e) {
        let n = Number(e.target.value); if (!Number.isFinite(n)) n = lo;
        n = Math.min(hi, Math.max(lo, Math.round(n))); test[key] = n; e.target.value = n; persist();
      } });
    };
    const check = function (key, label, hint) {
      return h("label", { class: "check" }, h("input", { type: "checkbox", checked: !!test[key], onchange: function (e) { test[key] = e.target.checked; persist(); } }),
        h("span", null, label, hint ? h("small", { class: "muted block" }, hint) : null));
    };

    const settings = h("div", { class: "card" },
      h("h2", null, "Test settings"),
      h("div", { class: "form-grid" },
        field("Title", text("title", { maxlength: "200" })),
        field("Subject / class", text("subject", { maxlength: "120" })),
        field("Time limit (minutes, 0 = no limit)", num("durationMinutes", 0, 600)),
        field("Pass mark (%)", num("passMark", 0, 100)),
        field("After submitting, students see", h("select", { value: test.showResult, onchange: function (e) { test.showResult = e.target.value; persist(); } },
          h("option", { value: "score" }, "Score only"),
          h("option", { value: "answers" }, "Score and correct answers"),
          h("option", { value: "none" }, "Nothing (teacher shares results)")))),
      field("Instructions for students", h("textarea", { rows: "3", maxlength: "2000", value: test.instructions, oninput: function (e) { test.instructions = e.target.value; persist(); } })),
      h("div", { class: "checks" },
        check("shuffleQuestions", "Shuffle question order for each student"),
        check("shuffleOptions", "Shuffle the options of multiple-choice questions"),
        check("reviewFill", "Flag fill-in answers that do not match for me to check", "Recommended. Otherwise unmatched fill-in answers are marked wrong straight away."),
        check("visible", "Open for students on this device", "Turn on only if students take the test on this same computer.")));

    /* question list */
    const items = test.questions.map(function (q, i) {
      if (st.editQ === i) return h("div", { class: "item col" }, questionForm(test, i, persist, rerender, st));
      return h("div", { class: "item" },
        h("div", { class: "grow" },
          h("div", null, h("span", { class: "chip" }, OTS.TYPES[q.type]), " ", h("strong", null, (i + 1) + ". "), q.text.length > 140 ? q.text.slice(0, 140) + "…" : q.text),
          h("div", { class: "muted" }, "Answer: " + OTS.correctText(q) + " · " + q.marks + (q.marks === 1 ? " mark" : " marks"))),
        h("div", { class: "row wrap tight" },
          h("button", { class: "btn small", "aria-label": "Move up", disabled: i === 0, onclick: function () {
            test.questions.splice(i - 1, 0, test.questions.splice(i, 1)[0]); persist(); rerender(); } }, "↑"),
          h("button", { class: "btn small", "aria-label": "Move down", disabled: i === test.questions.length - 1, onclick: function () {
            test.questions.splice(i + 1, 0, test.questions.splice(i, 1)[0]); persist(); rerender(); } }, "↓"),
          h("button", { class: "btn small", onclick: function () { st.editQ = i; rerender(); } }, "Edit"),
          h("button", { class: "btn small danger-outline", onclick: function () {
            if (confirm("Delete question " + (i + 1) + "?")) { test.questions.splice(i, 1); persist(); rerender(); } } }, "Delete")));
    });

    return h("section", { class: "panel wide" },
      h("button", { class: "btn ghost", onclick: function () { OTS.go("teacherDash", { tab: "tests" }); } }, "← Back to tests"),
      h("h1", null, "Edit test"),
      settings,
      h("div", { class: "card" },
        h("div", { class: "row between wrap" },
          h("h2", null, "Questions (" + test.questions.length + ", " + totalMarks(test) + " marks)"),
          st.editQ === "new" ? null : h("button", { class: "btn primary", onclick: function () { st.editQ = "new"; rerender(); } }, "+ Add question")),
        h("div", { class: "list" }, items),
        st.editQ === "new" ? h("div", { class: "item col" }, questionForm(test, null, persist, rerender, st)) : null,
        test.questions.length === 0 && st.editQ !== "new" ? h("p", { class: "muted" }, "No questions yet.") : null),
      h("div", { class: "row wrap" },
        h("button", { class: "btn secondary", onclick: function () {
          if (!test.questions.length) { OTS.toast("Add at least one question first.", "error"); return; }
          OTS.download(OTS.slug(test.title) + "-test.json", JSON.stringify(OTS.exportTest(test), null, 2));
        } }, "Export test file for students"),
        h("button", { class: "btn primary", onclick: function () { OTS.toast("All changes are saved automatically.", "ok"); OTS.go("teacherDash", { tab: "tests" }); } }, "Done")));
  };

  /* Form to add or edit one question. Keeps its own draft until Save. */
  function questionForm(test, idx, persist, rerender, st) {
    const existing = idx === null ? null : test.questions[idx];
    const d = {
      type: existing ? existing.type : "mcq", text: existing ? existing.text : "", marks: existing ? existing.marks : 1,
      options: existing && (existing.type === "mcq" || existing.type === "multi") ? existing.options.slice() : ["", "", "", ""],
      single: existing && existing.type === "mcq" ? existing.answer : 0,
      multi: new Set(existing && existing.type === "multi" ? existing.answer : []),
      tf: existing && existing.type === "tf" ? existing.answer : 0,
      fill: existing && existing.type === "fill" ? existing.answer.join("\n") : ""
    };
    const box = h("div", { class: "qform" });
    const err = h("p", { class: "error", role: "alert" });

    function draw() {
      const parts = [];
      parts.push(h("div", { class: "form-grid" },
        field("Question type", h("select", { value: d.type, onchange: function (e) { d.type = e.target.value; draw(); } },
          Object.keys(OTS.TYPES).map(function (k) { return h("option", { value: k }, OTS.TYPES[k]); }))),
        field("Marks", h("input", { type: "number", min: "0.5", max: "100", step: "0.5", value: d.marks, oninput: function (e) { d.marks = Number(e.target.value); } }))));
      parts.push(field(d.type === "fill" ? "Question (use ______ for the blank)" : "Question",
        h("textarea", { rows: "2", maxlength: "2000", value: d.text, oninput: function (e) { d.text = e.target.value; } })));

      if (d.type === "mcq" || d.type === "multi") {
        parts.push(h("p", { class: "muted" }, d.type === "mcq" ? "Type the options and select the one correct answer." : "Type the options and tick every correct answer."));
        d.options.forEach(function (o, i) {
          parts.push(h("div", { class: "optrow" },
            d.type === "mcq"
              ? h("input", { type: "radio", name: "correct", "aria-label": "Option " + (i + 1) + " is correct", checked: d.single === i, onchange: function () { d.single = i; } })
              : h("input", { type: "checkbox", "aria-label": "Option " + (i + 1) + " is correct", checked: d.multi.has(i), onchange: function (e) { if (e.target.checked) d.multi.add(i); else d.multi.delete(i); } }),
            h("input", { type: "text", maxlength: "500", placeholder: "Option " + String.fromCharCode(65 + i), value: o, oninput: function (e) { d.options[i] = e.target.value; } }),
            d.options.length > 2 ? h("button", { type: "button", class: "btn small danger-outline", "aria-label": "Remove option " + (i + 1), onclick: function () {
              d.options.splice(i, 1);
              if (d.single === i) d.single = 0; else if (d.single > i) d.single--;
              const m = new Set(); d.multi.forEach(function (v) { if (v < i) m.add(v); else if (v > i) m.add(v - 1); }); d.multi = m;
              draw();
            } }, "×") : null));
        });
        if (d.options.length < 8) parts.push(h("button", { type: "button", class: "btn small", onclick: function () { d.options.push(""); draw(); } }, "+ Add option"));
      } else if (d.type === "tf") {
        parts.push(h("div", { class: "row" }, ["True", "False"].map(function (lab, i) {
          return h("label", { class: "inline" }, h("input", { type: "radio", name: "tf", checked: d.tf === i, onchange: function () { d.tf = i; } }), " " + lab + " is correct");
        })));
      } else {
        parts.push(field("Accepted answers (one per line)",
          h("textarea", { rows: "3", maxlength: "1000", value: d.fill, oninput: function (e) { d.fill = e.target.value; } }),
          "Capital letters, extra spaces and a full stop at the end are ignored. Add every spelling you accept."));
      }
      parts.push(err);
      parts.push(h("div", { class: "row wrap" },
        h("button", { type: "button", class: "btn primary", onclick: save }, existing ? "Save question" : "Add question"),
        h("button", { type: "button", class: "btn secondary", onclick: function () { st.editQ = null; rerender(); } }, "Cancel")));
      box.replaceChildren.apply(box, parts);
    }

    function save() {
      err.textContent = "";
      try {
        const q = { id: existing ? existing.id : undefined, type: d.type, text: d.text, marks: d.marks };
        if (d.type === "mcq" || d.type === "multi") {
          const pairs = d.options.map(function (o, i) {
            return { t: o.trim(), ok: d.type === "mcq" ? d.single === i : d.multi.has(i) };
          }).filter(function (p) { return p.t; });
          q.options = pairs.map(function (p) { return p.t; });
          if (d.type === "mcq") q.answer = pairs.findIndex(function (p) { return p.ok; });
          else q.answer = pairs.map(function (p, i) { return p.ok ? i : -1; }).filter(function (i) { return i >= 0; });
          if (q.options.length < 2) throw new Error("Enter at least two options.");
          if (d.type === "mcq" && q.answer < 0) throw new Error("Select the correct option (it must have text).");
          if (d.type === "multi" && !q.answer.length) throw new Error("Tick at least one correct option.");
        } else if (d.type === "tf") q.answer = d.tf;
        else q.answer = d.fill.split(/\r?\n/).map(function (s) { return s.trim(); }).filter(Boolean);
        const clean = OTS.cleanQuestion(q, idx === null ? test.questions.length : idx);
        if (existing) test.questions[idx] = clean; else test.questions.push(clean);
        persist();
        st.editQ = null;
        rerender();
      } catch (e) { err.textContent = e.message; }
    }
    draw();
    return box;
  }

  /* ---------- Results tab ---------- */
  function resultsTab(st) {
    if (st.resultId) return resultDetail(st);
    const results = OTS.getResults();
    const tests = OTS.getTests();
    const ids = [];
    tests.forEach(function (t) { ids.push(t.id); });
    results.forEach(function (r) { if (ids.indexOf(r.testId) < 0) ids.push(r.testId); });
    const titleOf = function (id) {
      const t = tests.find(function (x) { return x.id === id; });
      if (t) return t.title;
      const r = results.find(function (x) { return x.testId === id; });
      return r && r.testTitle ? r.testTitle : id;
    };
    const sel = st.testId && ids.indexOf(st.testId) >= 0 ? st.testId : ids[0];
    const selectedTest = tests.find(function (t) { return t.id === sel; });
    const serverCode = selectedTest ? OTS.store.get("lan_code_" + selectedTest.id, "") : "";

    async function syncServerResults() {
      try {
        const response = await OTS.api("/api/results/" + encodeURIComponent(serverCode), { admin: true });
        const all = OTS.getResults();
        let added = 0;
        response.results.forEach(function (raw) {
          const result = OTS.sanitizeResult(raw);
          if (!all.some(function (item) { return OTS.sameResult(item, result); })) {
            all.push(result);
            added++;
          }
        });
        OTS.saveResults(all);
        OTS.toast("Synced " + response.results.length + " server result(s); added " + added + ".", "ok");
        OTS.go("teacherDash", { tab: "results", testId: sel });
      } catch (err) {
        OTS.toast(err.message || "Could not load results from the host.", "error");
      }
    }

    const fileIn = h("input", { type: "file", accept: ".json,application/json", multiple: true, class: "hidden", onchange: async function (e) {
      const files = Array.from(e.target.files);
      e.target.value = "";
      if (!files.length) return;
      const all = OTS.getResults();
      let added = 0, dup = 0, bad = 0, unverified = 0, last = null;
      for (const f of files) {
        try {
          const raw = JSON.parse(await f.text());
          const r = OTS.sanitizeResult(raw);
          last = r.testId;
          if (all.some(function (x) { return OTS.sameResult(x, r); })) { dup++; continue; }
          if (!r.verified) unverified++;
          all.push(r); added++;
        } catch (err) { bad++; }
      }
      OTS.saveResults(all);
      OTS.toast("Imported " + added + " result(s)" + (dup ? ", " + dup + " already here" : "") + (bad ? ", " + bad + " not valid" : "") +
        (unverified ? ", " + unverified + " could not be verified" : "") + ".", bad || unverified ? "error" : "ok");
      OTS.go("teacherDash", { tab: "results", testId: last || sel });
    } });

    const top = h("div", { class: "row wrap" },
      h("button", { class: "btn primary", onclick: function () { fileIn.click(); } }, "Import result files"),
      fileIn,
      serverCode ? h("button", { class: "btn secondary", onclick: syncServerResults }, "Sync results from host") : null,
      ids.length ? h("select", { "aria-label": "Choose test", value: sel, onchange: function (e) { OTS.go("teacherDash", { tab: "results", testId: e.target.value }); } },
        ids.map(function (id) { return h("option", { value: id }, titleOf(id)); })) : null);

    if (!ids.length) return h("div", null, top, h("p", { class: "muted pad" }, "No results yet. Import result files or publish a test to the host and sync its results here."));

    const rows = results.filter(function (r) { return r.testId === sel; }).sort(function (a, b) { return a.name.localeCompare(b.name); });
    const test = tests.find(function (t) { return t.id === sel; });
    const passMark = test ? test.passMark : null;
    const scores = rows.map(function (r) { return OTS.scoreOf(r); });
    const pcts = scores.map(function (s) { return s.pct; });
    const avg = pcts.length ? Math.round(pcts.reduce(function (a, b) { return a + b; }, 0) / pcts.length * 10) / 10 : 0;
    const passed = passMark === null ? null : pcts.filter(function (p) { return p >= passMark; }).length;
    const countKey = {};
    rows.forEach(function (r) { const k = OTS.norm(r.index); countKey[k] = (countKey[k] || 0) + 1; });

    const stat = function (label, value) { return h("div", { class: "stat" }, h("div", { class: "statv" }, value), h("div", { class: "muted" }, label)); };
    const stats = h("div", { class: "stats" },
      stat("Submissions", rows.length), stat("Average", rows.length ? avg + "%" : "-"),
      stat("Highest", rows.length ? Math.max.apply(null, pcts) + "%" : "-"), stat("Lowest", rows.length ? Math.min.apply(null, pcts) + "%" : "-"),
      passed === null ? null : stat("Passed", rows.length ? passed + " of " + rows.length : "-"));

    const table = rows.length === 0 ? h("p", { class: "muted pad" }, "No results for this test yet.") :
      h("div", { class: "tablewrap" }, h("table", { class: "data" },
        h("thead", null, h("tr", null, ["Name", "Index", "Score", "%", "Status", ""].map(function (c) { return h("th", null, c); }))),
        h("tbody", null, rows.map(function (r, i) {
          const s = scores[i];
          const chips = [];
          if (!r.verified) chips.push(h("span", { class: "chip bad" }, "Modified or unverified"));
          if (s.pending) chips.push(h("span", { class: "chip warn" }, s.pending + " to review"));
          if (countKey[OTS.norm(r.index)] > 1) chips.push(h("span", { class: "chip warn" }, "Duplicate index"));
          if (r.tabLeaves) chips.push(h("span", { class: "chip warn" }, "Left page " + r.tabLeaves + "×"));
          if (r.autoSubmitted) chips.push(h("span", { class: "chip" }, "Time ran out"));
          if (passMark !== null) chips.push(h("span", { class: "chip " + (s.pct >= passMark ? "ok" : "bad") }, s.pct >= passMark ? "Pass" : "Fail"));
          return h("tr", null, h("td", null, r.name), h("td", null, r.index), h("td", null, s.total + " / " + s.max), h("td", null, s.pct + "%"),
            h("td", null, h("div", { class: "chips" }, chips)),
            h("td", null, h("button", { class: "btn small", onclick: function () { OTS.go("teacherDash", { tab: "results", testId: sel, resultId: r.rid }); } }, "View / mark")));
        }))));

    /* how many students got each question right */
    let analysis = null;
    if (test && rows.length) {
      analysis = h("div", { class: "card" }, h("h2", null, "Question analysis"),
        h("p", { class: "muted" }, "Share of students who got full marks. Low numbers show topics to revisit."),
        h("div", { class: "tablewrap" }, h("table", { class: "data" },
          h("thead", null, h("tr", null, ["#", "Question", "Correct"].map(function (c) { return h("th", null, c); }))),
          h("tbody", null, test.questions.map(function (q, i) {
            const ok = rows.filter(function (r) { return OTS.marksFor(r, q.id) >= q.marks; }).length;
            const pct = Math.round(ok / rows.length * 100);
            return h("tr", null, h("td", null, i + 1), h("td", null, q.text.length > 90 ? q.text.slice(0, 90) + "…" : q.text),
              h("td", null, h("div", { class: "bar" }, h("span", { style: "width:" + pct + "%" }), h("em", null, pct + "%"))));
          })))));
    }

    return h("div", null, top, stats, table,
      rows.length ? h("div", { class: "row wrap" },
        h("button", { class: "btn secondary", onclick: function () { exportCSV(sel, titleOf(sel), rows, test); } }, "Export to CSV (Excel)"),
        h("button", { class: "btn danger-outline", onclick: function () {
          if (confirm("Delete all " + rows.length + " result(s) for this test from this device?")) {
            OTS.saveResults(OTS.getResults().filter(function (r) { return r.testId !== sel; }));
            OTS.go("teacherDash", { tab: "results" });
          }
        } }, "Delete these results")) : null,
      analysis);
  }

  function exportCSV(testId, title, rows, test) {
    const head = ["Name", "Index number", "Score", "Out of", "Percent", "Result", "To review", "Submitted", "Minutes taken", "Left page", "Verified", "Code"];
    if (test) test.questions.forEach(function (q, i) { head.push("Q" + (i + 1)); });
    const data = [head];
    rows.forEach(function (r) {
      const s = OTS.scoreOf(r);
      const row = [r.name, r.index, s.total, s.max, s.pct, test ? (s.pct >= test.passMark ? "Pass" : "Fail") : "", s.pending,
        OTS.fmtDate(r.submittedAt), Math.round((r.submittedAt - r.startedAt) / 6000) / 10, r.tabLeaves, r.verified ? "Yes" : "No", r.code];
      if (test) test.questions.forEach(function (q) { row.push(OTS.marksFor(r, q.id)); });
      data.push(row);
    });
    OTS.download(OTS.slug(title) + "-results.csv", "﻿" + OTS.toCSV(data), "text/csv");
  }

  function resultDetail(st) {
    const results = OTS.getResults();
    const r = results.find(function (x) { return x.rid === st.resultId; });
    const back = function () { OTS.go("teacherDash", { tab: "results", testId: st.testId }); };
    if (!r) return h("div", null, h("p", null, "Result not found."), h("button", { class: "btn", onclick: back }, "Back"));
    r.overrides = r.overrides || {};
    const test = OTS.findTest(r.testId);
    const s = OTS.scoreOf(r);

    const qids = test ? test.questions.map(function (q) { return q.id; }) : [];
    Object.keys(r.auto).forEach(function (k) { if (qids.indexOf(k) < 0) qids.push(k); });

    const rows = qids.map(function (qid, i) {
      const q = test ? test.questions.find(function (x) { return x.id === qid; }) : null;
      const a = r.auto[qid] || { m: 0, s: "blank" };
      const ov = r.overrides[qid];
      const given = r.answers[qid];
      const maxM = q ? q.marks : undefined;
      const shown = typeof ov === "number" ? ov : a.m;
      const status = a.s === "review" && typeof ov !== "number" ? "Needs checking" : a.s === "correct" ? "Correct" : a.s === "blank" ? "No answer" : a.s === "review" ? "Checked by you" : "Wrong";
      return h("tr", { class: a.s === "review" && typeof ov !== "number" ? "row-review" : "" },
        h("td", null, i + 1),
        h("td", null, q ? q.text : "(question no longer in this test)"),
        h("td", null, q ? OTS.answerText(q, given) : (given === undefined ? "(no answer)" : JSON.stringify(given))),
        h("td", null, q ? OTS.correctText(q) : "-"),
        h("td", null, h("span", { class: "chip " + (a.s === "correct" ? "ok" : a.s === "review" ? "warn" : "bad") }, status)),
        h("td", null, h("input", { class: "markin", type: "number", min: "0", max: maxM, step: "0.5", value: shown, "aria-label": "Marks for question " + (i + 1), onchange: function (e) {
          let n = Number(e.target.value); if (!Number.isFinite(n) || n < 0) n = 0;
          if (maxM !== undefined && n > maxM) n = maxM;
          r.overrides[qid] = n; OTS.saveResults(results); OTS.render(true);
        } }), maxM !== undefined ? " / " + maxM : ""));
    });

    return h("div", null,
      h("button", { class: "btn ghost", onclick: back }, "← Back to results"),
      h("h2", null, r.name + " (" + r.index + ")"),
      h("p", { class: "muted" }, r.testTitle + " · submitted " + OTS.fmtDate(r.submittedAt) + " · code " + r.code),
      r.verified ? null : h("p", { class: "notice bad" }, "This result could not be verified. The file may have been changed after the student submitted it."),
      h("div", { class: "stats" },
        h("div", { class: "stat" }, h("div", { class: "statv" }, s.total + " / " + s.max), h("div", { class: "muted" }, "Score")),
        h("div", { class: "stat" }, h("div", { class: "statv" }, s.pct + "%"), h("div", { class: "muted" }, "Percent")),
        h("div", { class: "stat" }, h("div", { class: "statv" }, s.pending), h("div", { class: "muted" }, "Answers to check"))),
      test ? null : h("p", { class: "notice" }, "The test is not on this device, so question text is not shown. Import the test file to see full details."),
      h("p", { class: "muted" }, "Change the marks box to give or remove marks. Highlighted rows are written answers that did not match your list."),
      h("div", { class: "tablewrap" }, h("table", { class: "data" },
        h("thead", null, h("tr", null, ["#", "Question", "Student answer", "Correct answer", "Status", "Marks"].map(function (c) { return h("th", null, c); }))),
        h("tbody", null, rows))),
      h("div", { class: "row wrap" },
        h("button", { class: "btn danger-outline", onclick: function () {
          if (confirm("Delete this result?")) { OTS.saveResults(results.filter(function (x) { return x.rid !== r.rid; })); back(); }
        } }, "Delete this result")));
  }

  /* ---------- Settings tab ---------- */
  function settingsTab() {
    const msg = h("p", { class: "error", role: "alert" });
    const old = h("input", { type: "password", autocomplete: "off" });
    const n1 = h("input", { type: "password", autocomplete: "off" });
    const n2 = h("input", { type: "password", autocomplete: "off" });
    const restore = h("input", { type: "file", accept: ".json,application/json", class: "hidden", onchange: async function (e) {
      const f = e.target.files[0]; e.target.value = ""; if (!f) return;
      try {
        let raw;
        try { raw = JSON.parse(await f.text()); } catch (err) { throw new Error("This is not a backup file."); }
        if (!raw || raw.format !== "offline-test-backup") throw new Error("This is not a backup file.");
        const tests = OTS.getTests(), results = OTS.getResults();
        let tn = 0, rn = 0;
        (raw.tests || []).forEach(function (t) {
          try {
            const c = OTS.sanitizeTest(t);
            const i = tests.findIndex(function (x) { return x.id === c.id; });
            if (i >= 0) tests[i] = c; else tests.push(c);
            tn++;
          } catch (err) { /* skip bad test */ }
        });
        (raw.results || []).forEach(function (r) {
          try {
            const c = OTS.sanitizeResult(r, { internal: true, keepOverrides: true });
            if (!results.some(function (x) { return x.rid === c.rid || OTS.sameResult(x, c); })) { results.push(c); rn++; }
          } catch (err) { /* skip bad result */ }
        });
        OTS.saveTests(tests); OTS.saveResults(results);
        OTS.toast("Restored " + tn + " test(s) and " + rn + " result(s).", "ok");
      } catch (err) { OTS.toast(err.message, "error"); }
    } });

    return h("div", null,
      h("div", { class: "card" }, h("h2", null, "Backup"),
        h("p", { class: "muted" }, "This backup covers tests and results stored in this browser. It does not include published tests or results in the host database."),
        h("div", { class: "row wrap" },
          h("button", { class: "btn primary", onclick: function () {
            const data = { format: "offline-test-backup", version: 1, created: Date.now(), tests: OTS.getTests(), results: OTS.getResults() };
            OTS.download("offline-test-backup-" + new Date().toISOString().slice(0, 10) + ".json", JSON.stringify(data));
          } }, "Download backup"),
          h("button", { class: "btn secondary", onclick: function () { restore.click(); } }, "Restore from backup"), restore)),
      h("div", { class: "card" }, h("h2", null, "Change PIN"),
        h("form", { onsubmit: function (e) {
          e.preventDefault(); msg.textContent = "";
          if (OTS.pinHash(old.value) !== OTS.store.get("pin", null)) { msg.textContent = "Current PIN is wrong."; return; }
          if (n1.value.length < 4) { msg.textContent = "Use at least 4 characters."; return; }
          if (n1.value !== n2.value) { msg.textContent = "The new PINs do not match."; return; }
          OTS.store.set("pin", OTS.pinHash(n1.value)); old.value = n1.value = n2.value = "";
          OTS.toast("PIN changed.", "ok");
        } },
          h("div", { class: "form-grid" }, field("Current PIN", old), field("New PIN", n1), field("Repeat new PIN", n2)),
          msg, h("button", { class: "btn secondary", type: "submit" }, "Change PIN")),
        h("p", { class: "muted" }, "The PIN keeps students out of this area on a shared device. It is not strong security.")),
      h("div", { class: "card" }, h("h2", null, "Erase everything"),
        h("p", { class: "muted" }, "Deletes tests, results, saved student attempts and the PIN from this browser. It does not erase host data."),
        h("button", { class: "btn danger-outline", onclick: function () {
          if (confirm("Delete ALL data on this device? This cannot be undone.") && confirm("Are you sure? Everything will be erased.")) {
            OTS.store.clearAll(); OTS.lock(); OTS.toast("All data erased.", "info"); OTS.go("home");
          }
        } }, "Erase all data")));
  }
})();
