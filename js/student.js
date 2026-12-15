"use strict";
/* Offline Test System: student side (load a test, answer it, submit once). */
(function () {
  const h = OTS.h;
  const V = OTS.views;

  OTS.skey = function (testId, index) { return testId + "|" + OTS.norm(index).replace(/\s/g, ""); };

  function shuffle(arr) {
    const a = arr.slice();
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      const t = a[i]; a[i] = a[j]; a[j] = t;
    }
    return a;
  }

  OTS.newSession = function (test, name, index) {
    const ids = test.questions.map(function (q) { return q.id; });
    const optOrder = {};
    test.questions.forEach(function (q) {
      if (q.type === "mcq" || q.type === "multi") {
        const idx = q.options.map(function (_, i) { return i; });
        optOrder[q.id] = test.shuffleOptions ? shuffle(idx) : idx;
      }
    });
    return {
      v: 1, testId: test.id, name: name, index: index, startedAt: Date.now(),
      order: test.shuffleQuestions ? shuffle(ids) : ids, optOrder: optOrder,
      answers: {}, flags: [], tabLeaves: 0, current: 0
    };
  };

  /* Marks the test, locks it, and stores the result. After this the answers cannot be changed. */
  OTS.finalize = function (test, session, autoSubmitted) {
    const key = OTS.skey(test.id, session.index);
    if (OTS.store.get("submitted_" + key, null)) return OTS.store.get("submitted_" + key, null);
    const g = OTS.gradeAll(test, session.answers);
    const result = {
      testId: test.id, testTitle: test.title, name: session.name, index: session.index,
      startedAt: session.startedAt, submittedAt: Date.now(), max: g.max, auto: g.auto,
      answers: session.answers, tabLeaves: session.tabLeaves || 0, autoSubmitted: !!autoSubmitted, overrides: {}
    };
    result.code = OTS.code(OTS.canon(result));
    result.verified = true;
    result.rid = OTS.uid() + Math.random().toString(36).slice(2, 5);
    OTS.store.set("submitted_" + key, result);
    OTS.store.remove("session_" + key);
    const all = OTS.getResults();
    if (!all.some(function (r) { return OTS.sameResult(r, result); })) { all.push(result); OTS.saveResults(all); }
    return result;
  };

  OTS.resultFile = function (r) {
    return {
      format: "offline-test-result", version: 1, testId: r.testId, testTitle: r.testTitle, name: r.name,
      index: r.index, startedAt: r.startedAt, submittedAt: r.submittedAt, max: r.max, auto: r.auto,
      answers: r.answers, tabLeaves: r.tabLeaves, autoSubmitted: r.autoSubmitted, code: r.code
    };
  };

  OTS.printSlip = function (r, test) {
    const slip = document.getElementById("slip");
    const showScore = !test || test.showResult !== "none";
    const rows = [["Name", r.name], ["Index number", r.index], ["Test", r.testTitle], ["Submitted", OTS.fmtDate(r.submittedAt)]];
    if (showScore) {
      const s = OTS.scoreOf(r);
      rows.push(["Score", s.total + " / " + s.max + " (" + s.pct + "%)" + (s.pending ? " - provisional, " + s.pending + " answer(s) awaiting teacher review" : "")]);
    }
    slip.replaceChildren(
      h("h1", null, "Submission slip"),
      h("table", { class: "slip-table" }, rows.map(function (p) { return h("tr", null, h("th", null, p[0]), h("td", null, p[1])); })),
      h("p", { class: "slip-code" }, "Submission code: ", h("strong", null, r.code)),
      h("p", { class: "muted" }, "Keep this slip. Your teacher can check the code against your result file.")
    );
    document.body.classList.add("printing");
    window.print();
    setTimeout(function () { document.body.classList.remove("printing"); }, 600);
  };

  /* ---------- choose a test ---------- */
  V.studentPick = function () {
    const tests = OTS.getTests().filter(function (t) { return t.visible !== false; });
    const codeIn = h("input", {
      id: "lan-test-code",
      type: "text", inputmode: "numeric", maxlength: "6", pattern: "[0-9]{6}",
      autocomplete: "off", required: true, "aria-label": "Six-digit test code"
    });
    const codeMsg = h("p", { class: "error", role: "alert" });
    const codeForm = h("form", { class: "card", onsubmit: async function (e) {
      e.preventDefault();
      codeMsg.textContent = "";
      const code = codeIn.value.trim();
      if (!/^[0-9]{6}$/.test(code)) { codeMsg.textContent = "Enter the 6-digit code from your teacher."; return; }
      try {
        const response = await OTS.api("/api/tests/" + encodeURIComponent(code));
        const test = OTS.sanitizeTest(response.test);
        test.lanCode = code;
        OTS._remoteTests[test.id] = test;
        OTS.go("studentInfo", { testId: test.id });
      } catch (err) {
        codeMsg.textContent = err.message || "Could not load the test from the host.";
      }
    } },
      h("h2", null, "Enter a test code"),
      h("p", { class: "muted" }, "Connect to the host's local Wi-Fi and enter the 6-digit code from your teacher. The test is not saved in this browser."),
      h("div", { class: "field" }, h("label", { for: "lan-test-code" }, "Test code"),
        codeIn),
      codeMsg,
      h("button", { class: "btn primary", type: "submit" }, "Load test"));

    const fileInput = h("input", {
      type: "file", accept: ".json,application/json", class: "hidden", id: "test-file",
      onchange: async function (e) {
        const f = e.target.files[0];
        e.target.value = "";
        if (!f) return;
        try {
          let raw;
          try { raw = JSON.parse(await f.text()); } catch (err) { throw new Error("This file is not a valid test file."); }
          const test = OTS.sanitizeTest(raw);
          test.source = "loaded"; test.visible = true;
          const all = OTS.getTests();
          const i = all.findIndex(function (t) { return t.id === test.id; });
          if (i < 0) all.push(test);
          else if (all[i].source === "loaded") all[i] = test;
          OTS.saveTests(all);
          OTS.toast("Test loaded: " + test.title, "ok");
          OTS.go("studentInfo", { testId: test.id });
        } catch (err) { OTS.toast(err.message || "Could not read that file.", "error"); }
      }
    });

    return h("section", { class: "panel" },
      h("button", { class: "btn ghost", onclick: function () { OTS.go("home"); } }, "← Back"),
      h("h1", null, "Take a test"),
      codeForm,
      h("div", { class: "card" },
        h("h2", null, "Load a test file"),
        h("p", { class: "muted" }, "Your teacher gives you a test file (.json). Choose it here. It is saved on this device, so you can open it again later without the file."),
        fileInput,
        h("button", { class: "btn primary", onclick: function () { fileInput.click(); } }, "Choose test file")),
      h("div", { class: "card" },
        h("h2", null, "Tests on this device"),
        tests.length === 0 ? h("p", { class: "muted" }, "No tests yet. Load a test file above.") :
          h("div", { class: "list" }, tests.map(function (t) {
            const total = OTS.round2(t.questions.reduce(function (s, q) { return s + q.marks; }, 0));
            return h("div", { class: "item" },
              h("div", { class: "grow" }, h("strong", null, t.title),
                h("div", { class: "muted" }, [t.subject, t.questions.length + " questions", total + " marks",
                  t.durationMinutes ? t.durationMinutes + " min" : "no time limit"].filter(Boolean).join(" · "))),
              h("button", { class: "btn primary", onclick: function () { OTS.go("studentInfo", { testId: t.id }); } }, "Open"));
          }))));
  };

  /* ---------- name and index number ---------- */
  V.studentInfo = function (st) {
    const test = OTS.findTest(st.testId);
    if (!test) return h("section", { class: "panel" }, h("p", null, "That test is no longer on this device."),
      h("button", { class: "btn", onclick: function () { OTS.go("studentPick"); } }, "Back"));
    const total = OTS.round2(test.questions.reduce(function (s, q) { return s + q.marks; }, 0));
    const nameIn = h("input", { type: "text", id: "student-name", maxlength: "100", autocomplete: "off", required: true });
    const idIn = h("input", { type: "text", id: "student-index", maxlength: "40", autocomplete: "off", required: true });
    const msg = h("p", { class: "error", role: "alert" });

    function begin(e) {
      e.preventDefault();
      msg.textContent = "";
      const name = nameIn.value.trim().replace(/\s+/g, " ");
      const index = idIn.value.trim();
      if (!name || !index) { msg.textContent = "Please enter your full name and index number."; return; }
      const key = OTS.skey(test.id, index);
      const done = OTS.store.get("submitted_" + key, null);
      if (done) {
        if (OTS.norm(done.name) === OTS.norm(name)) { OTS.go("studentDone", { key: key }); return; }
        msg.textContent = "A test has already been submitted with this index number on this device.";
        return;
      }
      let session = OTS.store.get("session_" + key, null);
      if (session && OTS.norm(session.name) !== OTS.norm(name)) {
        msg.textContent = "This index number already has a test in progress under a different name.";
        return;
      }
      if (!session) { session = OTS.newSession(test, name, index); OTS.store.set("session_" + key, session); }
      OTS.go("studentTest", { testId: test.id, key: key });
    }

    return h("section", { class: "panel" },
      h("button", { class: "btn ghost", onclick: function () { OTS.go("studentPick"); } }, "← Back"),
      h("h1", null, test.title),
      test.subject ? h("p", { class: "subtitle" }, test.subject) : null,
      h("div", { class: "facts" },
        h("div", null, h("strong", null, test.questions.length), " questions"),
        h("div", null, h("strong", null, total), " marks"),
        h("div", null, h("strong", null, test.durationMinutes ? test.durationMinutes + " min" : "No limit"), " time"),
        h("div", null, h("strong", null, test.passMark + "%"), " pass mark")),
      test.instructions ? h("div", { class: "notice" }, h("strong", null, "Instructions: "), test.instructions) : null,
      h("ul", { class: "rules" },
        h("li", null, "Your answers are saved automatically. If the page closes, open it again and enter the same name and index number to continue."),
        h("li", null, "You will not see whether answers are right or wrong while you take the test."),
        h("li", null, "After you submit, you cannot change your answers.")),
      h("form", { class: "card", onsubmit: begin },
        h("div", { class: "field" }, h("label", { for: "student-name" }, "Full name"), nameIn),
        h("div", { class: "field" }, h("label", { for: "student-index" }, "Index number"), idIn),
        msg,
        h("button", { class: "btn primary", type: "submit" }, "Start / continue test")));
  };

  /* ---------- the test itself ---------- */
  V.studentTest = function (st) {
    const test = OTS.findTest(st.testId);
    let session = OTS.store.get("session_" + st.key, null);
    if (!test || !session) {
      return h("section", { class: "panel" }, h("p", null, "Could not find your saved test. It may already have been submitted."),
        h("button", { class: "btn", onclick: function () { OTS.go("home"); } }, "Home"));
    }
    const qById = {};
    test.questions.forEach(function (q) { qById[q.id] = q; });
    const order = session.order.filter(function (id) { return qById[id]; });
    test.questions.forEach(function (q) { if (order.indexOf(q.id) < 0) order.push(q.id); });
    if (!(session.current >= 0 && session.current < order.length)) session.current = 0;

    const save = function () { OTS.store.set("session_" + st.key, session); };
    let mode = "test";
    const timerEl = h("span", { class: "timer" });
    const countEl = h("span", { class: "muted" });
    const body = h("div");
    const navEl = h("div", { class: "navigator", role: "group", "aria-label": "Question navigator" });
    const warn = h("div", { class: "notice hidden", role: "status" });

    function answeredCount() {
      return order.filter(function (id) { return OTS.isAnswered(qById[id], session.answers[id]); }).length;
    }
    function drawNav() {
      countEl.textContent = answeredCount() + " of " + order.length + " answered";
      navEl.replaceChildren.apply(navEl, order.map(function (id, i) {
        const ans = OTS.isAnswered(qById[id], session.answers[id]);
        const flag = session.flags.indexOf(id) >= 0;
        return h("button", {
          type: "button",
          class: "nav-dot" + (ans ? " answered" : "") + (flag ? " flagged" : "") + (mode === "test" && i === session.current ? " current" : ""),
          "aria-label": "Question " + (i + 1) + (ans ? ", answered" : ", not answered") + (flag ? ", flagged" : ""),
          onclick: function () { session.current = i; mode = "test"; save(); draw(); }
        }, i + 1);
      }));
    }

    function drawQuestion() {
      const id = order[session.current];
      const q = qById[id];
      const set = function (val) {
        if (val === undefined || val === null || val === "" || (Array.isArray(val) && !val.length)) delete session.answers[id];
        else session.answers[id] = val;
        save(); drawNav();
      };
      const inputs = h("div", { class: "answers" });
      if (q.type === "mcq" || q.type === "tf") {
        const ord = q.type === "tf" ? [0, 1] : (session.optOrder[id] || q.options.map(function (_, i) { return i; }));
        ord.forEach(function (oi) {
          inputs.append(h("label", { class: "choice" },
            h("input", { type: "radio", name: "ans", checked: session.answers[id] === oi, onchange: function () { set(oi); } }),
            h("span", null, q.options[oi])));
        });
      } else if (q.type === "multi") {
        const ord = session.optOrder[id] || q.options.map(function (_, i) { return i; });
        inputs.append(h("p", { class: "muted" }, "Select all that apply."));
        ord.forEach(function (oi) {
          const cur = Array.isArray(session.answers[id]) ? session.answers[id] : [];
          inputs.append(h("label", { class: "choice" },
            h("input", {
              type: "checkbox", checked: cur.indexOf(oi) >= 0,
              onchange: function (e) {
                const s = new Set(Array.isArray(session.answers[id]) ? session.answers[id] : []);
                if (e.target.checked) s.add(oi); else s.delete(oi);
                set(Array.from(s).sort(function (a, b) { return a - b; }));
              }
            }),
            h("span", null, q.options[oi])));
        });
      } else {
        inputs.append(h("input", {
          type: "text", class: "fill-input", maxlength: "200", autocomplete: "off", spellcheck: "false",
          "aria-label": "Your answer", placeholder: "Type your answer here",
          value: typeof session.answers[id] === "string" ? session.answers[id] : "",
          oninput: function (e) { set(e.target.value); }
        }));
      }

      const isFill = q.type === "fill";
      const flagBox = h("input", {
        type: "checkbox", checked: session.flags.indexOf(id) >= 0,
        onchange: function (e) {
          const at = session.flags.indexOf(id);
          if (e.target.checked && at < 0) session.flags.push(id);
          if (!e.target.checked && at >= 0) session.flags.splice(at, 1);
          save(); drawNav();
        }
      });
      const last = session.current === order.length - 1;
      body.replaceChildren(
        h("div", { class: "card nocopy" },
          h("div", { class: "row between" },
            h("strong", null, "Question " + (session.current + 1) + " of " + order.length),
            h("span", { class: "chip" }, q.marks + (q.marks === 1 ? " mark" : " marks"))),
          h("p", { class: "qtext" }, q.text),
          inputs,
          h("div", { class: "row between wrap" },
            h("label", { class: "inline" }, flagBox, " Flag for review"),
            isFill ? null : h("button", { class: "btn ghost", type: "button", onclick: function () { set(undefined); drawQuestion(); } }, "Clear answer"))),
        h("div", { class: "nav" },
          h("button", { class: "btn secondary", disabled: session.current === 0, onclick: function () { session.current--; save(); draw(); } }, "Previous"),
          last ? h("button", { class: "btn primary", onclick: function () { mode = "review"; draw(); } }, "Review & submit")
               : h("button", { class: "btn primary", onclick: function () { session.current++; save(); draw(); } }, "Next")),
        last ? null : h("button", { class: "btn ghost full", onclick: function () { mode = "review"; draw(); } }, "Review & submit"));
    }

    function drawReview() {
      const unanswered = [], flagged = [];
      order.forEach(function (id, i) {
        if (!OTS.isAnswered(qById[id], session.answers[id])) unanswered.push(i);
        if (session.flags.indexOf(id) >= 0) flagged.push(i);
      });
      const links = function (list) {
        return h("div", { class: "navigator" }, list.map(function (i) {
          return h("button", { class: "nav-dot", onclick: function () { session.current = i; mode = "test"; save(); draw(); } }, i + 1);
        }));
      };
      body.replaceChildren(h("div", { class: "card" },
        h("h2", null, "Review before you submit"),
        h("p", null, h("strong", null, answeredCount()), " of ", h("strong", null, order.length), " questions answered."),
        unanswered.length ? h("div", null, h("p", { class: "warn-text" }, unanswered.length + " unanswered. Select a number to go to it:"), links(unanswered)) :
          h("p", { class: "ok-text" }, "All questions have an answer."),
        flagged.length ? h("div", null, h("p", null, flagged.length + " flagged for review:"), links(flagged)) : null,
        h("p", { class: "notice" }, "Once you submit, you cannot change your answers."),
        h("div", { class: "nav" },
          h("button", { class: "btn secondary", onclick: function () { mode = "test"; draw(); } }, "Back to questions"),
          h("button", { class: "btn danger", onclick: function () {
            if (confirm("Submit your final answers now? You will not be able to change them.")) finish(false);
          } }, "Submit final answers"))));
    }

    function draw() { if (mode === "test") drawQuestion(); else drawReview(); drawNav(); window.scrollTo(0, 0); }

    let finishing = false;
    async function finish(auto) {
      if (finishing) return;
      finishing = true;
      const result = OTS.finalize(test, session, auto);
      if (test.lanCode) {
        try {
          await OTS.api("/api/results/" + encodeURIComponent(test.lanCode), {
            method: "POST",
            body: JSON.stringify({ result: OTS.resultFile(result) })
          });
          result.serverReceived = true;
          OTS.store.set("submitted_" + st.key, result);
        } catch (err) {
          result.serverError = err.message || "The host could not save the result.";
          OTS.store.set("submitted_" + st.key, result);
        }
      }
      OTS.go("studentDone", { key: st.key });
    }

    /* timer: based on the saved start time, so refreshing the page does not reset it */
    if (test.durationMinutes > 0) {
      const endAt = session.startedAt + test.durationMinutes * 60000;
      const show = function (left) {
        timerEl.textContent = "Time left: " + OTS.fmtClock(left);
        timerEl.classList.toggle("low", left <= 300);
      };
      show(Math.max(0, Math.ceil((endAt - Date.now()) / 1000)));
      const tick = function () {
        const left = Math.ceil((endAt - Date.now()) / 1000);
        if (left <= 0) { OTS.toast("Time is up. Your answers have been submitted.", "info"); finish(true); return; }
        show(left);
      };
      const iv = setInterval(tick, 1000);
      setTimeout(tick, 0);
      OTS.onCleanup(function () { clearInterval(iv); });
    }

    /* leaving the page is recorded and shown to the teacher */
    const onVis = function () {
      if (document.hidden) { session.tabLeaves = (session.tabLeaves || 0) + 1; save(); }
      else { warn.textContent = "You left the test page. This was recorded and will be shown to your teacher."; warn.classList.remove("hidden"); }
    };
    document.addEventListener("visibilitychange", onVis);
    OTS.onCleanup(function () { document.removeEventListener("visibilitychange", onVis); });

    const root = h("section", { class: "panel" },
      h("div", { class: "test-head" },
        h("div", null, h("strong", null, test.title), h("div", { class: "muted" }, session.name + " · " + session.index)),
        h("div", { class: "head-right" }, timerEl, countEl)),
      warn, body, h("p", { class: "nav-label" }, "Questions"), navEl);
    ["copy", "cut", "paste", "contextmenu"].forEach(function (ev) {
      root.addEventListener(ev, function (e) { e.preventDefault(); });
    });
    draw();
    window.scrollTo(0, 0);
    return root;
  };

  /* ---------- after submitting ---------- */
  V.studentDone = function (st) {
    const r = OTS.store.get("submitted_" + st.key, null);
    if (!r) return h("section", { class: "panel" }, h("p", null, "No submitted test was found."),
      h("button", { class: "btn", onclick: function () { OTS.go("home"); } }, "Home"));
    const test = OTS.findTest(r.testId);
    const mode = test ? test.showResult : "score";
    const s = OTS.scoreOf(r);
    const pass = test ? s.pct >= test.passMark : null;
    const remoteTest = !!(test && test.lanCode);

    let resultBlock;
    if (mode === "none") {
      resultBlock = h("div", { class: "notice" }, "Your teacher will share your result with you.");
    } else {
      resultBlock = h("div", { class: "card center" },
        h("div", { class: "bigscore" }, s.total + " / " + s.max),
        h("div", { class: "muted" }, s.pct + "%" + (pass === null ? "" : pass ? " · Pass" : " · Below pass mark")),
        s.pending ? h("p", { class: "notice" }, "Provisional score: " + s.pending + " written answer(s) are waiting for your teacher to check.") : null);
    }

    let review = null;
    if (mode === "answers" && test) {
      review = h("div", { class: "card" }, h("h2", null, "Your answers"),
        test.questions.map(function (q, i) {
          const a = r.answers[q.id];
          const st2 = r.auto[q.id] ? r.auto[q.id].s : "blank";
          return h("div", { class: "review-item " + (st2 === "correct" ? "right" : st2 === "review" ? "pending" : "incorrect") },
            h("p", null, h("strong", null, (i + 1) + ". " + q.text)),
            h("p", null, "Your answer: " + OTS.answerText(q, a)),
            st2 === "correct" ? null : h("p", null, "Correct answer: " + OTS.correctText(q)),
            st2 === "review" ? h("p", { class: "muted" }, "Waiting for your teacher to check this answer.") : null);
        }));
    }

    return h("section", { class: "panel" },
      h("h1", null, "Test submitted"),
      h("p", { class: "subtitle" }, r.testTitle + " · " + r.name + " (" + r.index + ")"),
      r.autoSubmitted ? h("p", { class: "notice" }, "Time ran out, so your answers were submitted automatically.") : null,
      resultBlock,
      h("div", { class: "card center" },
        h("div", { class: "muted" }, "Submission code"),
        h("div", { class: "code" }, r.code),
        h("div", { class: "muted" }, "Submitted " + OTS.fmtDate(r.submittedAt))),
      h("p", { class: r.serverError ? "notice bad" : "muted" }, remoteTest ?
        (r.serverReceived ? "Your result is saved on the host. Your answers are locked." :
          "Your result could not be confirmed on the host: " + (r.serverError || "not yet sent") + " Your answers are locked; retry below while connected to the local network.") :
        "Your answers are locked and cannot be changed. Download your result file and give it to your teacher."),
      h("div", { class: "row wrap" },
        remoteTest && !r.serverReceived ? h("button", { class: "btn primary", onclick: async function () {
          try {
            await OTS.api("/api/results/" + encodeURIComponent(test.lanCode), {
              method: "POST",
              body: JSON.stringify({ result: OTS.resultFile(r) })
            });
            r.serverReceived = true;
            delete r.serverError;
            OTS.store.set("submitted_" + st.key, r);
            OTS.render(true);
            OTS.toast("Your result is saved on the host.", "ok");
          } catch (err) {
            r.serverError = err.message || "The host could not save the result.";
            OTS.store.set("submitted_" + st.key, r);
            OTS.render(true);
          }
        } }, "Retry sending to host") : null,
        h("button", { class: "btn primary", onclick: function () {
          OTS.download("result_" + OTS.slug(r.index) + "_" + OTS.slug(r.testTitle) + ".json", JSON.stringify(OTS.resultFile(r), null, 2));
        } }, "Download result file"),
        h("button", { class: "btn secondary", onclick: function () { OTS.printSlip(r, test); } }, "Print slip"),
        h("button", { class: "btn ghost", onclick: function () { OTS.go("home"); } }, "Finish")),
      review);
  };
})();
