"use strict";
/* Offline Test System: shared helpers. No external libraries and no network use. */
var OTS = OTS || {};
OTS.views = OTS.views || {};

OTS.uid = function () { return Date.now().toString(36) + Math.random().toString(36).slice(2, 8); };
OTS.round2 = function (n) { return Math.round(n * 100) / 100; };

/* Small DOM builder. Text is always added as text nodes, never parsed as HTML,
   so names or questions inside imported files can never run code. */
OTS.h = function (tag, attrs) {
  const el = document.createElement(tag);
  const kids = Array.prototype.slice.call(arguments, 2);
  let value;
  if (attrs) {
    for (const k of Object.keys(attrs)) {
      const v = attrs[k];
      if (v === null || v === undefined || v === false) continue;
      if (k === "class") el.className = v;
      else if (k.slice(0, 2) === "on" && typeof v === "function") el.addEventListener(k.slice(2), v);
      else if (k === "value") value = v;
      else if (k === "checked" || k === "disabled" || k === "selected") el[k] = true;
      else el.setAttribute(k, v === true ? "" : String(v));
    }
  }
  (function add(list) {
    for (const k of list) {
      if (Array.isArray(k)) add(k);
      else if (k === null || k === undefined || k === false) continue;
      else el.append(k instanceof Node ? k : document.createTextNode(String(k)));
    }
  })(kids);
  if (value !== undefined) el.value = value;
  return el;
};

/* ---------- storage (localStorage with an in-memory fallback) ---------- */
OTS.store = {
  _mem: {},
  ok: true,
  get: function (key, fallback) {
    try {
      const raw = localStorage.getItem("ots_" + key);
      if (raw !== null) return JSON.parse(raw);
    } catch (e) { /* fall through to memory */ }
    return Object.prototype.hasOwnProperty.call(this._mem, key) ? this._mem[key] : fallback;
  },
  set: function (key, value) {
    this._mem[key] = value;
    try { localStorage.setItem("ots_" + key, JSON.stringify(value)); }
    catch (e) { this.ok = false; }
  },
  remove: function (key) {
    delete this._mem[key];
    try { localStorage.removeItem("ots_" + key); } catch (e) { /* ignore */ }
  },
  keys: function (prefix) {
    const out = new Set();
    try {
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (k && k.indexOf("ots_" + prefix) === 0) out.add(k.slice(4));
      }
    } catch (e) { /* ignore */ }
    Object.keys(this._mem).forEach(function (k) { if (k.indexOf(prefix) === 0) out.add(k); });
    return Array.from(out);
  },
  clearAll: function () {
    const self = this;
    this.keys("").forEach(function (k) { self.remove(k); });
  },
  selfTest: function () {
    try { localStorage.setItem("ots__t", "1"); localStorage.removeItem("ots__t"); this.ok = true; }
    catch (e) { this.ok = false; }
  }
};

/* ---------- hashing, codes and encoding ---------- */
/* cyrb53: small fast non-cryptographic hash. Used for the PIN check and the
   submission code. It detects casual edits; it is not real security. */
OTS.hash = function (str, seed) {
  let h1 = 0xdeadbeef ^ (seed || 0), h2 = 0x41c6ce57 ^ (seed || 0);
  for (let i = 0, ch; i < str.length; i++) {
    ch = str.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return 4294967296 * (2097151 & h2) + (h1 >>> 0);
};
OTS.code = function (str) {
  const s = OTS.hash("ots-v1|" + str).toString(36).toUpperCase().padStart(11, "0");
  return s.slice(0, 4) + "-" + s.slice(4, 8) + "-" + s.slice(8, 11);
};
OTS.encode = function (obj) {
  const bytes = new TextEncoder().encode(JSON.stringify(obj));
  let bin = "";
  bytes.forEach(function (b) { bin += String.fromCharCode(b); });
  return btoa(bin);
};
OTS.decode = function (s) {
  const bin = atob(s);
  const bytes = Uint8Array.from(bin, function (c) { return c.charCodeAt(0); });
  return JSON.parse(new TextDecoder().decode(bytes));
};

/* ---------- CSV ---------- */
OTS.parseCSV = function (text) {
  text = String(text).replace(/^﻿/, "");
  const firstLine = text.split(/\r?\n/, 1)[0] || "";
  const delim = firstLine.indexOf(",") === -1 && firstLine.indexOf(";") !== -1 ? ";" : ",";
  const rows = [];
  let row = [], cell = "", inQ = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (inQ) {
      if (c === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else inQ = false; }
      else cell += c;
    } else if (c === '"') inQ = true;
    else if (c === delim) { row.push(cell); cell = ""; }
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      row.push(cell); cell = ""; rows.push(row); row = [];
    } else cell += c;
  }
  if (cell !== "" || row.length) { row.push(cell); rows.push(row); }
  return rows.filter(function (r) { return r.some(function (x) { return x.trim() !== ""; }); });
};
/* Cells that start with = + - @ are prefixed so spreadsheets never run them as formulas. */
OTS.csvCell = function (v) {
  let s = v === null || v === undefined ? "" : String(v);
  if (typeof v !== "number" && /^[=+\-@\t\r]/.test(s)) s = "'" + s;
  if (/[",\n\r]/.test(s)) s = '"' + s.replace(/"/g, '""') + '"';
  return s;
};
OTS.toCSV = function (rows) { return rows.map(function (r) { return r.map(OTS.csvCell).join(","); }).join("\r\n"); };

/* ---------- files ---------- */
OTS.download = function (filename, text, type) {
  const blob = new Blob([text], { type: type || "application/json" });
  const url = URL.createObjectURL(blob);
  const a = OTS.h("a", { href: url, download: filename });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(function () { URL.revokeObjectURL(url); }, 1500);
};
OTS.api = async function (path, options) {
  options = options || {};
  const headers = Object.assign({ "Content-Type": "application/json" }, options.headers || {});
  if (options.admin) {
    let code = "";
    try { code = sessionStorage.getItem("ots_server_admin_code") || ""; } catch (e) { /* ask again */ }
    if (!code) {
      code = prompt("Enter the host administrator code shown in the server window.") || "";
      if (!/^\d{8}$/.test(code)) throw new Error("A valid 8-digit host administrator code is required.");
      try { sessionStorage.setItem("ots_server_admin_code", code); } catch (e) { /* ask again next time */ }
    }
    headers["X-Admin-Code"] = code;
  }
  const request = Object.assign({}, options, { headers: headers });
  delete request.admin;
  const response = await fetch(path, request);
  let body;
  try { body = await response.json(); } catch (e) { throw new Error("The server returned an invalid response."); }
  if (response.status === 401 && options.admin) {
    try { sessionStorage.removeItem("ots_server_admin_code"); } catch (e) { /* ask again next time */ }
  }
  if (!response.ok) throw new Error(body.error || "The server request failed (" + response.status + ").");
  return body;
};
OTS.slug = function (s) {
  return String(s).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40) || "test";
};

/* ---------- formatting ---------- */
OTS.fmtDate = function (ts) { return new Date(ts).toLocaleString(); };
OTS.fmtClock = function (secs) {
  secs = Math.max(0, Math.floor(secs));
  const hh = Math.floor(secs / 3600), mm = Math.floor((secs % 3600) / 60), ss = secs % 60;
  const p = function (n) { return String(n).padStart(2, "0"); };
  return hh > 0 ? hh + ":" + p(mm) + ":" + p(ss) : p(mm) + ":" + p(ss);
};

/* ---------- toasts ---------- */
OTS.toast = function (msg, kind) {
  const box = document.getElementById("toasts");
  if (!box) return;
  const t = OTS.h("div", { class: "toast " + (kind || "info"), role: "status" }, msg);
  box.append(t);
  setTimeout(function () { t.remove(); }, kind === "error" ? 7000 : 4000);
};
