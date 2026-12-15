"use strict";
/* Offline Test System: simple view router and home page. */
(function () {
  const h = OTS.h;
  OTS.state = { view: "home" };
  OTS.cleanups = [];
  OTS.onCleanup = function (fn) { OTS.cleanups.push(fn); };

  OTS.render = function (keepScroll) {
    const y = window.scrollY;
    OTS.cleanups.splice(0).forEach(function (fn) { try { fn(); } catch (e) { /* ignore */ } });
    const view = OTS.views[OTS.state.view] || OTS.views.home;
    const root = document.getElementById("app");
    root.replaceChildren(view(OTS.state));
    if (keepScroll) window.scrollTo(0, y);
  };
  OTS.go = function (view, extra) {
    OTS.state = Object.assign({ view: view }, extra || {});
    OTS.render(false);
    window.scrollTo(0, 0);
  };

  OTS.views.home = function () {
    return h("section", { class: "panel" },
      OTS.store.ok ? null : h("p", { class: "notice bad" }, "This browser is not allowing the page to save data. Your work will be lost when you close the page. Try a normal (not private) window."),
      h("h1", null, "Offline Test System"),
      h("p", { class: "subtitle" }, "Create tests, take tests and mark results. No internet needed."),
      h("div", { class: "grid2" },
        h("button", { class: "big-card", onclick: function () { OTS.go("studentPick"); } },
          h("span", { class: "big-title" }, "I am a student"), h("span", null, "Load a test and answer the questions")),
        h("button", { class: "big-card", onclick: function () { OTS.go("teacherLogin"); } },
          h("span", { class: "big-title" }, "I am a teacher"), h("span", null, "Create tests and see results"))),
      h("p", { class: "muted" }, "Publish tests to the local host to share them. In-progress answers stay in this browser."));
  };

  document.getElementById("home-link").addEventListener("click", function (e) {
    e.preventDefault();
    if (OTS.state.view === "studentTest" && !confirm("Leave the test page? Your answers are saved, and the timer keeps running.")) return;
    OTS.go("home");
  });

  OTS.store.selfTest();
  OTS.go("home");
})();
