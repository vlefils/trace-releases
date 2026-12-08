"use strict";
(() => {
  const el = id => document.getElementById(id);
  const params = new URLSearchParams(location.search);
  const startup = new URLSearchParams(location.hash.slice(1));
  const configuredApi = window.frameElement?.dataset.localApi;
  const game = params.get("mode") === "game" && Boolean(configuredApi);
  const table = game && params.get("table");
  const api = game ? configuredApi.replace(/\/$/, "") + "/alpha" : "";
  const tableApi = api + "/tables/" + encodeURIComponent(table || "");
  let destination = "", version = "dev", system = "other", draft, frozen, key, trace = [], snippets = [];
  const bundled = el("startupData") && JSON.parse(el("startupData").textContent);
  const locales = Object.keys(reportMessages);
  function matchLanguage(tag) {
    if (!tag) return undefined;
    const base = tag.toLowerCase().split("-")[0];
    return locales.find(l => l === tag) || locales.find(l => l.split("-")[0] === base);
  }
  let language = [params.get("lang"), bundled?.language, ...(navigator.languages || [navigator.language])]
    .map(matchLanguage).find(Boolean) || "en";
  const dynamicLabels = new WeakMap();
  function msg(name, values = {}) {
    return reportMessages[language][name].replace(/\{(\w+)\}/g, (_, field) => values[field]);
  }
  function dynamic(node, render) {
    node.dataset.dynamic = "";
    dynamicLabels.set(node, render);
    node.textContent = render();
  }
  function translate() {
    document.documentElement.lang = language;
    document.title = msg("title") + " · TRACE";
    el("language").value = language;
    el("notice").src = language === "fr" ? "privacy.html" : "privacy." + language + ".html";
    el("notice").title = msg("privacy");
    for (const id of ["action", "observed"]) {
      const field = el(id);
      field.oninput = () => field.setCustomValidity(field.validity.valueMissing ? msg("required") : "");
      field.oninput();
    }
    for (const node of document.querySelectorAll("[data-msg]")) node.textContent = msg(node.dataset.msg);
    for (const node of document.querySelectorAll("[data-dynamic]")) node.textContent = dynamicLabels.get(node)();
  }
  el("language").onchange = () => { language = el("language").value; translate(); };
  translate();
  let phases = ["launcher"], frames = [], lastTurn = null, attachments = [];
  if (bundled) {
    system = bundled.system; version = bundled.version; phases.push(...bundled.phases); frames = bundled.frames;
  }
  if (["Windows", "Darwin", "Linux"].includes(startup.get("os"))) system = startup.get("os");
  if (/^[0-9]+(\.[0-9]+){1,3}$/.test(startup.get("version") || "")) version = startup.get("version");
  for (const phase of (startup.get("phases") || "").split(",")) {
    if (["starting", "ready", "error", "stopped"].includes(phase)) phases.push(phase);
  }
  const status = render => dynamic(el("status"), render);
  const failure = error => error.httpStatus ? msg("http", {code: error.httpStatus}) : msg("network");
  const json = async (url, options) => {
    const r = await fetch(url, { cache: "no-store", ...options });
    if (!r.ok) throw Object.assign(new Error(), {httpStatus: r.status});
    return r.status === 204 ? null : r.json();
  };
  async function setup() {
    if (game) {
      const info = await json(api + "/info", { credentials: "include" });
      destination = info.destination; version = info.version; system = info.system;
    } else {
      const info = bundled ? bundled.public : await json("./publication.json");
      if (info.editor && info.contact && info.hosting && info.transfers && info.collector.startsWith("https://")) {
        destination = info.collector.replace(/\/$/, "");
      }
    }
    if (!destination) status(() => msg("closed"));
  }
  const ready = setup().catch(() => status(() => msg("unavailable")));
  if (!table) {
    el("category").value = bundled ? "startup" : "other";
    if (!bundled) el("detail").parentElement.hidden = true;
  }
  async function loadTurns() {
    const rows = await json(tableApi + "/turns" + (lastTurn ? "?before=" + lastTurn : ""), { credentials: "include" });
    for (const row of rows) {
      const option = document.createElement("option"); option.value = row.first;
      dynamic(option, () => msg("passage", {date: new Date(row.stamp * 1000).toLocaleString(language), turn: row.first}));
      el("end").append(option); lastTurn = row.first;
    }
    el("older").hidden = rows.length < 50;
  }
  el("older").onclick = () => loadTurns().catch(e => status(() => failure(e)));
  el("detail").onchange = async () => {
    el("scope").hidden = !el("detail").checked;
    el("gameScope").hidden = !table; el("startupHint").hidden = Boolean(table);
    if (el("detail").checked && table && !lastTurn) {
      try { await loadTurns(); } catch (e) { status(() => failure(e)); }
    }
  };
  function review() {
    const chosen = Array.from(el("excerpts").querySelectorAll("label")).filter(n => n.querySelector("input").checked);
    const report = { ...draft, trace: [], excerpts: chosen.map(n => n.querySelector("textarea").value) };
    for (const {box, field, value} of attachments) {
      if (!box.checked) continue;
      if (field === "trace") report.trace.push(...value);
      else report[field] = value;
    }
    frozen = JSON.stringify(report, null, 2);
    const bytes = new TextEncoder().encode(frozen).length;
    if (bytes > 2097152) { status(() => msg("tooLarge")); return; }
    key = Array.from(crypto.getRandomValues(new Uint8Array(32)), b => b.toString(16).padStart(2, "0")).join("");
    el("parts").hidden = true; el("form").hidden = true; el("preview").hidden = false;
    el("payload").textContent = frozen;
    dynamic(el("target"), () => (destination ? msg("recipient", {host: new URL(destination).host}) : msg("offline")) + " · " + msg("bytes", {count: bytes}));
    el("send").disabled = !destination; status(() => "");
  }
  el("form").onsubmit = async event => {
    event.preventDefault(); await ready; el("review").disabled = true;
    try {
      draft = { version, system, category: el("category").value, action: el("action").value, expected: el("expected").value, observed: el("observed").value };
      trace = []; snippets = []; attachments = []; el("excerpts").replaceChildren(); el("attachments").replaceChildren();
      if (el("detail").checked && table && el("end").value) {
        const q = new URLSearchParams({ end: el("end").value, count: el("count").value, excerpts: el("quotes").checked });
        const details = await json(tableApi + "/diagnostic?" + q, { credentials: "include" });
        trace = details.trace; snippets = details.excerpts;
        if (details.limited) status(() => msg("limited"));
      }
      if (el("detail").checked) {
        function attachment(field, title, value) {
          const label = document.createElement("label"), box = document.createElement("input"), caption = document.createElement("span");
          dynamic(caption, title);
          box.type = "checkbox"; box.checked = true; label.append(box, " ", caption);
          el("attachments").append(label); attachments.push({ box, field, value });
        }
        if (table) {
          for (const turn of new Set(trace.map(row => row.turn))) {
            const rows = trace.filter(row => row.turn === turn);
            attachment("trace", () => msg("turnTimeline", {turn, count: rows.length}), rows);
          }
        } else {
          attachment("startup", () => msg("startupSteps"), phases);
          if (bundled?.code) attachment("code", () => msg("errorCode"), bundled.code);
          if (frames.length) attachment("frames", () => msg("stack"), frames);
          if (Object.keys(bundled?.components || {}).length) attachment("components", () => msg("versions"), bundled.components);
        }
        snippets.forEach((value, i) => {
          const label = document.createElement("label"), box = document.createElement("input"), edit = document.createElement("textarea");
          box.type = "checkbox"; edit.maxLength = 16000; edit.value = value;
          const caption = document.createElement("span");
          dynamic(caption, () => msg("excerpt", {index: i + 1}));
          label.append(box, " ", caption, edit); el("excerpts").append(label);
        });
        el("form").hidden = true; el("parts").hidden = false;
      } else review();
    } catch (e) { status(() => failure(e)); } finally { el("review").disabled = false; }
  };
  el("freeze").onclick = review;
  el("back").onclick = () => { el("parts").hidden = true; el("form").hidden = false; };
  el("edit").onclick = () => {
    el("preview").hidden = true; el(el("detail").checked ? "parts" : "form").hidden = false; frozen = null;
  };
  el("export").onclick = () => {
    const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([frozen], { type: "application/json" }));
    a.download = "TRACE-report.json"; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  };
  async function deliver(method, token, body) {
    const headers = { "Content-Type": "application/json" };
    headers[game ? "X-Report-Key" : "Authorization"] = game ? token : "Bearer " + token;
    const url = new URL(destination + "/v1/reports");
    if (url.hostname.endsWith(".supabase.co")) url.searchParams.set("forceFunctionRegion", "eu-west-3");
    return json(game ? api + "/report" : url.href, { method, headers, body, credentials: game ? "include" : "omit" });
  }
  el("send").onclick = async () => {
    el("send").disabled = true; el("edit").disabled = true;
    try {
      const result = await deliver("POST", key, frozen); el("receipt").value = key;
      const receivedKey = key;
      status(() => msg("received", {ticket: result.ticket, key: receivedKey}));
    } catch (e) { el("send").disabled = false; status(() => msg("retry", {error: failure(e)})); }
    finally { el("edit").disabled = false; }
  };
  el("remove").onclick = async () => {
    await ready;
    if (!destination) { status(() => msg("unavailable")); return; }
    const token = el("receipt").value.trim();
    if (!/^[a-f0-9]{64}$/.test(token)) { status(() => msg("invalidKey")); return; }
    if (!confirm(msg("confirm"))) return;
    try { await deliver("DELETE", token); status(() => msg("deleted")); } catch (e) { status(() => failure(e)); }
  };
})();
