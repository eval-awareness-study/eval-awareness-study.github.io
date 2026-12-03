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
    if (!panels.some((p) => p.id === id)) id = panels[0].id;
    panels.forEach((p) => (p.hidden = p.id !== id));
    tabs.querySelectorAll("a").forEach((a) => a.setAttribute("aria-selected", a.getAttribute("href") === "#" + id));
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

  fetch(DATA).then((r) => r.json()).then((data) => {
    effects(data.effects);
    lomo(data.per_model);
    qwen(data.qwen);
  });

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
