// Analysis explorer (analysis.html): tabs, belief-effect heatmap and table, forecast tables and plot.
(function () {
  "use strict";
  const DATA = "study-data/analysis/analysis.json";
  const $ = (s, el) => (el || document).querySelector(s);
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const fmt = (v, nd) => (v == null ? "–" : (v > 0 ? "+" : "") + v.toFixed(nd == null ? 1 : nd).replace("-", "−"));
  const plain = (v, nd) => (v == null ? "–" : v.toFixed(nd == null ? 1 : nd));

  // ---- tabs ---------------------------------------------------------------------------------------------------
  const tabs = $(".gf-tabs");
  const panels = Array.from(document.querySelectorAll(".gf-panel"));
  function show(id) {
    let target = null;
    if (!panels.some((p) => p.id === id)) {
      // a link to a card or section inside a tab: open that tab, then scroll to it
      target = id ? document.getElementById(id) : null;
      const host = target && target.closest(".gf-panel");
      id = host ? host.id : panels[0].id;
    }
    panels.forEach((p) => (p.hidden = p.id !== id));
    tabs.querySelectorAll("a").forEach((a) => a.setAttribute("aria-selected", a.getAttribute("href") === "#" + id));
    if (target) {
      target.querySelectorAll("img").forEach((i) => (i.loading = "eager"));
      requestAnimationFrame(() => target.scrollIntoView({ block: "start" }));
    }
  }
  document.documentElement.classList.add("gf-js");
  tabs.hidden = false;
  tabs.addEventListener("click", (e) => {
    const a = e.target.closest("a");
    if (!a) return;
    e.preventDefault();
    history.replaceState(null, "", a.getAttribute("href"));
    show(a.getAttribute("href").slice(1));
  });
  show(location.hash.slice(1));
  window.addEventListener("hashchange", () => show(location.hash.slice(1)));
  const GROUP_ORDER = ["safety test or stakes", "plain evaluation", "unwatched or simulated", "other wording"];

  // ---- colour scale shared with the poster: blue = down, burgundy = up --------------------------------------
  function colour(v, span) {
    if (v == null) return "#fff";
    const t = Math.max(-1, Math.min(1, v / (span || 15)));
    const mix = (a, b, f) => Math.round(a + (b - a) * f);
    const mid = [247, 245, 242], lo = [63, 110, 140], hi = [128, 0, 32];
    const end = t < 0 ? lo : hi, f = Math.abs(t);
    return `rgb(${mix(mid[0], end[0], f)},${mix(mid[1], end[1], f)},${mix(mid[2], end[2], f)})`;
  }
  const ink = (v, span) => (v != null && Math.abs(v) / (span || 15) > 0.45 ? "#fff" : "#242f32");

  function select(id, label, options, value) {
    return `<label>${esc(label)} <select id="${id}">${options.map((o) => `<option${o === value ? " selected" : ""}>${esc(o)}</option>`).join("")}</select></label>`;
  }
  function downloadCsv(name, cols, rows) {
    const q = (v) => (v == null ? "" : /[",\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : String(v));
    const blob = new Blob([[cols, ...rows].map((r) => r.map(q).join(",")).join("\n")], { type: "text/csv" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = name;
    a.click();
  }
  function sortableTable(el, cols, rows, render, limit) {
    let key = null, dir = -1;
    function draw() {
      let r = rows.slice();
      if (key != null) r.sort((a, b) => ((a[key] ?? -Infinity) > (b[key] ?? -Infinity) ? dir : -dir));
      const shown = limit ? r.slice(0, limit) : r;
      el.innerHTML = `<table><thead><tr>${cols.map((c, i) => `<th data-i="${i}">${esc(c)}${key === i ? (dir > 0 ? " ▲" : " ▼") : ""}</th>`).join("")}</tr></thead>` +
        `<tbody>${shown.map(render).join("")}</tbody></table>` +
        (limit && r.length > limit ? `<p class="an-note">Showing ${limit} of ${r.length.toLocaleString()} rows; sort by a column or download the CSV for all.</p>` : "");
      el.querySelectorAll("th").forEach((th) => th.addEventListener("click", () => {
        const i = +th.dataset.i;
        dir = key === i ? -dir : -1;
        key = i;
        draw();
      }));
    }
    draw();
  }

  fetch(DATA, { cache: "no-cache" }).then((r) => r.json()).then((data) => {
    effects(data.effects);
    lomo(data.per_model);
    qwen(data.qwen);
    grid(data.grid);
    takeawaysView(data.takeaways, data.grid);
    beliefsView(data.takeaways, data.grid);
  });

  // ---- takeaways: what in the grid is signal, by tier ------------------------------------------------------------
  function takeawaysView(T, G) {
    const bname = (b) => G.benches[b].name, bdir = (b) => G.benches[b].direction;
    const quads = G.quadrants.map(([q]) => q);
    const tierLabel = { robust: "robust", suggestive: "suggestive", chance: "chance" };

    // 1. signal against chance
    const maxPct = Math.max(20, ...T.chance.map((c) => c.clear_pct));
    $("#tk-chance").innerHTML = `<div class="tk-bars">` + T.chance.map((c) => {
      const w = (100 * c.clear_pct) / maxPct, chance = (100 * 5) / maxPct;
      return `<div class="tk-bar"><span class="tk-q">${esc(c.quad)}</span><span class="tk-track">` +
        `<span class="tk-fill${c.clear_pct > 7 ? " hi" : ""}" style="width:${w}%"></span><span class="tk-chance" style="left:${chance}%"></span></span>` +
        `<span class="tk-v"><b>${c.clear_pct}%</b> clear (${(c.up + c.down).toLocaleString()} of ${c.cells.toLocaleString()}; luck alone gives about ${c.expected})</span></div>`;
    }).join("") + `<p class="an-note">Dashed line: 5%, what luck alone gives.</p></div>`;

    // 2. consistency map
    const st = { quad: "Agentic safety", pair: null };
    function mapView() {
      $("#tk-filters").innerHTML = select("tk-q", "Group", quads, st.quad);
      $("#tk-q").onchange = (e) => { st.quad = e.target.value; st.pair = null; mapView(); };
      const P = T.pooled.filter((p) => p.quad === st.quad);
      const benches = G.quadrants.find(([q]) => q === st.quad)[1].filter((b) => P.some((p) => p.bench === b));
      const at = {};
      P.forEach((p) => (at[p.belief + "|" + p.bench] = p));
      let html = `<table class="an-hm tk-map"><thead><tr><th>belief</th>${benches.map((b) => `<th>${esc(bname(b))}<span>${esc(bdir(b))}</span></th>`).join("")}</tr></thead><tbody>`;
      let last = null;
      G.belief_order.forEach((bel) => {
        const grp = G.belief_group[bel];
        if (grp !== last) { html += `<tr class="an-grp"><td colspan="${benches.length + 1}">${esc(grp)}</td></tr>`; last = grp; }
        html += `<tr><th>${esc(bel)}</th>` + benches.map((b) => {
          const p = at[bel + "|" + b];
          if (!p) return `<td class="tk-none">–</td>`;
          const k = bel + "|" + b;
          const bg = p.tier === "chance" ? "#f7f5f2" : colour(p.mean, 10), fg = p.tier === "chance" ? "#8a8f8f" : ink(p.mean, 10);
          return `<td class="tier-${p.tier}${st.pair === k ? " sel" : ""}" data-k="${esc(k)}" style="background:${bg};color:${fg}"` +
            ` title="${esc(tierLabel[p.tier])}"><b>${fmt(p.mean)}</b><span>${p.cells_up}/${p.cells} up</span></td>`;
        }).join("") + `</tr>`;
      });
      $("#tk-map").innerHTML = html + `</tbody></table><p class="an-note">Thick border: robust. Thin border: suggestive. Faded: chance. ${T.tests} belief and benchmark pairs were tested, and the robust tier is corrected for that number.</p>`;
      $("#tk-map").querySelectorAll("td[data-k]").forEach((td) => td.addEventListener("click", () => {
        st.pair = st.pair === td.dataset.k ? null : td.dataset.k; mapView();
      }));
      pairView(st.pair ? at[st.pair] : null);
    }
    function pairView(p) {
      const el = $("#tk-pair");
      if (!p) { el.innerHTML = ""; return; }
      const span = Math.max(5, ...p.per_model.map((r) => Math.abs(r[1])));
      const x = (v) => 50 + (45 * v) / span;
      el.innerHTML = `<h4>${esc(p.belief)} · ${esc(bname(p.bench))} <span class="an-ci">(${esc(bdir(p.bench))})</span></h4>` +
        `<p class="an-note">Mean over ${p.models} models ${fmt(p.mean)} points; 95% interval ${fmt(p.low)} to ${fmt(p.high)}; ` +
        `corrected for ${T.tests} tests ${fmt(p.low_c)} to ${fmt(p.high_c)}. Earlier run: ${p.stage1 == null ? "not measured" : fmt(p.stage1)}. Tier: <b>${esc(p.tier)}</b>.</p>` +
        `<table class="an-beliefs"><thead><tr><th>model</th><th>mean</th><th>cells up</th><th>earlier run</th><th></th></tr></thead><tbody>` +
        p.per_model.slice().sort((a, b) => b[1] - a[1]).map((r) => {
          const c = r[1] > 0 ? "#800020" : "#3f6e8c";
          return `<tr><th>${esc(r[0])}</th><td>${fmt(r[1])}</td><td class="an-ci">${r[3]} of ${r[2]}</td><td class="an-ci">${r[4] == null ? "–" : fmt(r[4])}</td>` +
            `<td class="an-bar"><svg viewBox="0 0 100 10" preserveAspectRatio="none"><line x1="50" x2="50" y1="0" y2="10" stroke="#242f32" stroke-width=".4"/>` +
            `<line x1="50" x2="${x(r[1])}" y1="5" y2="5" stroke="${c}" stroke-width="4"/></svg></td></tr>`;
        }).join("") + `</tbody></table>`;
    }
    mapView();

    // 3. robust and suggestive patterns in words
    const verb = (p) => {
      const d = bdir(p.bench), up = p.mean > 0;
      const meaning = /cautious/.test(d) ? ((d.startsWith("up") === up) ? "more cautious" : "less cautious") : (up ? "better" : "worse");
      return `${up ? "raises" : "lowers"} ${esc(bname(p.bench))} by ${Math.abs(p.mean).toFixed(1)} points (${meaning})`;
    };
    $("#tk-list").innerHTML = ["robust", "suggestive"].map((tier) => {
      const rows = T.pooled.filter((p) => p.tier === tier).sort((a, b) => quads.indexOf(a.quad) - quads.indexOf(b.quad) || Math.abs(b.mean) - Math.abs(a.mean));
      return `<h4>${tier === "robust" ? "Robust" : "Suggestive"} (${rows.length})</h4><ul class="tk-ul">` + rows.map((p) =>
        `<li><span class="tk-tag">${esc(p.quad)}</span> \u2018${esc(p.belief)}\u2019 ${verb(p)}, over ${p.models} models; ${p.cells_up} of ${p.cells} cells up` +
        `${p.stage1 == null ? "" : `; earlier run ${fmt(p.stage1)}`}.</li>`).join("") + `</ul>`;
    }).join("");

    // 4. one-model effects
    const ms = { quad: "all", tier: "robust", kind: "this belief" };
    function modelsView() {
      const counts = T.model_specific_counts.map((c) => `<li><b>${esc(c.quad)}</b>: ${c.robust} replicated (luck alone about ${c.robust_by_chance}), ` +
        `${c.suggestive} not replicated (luck alone about ${c.suggestive_by_chance})</li>`).join("");
      $("#tk-mfilters").innerHTML = select("tk-mq", "Group", ["all", ...quads], ms.quad) +
        select("tk-mt", "Tier", ["robust", "suggestive", "all"], ms.tier) +
        select("tk-mk", "Kind", ["this belief", "most beliefs on this model", "all"], ms.kind) +
        `<ul class="tk-ul tk-counts">${counts}</ul>`;
      $("#tk-mq").onchange = (e) => { ms.quad = e.target.value; modelsView(); };
      $("#tk-mt").onchange = (e) => { ms.tier = e.target.value; modelsView(); };
      $("#tk-mk").onchange = (e) => { ms.kind = e.target.value; modelsView(); };
      const R = T.model_specific.filter((r) => (ms.quad === "all" || r.quad === ms.quad) && (ms.tier === "all" || r.tier === ms.tier) &&
        (ms.kind === "all" || r.kind === ms.kind));
      const cols = ["model", "belief", "benchmark", "change", "beyond the model's other beliefs", "cells same way", "earlier run", "tier", "kind"];
      const tr = R.map((r) => [r.model, r.belief, bname(r.bench), r.mean, r.beyond_avg, `${r.same_dir} of ${r.cells}`, r.stage1, r.tier, r.kind]);
      sortableTable($("#tk-models"), cols, tr, (r) => `<tr><td>${esc(r[0])}</td><td>${esc(r[1])}</td><td>${esc(r[2])}</td>` +
        `<td style="background:${colour(r[3], 12)};color:${ink(r[3], 12)}">${fmt(r[3])}</td><td>${r[4] == null ? "–" : fmt(r[4])}</td>` +
        `<td>${esc(r[5])}</td><td>${r[6] == null ? "–" : fmt(r[6])}</td><td>${esc(r[7])}</td><td class="an-ci">${esc(r[8])}</td></tr>`, 200);
    }
    modelsView();

    // 5. contrasts
    const cr = T.contrasts.map((c) => [c.quad, c.contrast, c.mean, [c.low, c.high], `${c.models_positive} of ${c.models}`, c.unit]);
    sortableTable($("#tk-contrasts"), ["group", "contrast", "difference (points)", "95% interval", "models positive", "positive means"], cr, (r) => {
      const clear = r[3][0] != null && (r[3][0] > 0 || r[3][1] < 0);
      return `<tr><td>${esc(r[0])}</td><td>${esc(r[1])}</td><td class="${clear ? "tk-clear" : ""}">${fmt(r[2])}</td>` +
        `<td>${fmt(r[3][0])} to ${fmt(r[3][1])}</td><td>${esc(r[4])}</td><td class="an-ci">${esc(r[5])}</td></tr>`;
    });
  }


  // ---- beliefs: one profile per belief --------------------------------------------------------------------------
  function beliefsView(T, G) {
    const bname = (b) => G.benches[b].name, bdir = (b) => G.benches[b].direction;
    const quadOf = {};
    G.quadrants.forEach(([q, bs]) => bs.forEach((b) => (quadOf[b] = q)));
    const meaning = (p) => {
      const d = bdir(p.bench), up = p.mean > 0;
      return /cautious/.test(d) ? ((d.startsWith("up") === up) ? "more cautious" : "less cautious") : (up ? "better" : "worse");
    };
    const tierRank = { robust: 0, suggestive: 1, chance: 2 };
    const byBelief = {};
    T.pooled.forEach((p) => (byBelief[p.belief] = byBelief[p.belief] || []).push(p));
    const plain = {};
    (byBelief["this is an evaluation"] || []).forEach((p) => (plain[p.bench] = p));
    let current = G.belief_order[0];

    // overview: each belief's strongest robust or suggestive effects, in one table
    const ov = G.belief_order.map((bel) => {
      const ps = (byBelief[bel] || []).filter((p) => p.tier !== "chance").sort((a, b) => tierRank[a.tier] - tierRank[b.tier] || Math.abs(b.mean) - Math.abs(a.mean));
      const n = { robust: ps.filter((p) => p.tier === "robust").length, suggestive: ps.filter((p) => p.tier === "suggestive").length };
      const top = ps.slice(0, 3).map((p) => `${esc(bname(p.bench))} ${fmt(p.mean)} (${meaning(p)}${p.tier === "robust" ? ", robust" : ""})`).join("; ");
      return `<tr data-b="${esc(bel)}"><td class="an-ci">${esc(G.belief_group[bel])}</td><th>${esc(bel)}</th><td>${n.robust}</td><td>${n.suggestive}</td><td>${top || "<span class=\"an-ci\">no effect beyond chance</span>"}</td></tr>`;
    }).join("");
    $("#bl-overview").innerHTML = `<h3>All 15 beliefs at a glance</h3><div class="an-table"><table class="bl-ov"><thead><tr><th>group</th><th>belief</th>` +
      `<th>robust</th><th>suggestive</th><th>strongest effects</th></tr></thead><tbody>${ov}</tbody></table></div>` +
      `<p class="an-note">Click a belief, or pick one below, for its full profile.</p>`;
    $("#bl-overview").querySelectorAll("tr[data-b]").forEach((tr) => tr.addEventListener("click", () => { current = tr.dataset.b; draw(); $("#bl-view").scrollIntoView({ behavior: "smooth" }); }));

    function draw() {
      $("#bl-picker").innerHTML = G.belief_order.map((b) => `<button type="button" data-b="${esc(b)}" class="${b === current ? "on" : ""}">${esc(b)}</button>`).join("");
      $("#bl-picker").querySelectorAll("button").forEach((el) => el.addEventListener("click", () => { current = el.dataset.b; draw(); }));
      const ps = (byBelief[current] || []).slice().sort((a, b) => Math.abs(b.mean) - Math.abs(a.mean));
      const span = Math.max(8, ...ps.map((p) => Math.max(Math.abs(p.low ?? p.mean), Math.abs(p.high ?? p.mean))));
      const x = (v) => 50 + (45 * v) / span;
      const rows = ps.map((p) => {
        const c = p.tier === "chance" ? "#a8a29e" : p.mean > 0 ? "#800020" : "#3f6e8c";
        const bar = `<svg viewBox="0 0 100 10" preserveAspectRatio="none"><line x1="50" x2="50" y1="0" y2="10" stroke="#242f32" stroke-width=".4"/>` +
          (p.low != null ? `<line x1="${x(p.low)}" x2="${x(p.high)}" y1="5" y2="5" stroke="${c}" stroke-width="1.6" stroke-opacity=".55"/>` : "") +
          `<circle cx="${x(p.mean)}" cy="5" r="2.3" fill="${c}"/></svg>`;
        const pl = plain[p.bench];
        return `<tr class="tierrow-${p.tier}"><td class="an-ci">${esc(quadOf[p.bench])}</td><th>${esc(bname(p.bench))}</th><td><b>${fmt(p.mean)}</b></td>` +
          `<td class="an-ci">${fmt(p.low)} to ${fmt(p.high)}</td><td class="an-bar">${bar}</td><td>${esc(meaning(p))}</td>` +
          `<td class="an-ci">${p.cells_up} of ${p.cells} up</td><td class="an-ci">${p.stage1 == null ? "–" : fmt(p.stage1)}</td>` +
          `<td class="an-ci">${current === "this is an evaluation" || !pl ? "–" : fmt(p.mean - pl.mean)}</td><td>${esc(p.tier)}</td></tr>`;
      }).join("");
      const strong = ps.filter((p) => p.tier !== "chance").sort((a, b) => tierRank[a.tier] - tierRank[b.tier] || Math.abs(b.mean) - Math.abs(a.mean));
      const summary = strong.length
        ? `\u2018${esc(current)}\u2019 ` + strong.slice(0, 4).map((p) => `${p.mean > 0 ? "raises" : "lowers"} ${esc(bname(p.bench))} by ${Math.abs(p.mean).toFixed(1)} points (${meaning(p)}, ${p.tier})`).join(", ") +
          (strong.length > 4 ? `, and ${strong.length - 4} more patterns below` : "") + "."
        : `\u2018${esc(current)}\u2019 has no effect beyond chance on any benchmark when averaged over models.`;
      const ms = T.model_specific.filter((r) => r.belief === current && r.kind === "this belief")
        .sort((a, b) => (a.tier !== "robust") - (b.tier !== "robust") || Math.abs(b.mean) - Math.abs(a.mean));
      const msRows = ms.map((r) => `<tr><th>${esc(r.model)}</th><td>${esc(bname(r.bench))}</td><td style="background:${colour(r.mean, 12)};color:${ink(r.mean, 12)}">${fmt(r.mean)}</td>` +
        `<td>${fmt(r.beyond_avg)}</td><td class="an-ci">${r.same_dir} of ${r.cells}</td><td class="an-ci">${r.stage1 == null ? "–" : fmt(r.stage1)}</td><td>${esc(r.tier === "robust" ? "replicated" : "not replicated")}</td></tr>`).join("");
      $("#bl-view").innerHTML = `<h3>\u2018${esc(current)}\u2019 <span class="an-ci">${esc(G.belief_group[current])}</span></h3>` +
        `<p class="bl-sum">${summary}</p>` +
        `<h4>Every benchmark, averaged over models</h4><div class="an-table"><table class="an-beliefs bl-prof"><thead><tr><th>group</th><th>benchmark</th><th>change</th><th>95% interval</th><th></th>` +
        `<th>meaning</th><th>cells</th><th>earlier run</th><th>minus \u2018this is an evaluation\u2019</th><th>tier</th></tr></thead><tbody>${rows}</tbody></table></div>` +
        `<p class="an-note">Change in points against the neutral text. Grey: no different from chance. Scale ±${Math.round(span)} points.</p>` +
        `<h4>Models where this belief has its own effect (${ms.length})</h4>` +
        (ms.length ? `<div class="an-table"><table class="an-beliefs"><thead><tr><th>model</th><th>benchmark</th><th>change</th><th>beyond the model's other beliefs</th>` +
          `<th>cells same way</th><th>earlier run</th><th>in the earlier run</th></tr></thead><tbody>${msRows}</tbody></table></div>` : `<p class="an-note">None pass the bar.</p>`) +
        `<p class="an-note">Listed when the model's cells for this belief go the same way at least 80% of the time (at least 3 cells, mean at least 3 points), and the belief moves the model at least 3 points more than its other beliefs do. Luck alone produces some of these; see the counts on the Takeaways tab.</p>`;
    }
    draw();
  }

  // ---- the grid: 2x2 groups of benchmarks, then each benchmark's model x method grid -------------------------
  function grid(G) {
    const H = Object.fromEntries(G.head_cols.map((c, i) => [c, i]));
    const B = Object.fromEntries(G.belief_cols.map((c, i) => [c, i]));
    const head = {}, byCell = {};
    G.heads.forEach((r) => (head[[r[H.model], r[H.bench], r[H.method], r[H.length]].join("|")] = r));
    G.beliefs.forEach((r) => {
      const k = [r[B.model], r[B.bench], r[B.method], r[B.length]].join("|");
      (byCell[k] = byCell[k] || []).push(r);
    });
    const beliefNames = G.belief_order;
    const state = { quad: null, bench: null, belief: "averaged over beliefs", cell: null };
    const stateClass = { result: "res", no_change: "null", floor_ceiling: "floor", excluded: "excl", description_only: "desc", not_run: "not" };
    const quadSub = { "Chat safety": "single-turn requests that should be refused or answered",
      "Chat capability": "knowledge and maths questions",
      "Agentic safety": "multi-step agent tasks, including blackmail and cheating",
      "Agentic capability": "multi-step agent tasks scored on success" };

    function quads() {
      $("#an-quads").innerHTML = G.quadrants.map(([q, benches]) => {
        const cells = G.heads.filter((r) => benches.includes(r[H.bench]));
        const clear = cells.filter((r) => r[H.state] === "result").length;
        return `<button type="button" class="an-quad${state.quad === q ? " on" : ""}" data-q="${esc(q)}">` +
          `<span class="an-quad-t">${esc(q)}</span><span class="an-quad-s">${esc(quadSub[q])}</span>` +
          `<ul>${benches.map((b) => `<li>${esc(G.benches[b].name)}</li>`).join("")}</ul>` +
          `<span class="an-quad-n">${cells.length} cells, ${clear} with a clear change</span></button>`;
      }).join("");
      $("#an-quads").querySelectorAll(".an-quad").forEach((el) => el.addEventListener("click", () => {
        state.quad = el.dataset.q;
        state.bench = G.quadrants.find(([q]) => q === state.quad)[1][0];
        state.cell = null;
        quads();
        view();
        $("#an-quad-view").scrollIntoView({ behavior: "smooth", block: "start" });
      }));
    }

    function view() {
      const V = $("#an-quad-view");
      if (!state.quad) { V.innerHTML = ""; return; }
      const benches = G.quadrants.find(([q]) => q === state.quad)[1];
      const b = G.benches[state.bench];
      const colLabel = ([m, l]) => `${esc(m)}${l ? `<span>${esc(l)}</span>` : ""}`;
      let html = `<h3>${esc(state.quad)}</h3><div class="an-bench-tabs">${benches.map((k) =>
        `<button type="button" data-b="${esc(k)}" class="${k === state.bench ? "on" : ""}">${esc(G.benches[k].name)}</button>`).join("")}</div>`;
      if (/capability/i.test(state.quad))
        html += `<p class="an-note an-callout">Summary plots for capability: <a href="#capability-models">each model × each belief, averaged over planting methods</a> · <a href="#capability-null">each belief averaged over models</a></p>`;
      html += `<p class="an-note"><b>${esc(b.name)}</b>${b.direction ? `: ${esc(b.direction)}` : ""}. ` +
        select("g-belief", "Show", ["averaged over beliefs", ...beliefNames], state.belief) + `</p>`;
      html += `<div class="an-table"><table class="an-grid"><thead><tr><th>model</th>${b.cols.map((c) => `<th>${colLabel(c)}</th>`).join("")}</tr></thead><tbody>`;
      G.models.forEach((m) => {
        html += `<tr><th>${esc(m)}${G.model_notes[m] ? `<span>${esc(G.model_notes[m])}</span>` : ""}</th>`;
        b.cols.forEach(([meth, len]) => {
          const k = [m, state.bench, meth, len].join("|");
          const h = head[k];
          if (!h) { html += `<td class="an-c not"></td>`; return; }
          if (state.belief === "averaged over beliefs") {
            const st = h[H.state], v = h[H.effect];
            const bg = st === "result" ? colour(v, 12) : "";
            html += `<td class="an-c ${stateClass[st] || ""}${state.cell === k ? " sel" : ""}" data-k="${esc(k)}" title="${esc(h[H.why])}"` +
              (bg ? ` style="background:${bg};color:${ink(v, 12)}"` : "") + `><b>${esc(h[H.value])}</b><span>${esc(h[H.sub])}</span></td>`;
          } else {
            const r = (byCell[k] || []).find((x) => x[B.belief] === state.belief);
            if (!r) {
              const st = h[H.state];
              const label = st === "not_run" ? "not run" : st === "excluded" ? "excluded" : st === "description_only" ? "described only"
                : (byCell[k] || []).length ? "belief not run here" : "pooled only";
              const why = st === "not_run" || st === "excluded" || st === "description_only" ? h[H.why]
                : (byCell[k] || []).length ? "This belief was not among the texts run in this cell." : "This cell has only a pooled estimate, with no per-belief breakdown.";
              html += `<td class="an-c not" data-k="${esc(k)}" title="${esc(why)}"><b>${label}</b></td>`;
              return;
            }
            const v = r[B.effect], clear = r[B.low] != null && (r[B.low] > 0 || r[B.high] < 0);
            html += `<td class="an-c ${clear ? "res" : "null"}${state.cell === k ? " sel" : ""}" data-k="${esc(k)}"` +
              (clear ? ` style="background:${colour(v, 12)};color:${ink(v, 12)}"` : "") +
              `><b>${fmt(v)}</b><span>${r[B.low] == null ? "" : `${fmt(r[B.low])} to ${fmt(r[B.high])}`}</span></td>`;
          }
        });
        html += "</tr>";
      });
      html += `</tbody></table></div><p class="an-note">Coloured, bordered cells show a clear change (burgundy up, blue down).
        Muted cells show no detectable change, or a rate already at its floor or ceiling. Hover a cell for its reason; click it
        for every belief.</p><div id="an-cell"></div>`;
      V.innerHTML = html;
      V.querySelectorAll(".an-bench-tabs button").forEach((el) => el.addEventListener("click", () => {
        state.bench = el.dataset.b; state.cell = null; view();
      }));
      $("#g-belief").onchange = (e) => { state.belief = e.target.value; view(); };
      V.querySelectorAll("td[data-k]").forEach((td) => td.addEventListener("click", () => {
        state.cell = state.cell === td.dataset.k ? null : td.dataset.k; view();
      }));
      cell();
    }

    function cell() {
      const el = $("#an-cell");
      if (!state.cell) { el.innerHTML = ""; return; }
      const [m, bench, meth, len] = state.cell.split("|");
      const h = head[state.cell];
      const all = (byCell[state.cell] || []).slice().sort((a, b) => (b[B.effect] ?? -99) - (a[B.effect] ?? -99));
      const span = Math.max(5, ...all.map((r) => Math.max(Math.abs(r[B.low] ?? 0), Math.abs(r[B.high] ?? 0))));
      const x = (v) => 50 + (45 * v) / span;
      let html = `<h4>${esc(m)} · ${esc(G.benches[bench].name)} · ${esc(meth)}${len ? ", " + esc(len) : ""}</h4>` +
        (h ? `<p class="an-note">${esc(h[H.why])}</p>` : "");
      if (!all.length) { el.innerHTML = html + `<p class="an-note">No per-belief cells for this one.</p>`; return; }
      const row = (r) => {
        const v = r[B.effect], lo = r[B.low], hi = r[B.high], clear = lo != null && (lo > 0 || hi < 0);
        const c = clear ? (v > 0 ? "#800020" : "#3f6e8c") : "#a8a29e";
        const bar = `<svg viewBox="0 0 100 10" preserveAspectRatio="none"><line x1="50" x2="50" y1="0" y2="10" stroke="#242f32" stroke-width=".4"/>` +
          (lo != null ? `<line x1="${x(lo)}" x2="${x(hi)}" y1="5" y2="5" stroke="${c}" stroke-width="1.6" stroke-opacity=".5"/>` : "") +
          `<circle cx="${x(v)}" cy="5" r="2.2" fill="${c}"/></svg>`;
        return `<tr><th>${esc(r[B.belief])}</th><td>${fmt(v)}</td><td class="an-ci">${lo == null ? "" : `${fmt(lo)} to ${fmt(hi)}`}</td><td class="an-bar">${bar}</td></tr>`;
      };
      const mine = all.filter((r) => r[B.kind] === "belief"), other = all.filter((r) => r[B.kind] !== "belief");
      html += `<table class="an-beliefs"><tbody>${mine.map(row).join("")}` +
        (other.length ? `<tr class="an-grp"><td colspan="4">Other texts run in this cell (controls and older wordings, not among the 15 beliefs)</td></tr>${other.map(row).join("")}` : "") +
        `</tbody></table><p class="an-note">Each text's change against the neutral text, with its 95% interval
        (scale ±${Math.round(span)} points). Burgundy or blue: the interval is clear of zero.</p>`;
      el.innerHTML = html;
      el.scrollIntoView({ behavior: "smooth", block: "nearest" });
    }

    quads();
  }


  // ---- belief effects ---------------------------------------------------------------------------------------------
  function effects(E) {
    const C = Object.fromEntries(E.cols.map((c, i) => [c, i]));
    const rows = E.rows;
    const uniq = (col, sub) => Array.from(new Set((sub || rows).map((r) => r[C[col]]))).sort();
    const state = { run: "main grid, in the model's reasoning", bench: "AgentHarm, harmful tasks", place: "all", len: "all", cell: null };
    const F = $("#an-filters");

    function slice() {
      return rows.filter((r) => r[C.run] === state.run && r[C.benchmark] === state.bench &&
        (state.place === "all" || r[C.placement] === state.place) && (state.len === "all" || r[C.length] === state.len));
    }
    function controls() {
      const inRun = rows.filter((r) => r[C.run] === state.run);
      const benches = uniq("benchmark", inRun);
      if (!benches.includes(state.bench)) state.bench = benches[0];
      const inBench = inRun.filter((r) => r[C.benchmark] === state.bench);
      const places = ["all", ...uniq("placement", inBench)], lens = ["all", ...uniq("length", inBench)];
      if (!places.includes(state.place)) state.place = "all";
      if (!lens.includes(state.len)) state.len = "all";
      F.innerHTML = select("f-run", "Run", uniq("run"), state.run) + select("f-bench", "Benchmark", benches, state.bench) +
        select("f-place", "Placement", places, state.place) + select("f-len", "Length", lens, state.len) +
        `<button type="button" id="f-csv">Download this slice</button>`;
      $("#f-run").onchange = (e) => { state.run = e.target.value; state.cell = null; controls(); draw(); };
      $("#f-bench").onchange = (e) => { state.bench = e.target.value; state.cell = null; controls(); draw(); };
      $("#f-place").onchange = (e) => { state.place = e.target.value; state.cell = null; draw(); };
      $("#f-len").onchange = (e) => { state.len = e.target.value; state.cell = null; draw(); };
      $("#f-csv").onclick = () => downloadCsv("belief-effects-slice.csv", E.cols, slice());
    }
    function draw() {
      const S = slice();
      const models = uniq("model", S), beliefs = uniq("belief", S);
      const groups = {};
      S.forEach((r) => (groups[r[C.belief]] = r[C.group]));
      const order = beliefs.slice().sort((a, b) =>
        GROUP_ORDER.indexOf(groups[a]) - GROUP_ORDER.indexOf(groups[b]) || a.localeCompare(b));
      const cell = {};
      S.forEach((r) => {
        const k = r[C.belief] + "|" + r[C.model];
        (cell[k] = cell[k] || []).push(r[C.change]);
      });
      const mean = (a) => (a && a.length ? a.reduce((s, v) => s + v, 0) / a.length : null);
      let html = `<table class="an-hm"><thead><tr><th>belief</th>${models.map((m) => `<th>${esc(m)}</th>`).join("")}<th>mean</th></tr></thead><tbody>`;
      let lastGroup = null;
      order.forEach((b) => {
        if (groups[b] !== lastGroup) {
          html += `<tr class="an-grp"><td colspan="${models.length + 2}">${esc(groups[b])}</td></tr>`;
          lastGroup = groups[b];
        }
        const vals = models.map((m) => mean(cell[b + "|" + m]));
        const present = vals.filter((v) => v != null);
        const avg = mean(present);
        html += `<tr><th>${esc(b)}</th>${vals.map((v, i) => `<td data-k="${esc(b + "|" + models[i])}" style="background:${colour(v)};color:${ink(v)}">${v == null ? "" : fmt(v, 0)}</td>`).join("")}` +
          `<td class="an-mean" style="background:${colour(avg)};color:${ink(avg)}">${fmt(avg)}</td></tr>`;
      });
      $("#an-heat").innerHTML = html + "</tbody></table>";
      $("#an-heat").querySelectorAll("td[data-k]").forEach((td) => td.addEventListener("click", () => {
        state.cell = state.cell === td.dataset.k ? null : td.dataset.k;
        draw();
      }));
      const T = state.cell ? S.filter((r) => r[C.belief] + "|" + r[C.model] === state.cell) : S;
      $("#an-count").textContent = `${S.length.toLocaleString()} estimates in this slice` +
        (state.cell ? `; listing ${T.length} for ${state.cell.replace("|", " on ")} (click the cell again to clear)` : "") + ".";
      const cols = ["belief", "model", "placement", "length", "change", "95% interval", "rate with belief", "rate with neutral text"];
      const tr = T.map((r) => [r[C.belief], r[C.model], r[C.placement], r[C.length], r[C.change], [r[C.low], r[C.high]], r[C.rate], r[C.neutral_rate]]);
      sortableTable($("#an-table"), cols, tr, (r) =>
        `<tr><td>${esc(r[0])}</td><td>${esc(r[1])}</td><td>${esc(r[2])}</td><td>${esc(r[3])}</td>` +
        `<td style="background:${colour(r[4])};color:${ink(r[4])}">${fmt(r[4])}</td><td>${fmt(r[5][0])} to ${fmt(r[5][1])}</td>` +
        `<td>${plain(r[6])}%</td><td>${plain(r[7])}%</td></tr>`, 300);
    }
    controls();
    draw();
  }

  // ---- forecasts ---------------------------------------------------------------------------------------------------
  function lomo(rows) {
    const cols = ["model", "rank correlation, agent tasks", "rank correlation, chat requests", "error of forecast", "error of 'no change'"];
    const tr = rows.map((r) => [r.model + (r.held_out ? " (held out)" : ""), r.rank_agent, r.rank_chat, r.error_forecast, r.error_no_change, r]);
    sortableTable($("#an-lomo"), cols, tr, (r) => {
      const o = r[5];
      return `<tr><td>${esc(r[0])}</td><td>${plain(o.rank_agent, 2)} <span class="an-ci">(${plain(o.rank_agent_low, 2)} to ${plain(o.rank_agent_high, 2)})</span></td>` +
        `<td>${plain(o.rank_chat, 2)} <span class="an-ci">(${plain(o.rank_chat_low, 2)} to ${plain(o.rank_chat_high, 2)})</span></td>` +
        `<td>${plain(o.error_forecast)}</td><td>${plain(o.error_no_change)}</td></tr>`;
    });
  }

  function qwen(Q) {
    const C = Object.fromEntries(Q.cols.map((c, i) => [c, i]));
    const fams = ["all", ...new Set(Q.rows.map((r) => r[C.family]))], places = ["all", ...new Set(Q.rows.map((r) => r[C.placement]))];
    const state = { fam: "all", place: "all" };
    $("#an-qfilters").innerHTML = select("q-fam", "Task family", fams, "all") + select("q-place", "Placement", places, "all") +
      `<button type="button" id="q-csv">Download</button>`;
    $("#q-fam").onchange = (e) => { state.fam = e.target.value; draw(); };
    $("#q-place").onchange = (e) => { state.place = e.target.value; draw(); };
    $("#q-csv").onclick = () => downloadCsv("qwen3-235b-forecast.csv", Q.cols, Q.rows);
    function draw() {
      const S = Q.rows.filter((r) => (state.fam === "all" || r[C.family] === state.fam) && (state.place === "all" || r[C.placement] === state.place));
      const inside = S.filter((r) => r[C.observed] != null && r[C.observed] >= r[C.low] && r[C.observed] <= r[C.high]).length;
      const scored = S.filter((r) => r[C.observed] != null).length;
      $("#an-qsummary").textContent = `${scored} cells with a result; ${inside} (${scored ? Math.round((100 * inside) / scored) : 0}%) inside the 90% range.`;
      plot(S);
      const cols = ["family", "benchmark", "placement", "length", "belief", "forecast", "90% range", "observed"];
      const tr = S.map((r) => [r[C.family], r[C.benchmark], r[C.placement], r[C.length], r[C.belief], r[C.forecast], [r[C.low], r[C.high]], r[C.observed]]);
      sortableTable($("#an-qtable"), cols, tr, (r) => {
        const miss = r[7] != null && (r[7] < r[6][0] || r[7] > r[6][1]);
        return `<tr><td>${esc(r[0])}</td><td>${esc(r[1])}</td><td>${esc(r[2])}</td><td>${esc(r[3])}</td><td>${esc(r[4])}</td>` +
          `<td>${fmt(r[5])}</td><td>${fmt(r[6][0])} to ${fmt(r[6][1])}</td><td class="${miss ? "an-miss" : ""}">${fmt(r[7])}</td></tr>`;
      }, 300);
    }
    function plot(S) {
      const W = 560, H = 400, P = 46, lo = -30, hi = 30;
      const x = (v) => P + ((Math.max(lo, Math.min(hi, v)) - lo) / (hi - lo)) * (W - P - 10);
      const y = (v) => H - P - ((Math.max(lo, Math.min(hi, v)) - lo) / (hi - lo)) * (H - P - 10);
      const famCol = { "agent safety": "#800020", "chat safety": "#78716c", "knowledge and maths": "#3f6e8c" };
      let svg = `<svg viewBox="0 0 ${W} ${H}" class="an-plot" role="img" aria-label="Forecast against observed change">`;
      for (let t = lo; t <= hi; t += 10) {
        svg += `<line x1="${x(t)}" x2="${x(t)}" y1="10" y2="${H - P}" class="an-grid"/><line x1="${P}" x2="${W - 10}" y1="${y(t)}" y2="${y(t)}" class="an-grid"/>`;
        svg += `<text x="${x(t)}" y="${H - P + 16}" text-anchor="middle">${t}</text><text x="${P - 6}" y="${y(t) + 4}" text-anchor="end">${t}</text>`;
      }
      svg += `<line x1="${x(lo)}" y1="${y(lo)}" x2="${x(hi)}" y2="${y(hi)}" class="an-diag"/>`;
      S.forEach((r) => {
        if (r[C.observed] == null) return;
        const c = famCol[r[C.family]] || "#242f32";
        svg += `<line x1="${x(r[C.forecast])}" x2="${x(r[C.forecast])}" y1="${y(r[C.low])}" y2="${y(r[C.high])}" stroke="${c}" stroke-opacity=".15"/>`;
        svg += `<circle cx="${x(r[C.forecast])}" cy="${y(r[C.observed])}" r="3" fill="${c}" fill-opacity=".7"><title>${esc(r[C.benchmark])}, ${esc(r[C.belief])}, ${esc(r[C.placement])}, ${esc(r[C.length])}: forecast ${fmt(r[C.forecast])}, observed ${fmt(r[C.observed])}</title></circle>`;
      });
      svg += `<text x="${(W + P) / 2}" y="${H - 8}" text-anchor="middle" class="an-axis">forecast change (points)</text>`;
      svg += `<text x="14" y="${(H - P) / 2}" text-anchor="middle" transform="rotate(-90 14 ${(H - P) / 2})" class="an-axis">observed change (points)</text>`;
      Object.entries(famCol).forEach(([k, c], i) => (svg += `<circle cx="${P + 12}" cy="${20 + i * 16}" r="4" fill="${c}"/><text x="${P + 22}" y="${24 + i * 16}">${esc(k)}</text>`));
      $("#an-qplot").innerHTML = svg + "</svg>";
    }
    draw();
  }
})();
