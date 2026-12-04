/* 卫戍协议 · 盟约筛选 —— 纯前端实现，无依赖 */
const MAX_CORE = 5;
const MAX_SUB = 5;
const TIERS = ["Ⅰ", "Ⅱ", "Ⅲ", "Ⅳ", "Ⅴ", "Ⅵ"];
const TIER_VALUE = { "Ⅰ": 1, "Ⅱ": 2, "Ⅲ": 3, "Ⅳ": 4, "Ⅴ": 5, "Ⅵ": 6 };

const state = {
  bans: new Set(),
  query: "",
  tier: "",
  showBanned: false,
};

let COV = [];
let OPS = [];
const COV_BY_ID = new Map();

const $ = (sel) => document.querySelector(sel);
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const tierStyle = (color) => "color:" + color + ";border-color:" + color + "44";
const covStyle = (c) => "--c:" + c.color + ";--c-bg:" + c.color + "14;--c-line:" + c.color + "3d";
const ASSET = "../../";

const covTip = (c) => {
  if (!c.effect) return c.name;
  const text = c.effect.length > 150 ? c.effect.slice(0, 150) + "…" : c.effect;
  return c.name + "（需 " + c.need + " 人）\n" + text;
};

const avaHtml = (op, cls) => (op.avatar
  ? '<img class="' + cls + '" src="' + ASSET + op.avatar + '" alt="" loading="lazy" decoding="async" />'
  : '<span class="' + cls + ' ava-fallback">' + esc(op.name.slice(0, 1)) + "</span>");

const TRAIT_COLORS = {
  "持续叠加": "#5ad1c8",
  "单次叠加": "#ffd166",
  "作战能力": "#ff8f6b",
  "整备能力": "#7fb2ff",
  "特异化": "#c9a0ff",
};

function traitTag(type) {
  if (!type) return "";
  const color = TRAIT_COLORS[type] || "#93a8b8";
  return '<span class="tt" style="color:' + color + ";border-color:" + color + "55;background:" + color + '14">' + esc(type) + "</span>";
}

function covBadge(c) {
  return '<span class="cov" style="' + covStyle(c) + '" title="' + esc(covTip(c)) + '">' +
    (c.icon ? '<img class="cov-ico" src="' + ASSET + c.icon + '" alt="" loading="lazy" />' : "") +
    esc(c.name) + "</span>";
}

init();

async function init() {
  try {
    const [covData, opData] = await Promise.all([
      fetchJson("../../data/covenants.json"),
      fetchJson("../../data/operators.json"),
    ]);
    COV = covData.items.map((c) => ({ ...c, need: c.need || (c.type === "core" ? 3 : 2) }));
    OPS = opData.items.map((o) => ({ ...o, tierVal: TIER_VALUE[o.tier] || 0 }));
    COV.forEach((c) => COV_BY_ID.set(c.id, c));
    $("#data-version").textContent = covData.meta.season + " · " + new Date(covData.meta.fetchedAt).toLocaleDateString("zh-CN");
  } catch (err) {
    showLoadError(err);
    return;
  }
  buildStaticUi();
  readHash();
  render();
  bindEvents();
}

function fetchJson(url) {
  return fetch(url, { cache: "no-cache" }).then((r) => {
    if (!r.ok) throw new Error(url + " → HTTP " + r.status);
    return r.json();
  });
}

function showLoadError(err) {
  $("#ops").innerHTML = '<div class="empty">数据加载失败：' + esc(err.message) +
    '<br/><br/>本地预览请用 <code>node scripts/serve.mjs</code> 或 <code>python -m http.server</code> 起一个静态服务器，' +
    '直接双击打开 HTML 会被浏览器的跨域策略拦住。</div>';
}

/* ---------------- 规则判定 ---------------- */

const bannable = () => COV.filter((c) => c.bannable !== false);
const coreCovs = () => bannable().filter((c) => c.type === "core");
const subCovs = () => bannable().filter((c) => c.type === "sub");

/* 干员可用性判定（分组判定）：
   · 带核心盟约的干员：只看核心——只要还有一个核心没被禁就在；全部核心被禁才不可用，与附加盟约无关。
   · 只有附加盟约的干员：看附加——全部附加盟约被禁才不可用。 */
function banReason(op) {
  const covs = op.covenants.map((id) => COV_BY_ID.get(id)).filter(Boolean);
  const cores = covs.filter((c) => c.type === "core").map((c) => c.id);
  const subs = covs.filter((c) => c.type === "sub").map((c) => c.id);
  if (cores.length) {
    return cores.every((id) => state.bans.has(id)) ? "核心盟约全禁" : null;
  }
  if (subs.length && subs.every((id) => state.bans.has(id))) return "附加盟约全禁";
  return null;
}

function isBanned(op) {
  return banReason(op) !== null;
}

function coreIds() {
  return COV.filter((c) => c.type === "core").map((c) => c.id);
}

/* ---------------- 渲染 ---------------- */

function buildStaticUi() {
  const tierBtns = ['<button type="button" data-tier="" class="on">全</button>']
    .concat(TIERS.map((t) => '<button type="button" data-tier="' + t + '">' + t + "</button>"));
  $("#tier-filter").innerHTML = tierBtns.join("");
}

function renderBans() {
  const chipHtml = (c) => {
    const count = c.operatorCount || 0;
    const on = state.bans.has(c.id);
    return '<button type="button" class="chip' + (on ? " is-banned" : "") + '" data-id="' + c.id + '" style="' + covStyle(c) + '" title="' + esc(covTip(c)) + '">' +
      (c.icon ? '<span class="ico-wrap"><img class="chip-ico" src="' + ASSET + c.icon + '" alt="" loading="lazy" /></span>' : "") +
      esc(c.name) + '<span class="num">' + count + "</span></button>";
  };
  $("#core-chips").innerHTML = coreCovs().map(chipHtml).join("");
  $("#sub-chips").innerHTML = subCovs().map(chipHtml).join("");

  const coreUsed = coreCovs().filter((c) => state.bans.has(c.id)).length;
  const subUsed = subCovs().filter((c) => state.bans.has(c.id)).length;
  $("#core-count").textContent = coreUsed + " / " + MAX_CORE;
  $("#sub-count").textContent = subUsed + " / " + MAX_SUB;
  const counter = $("#ban-counter");
  counter.textContent = (coreUsed + subUsed) + " / " + (MAX_CORE + MAX_SUB);
  counter.className = "counter" + (coreUsed + subUsed >= MAX_CORE + MAX_SUB ? " full" : "");
}


function filteredOps() {
  const q = state.query.trim().toLowerCase();
  return OPS.filter((op) => {
    if (state.tier && op.tier !== state.tier) return false;
    if (isBanned(op) && !state.showBanned) return false;
    if (!q) return true;
    if (op.name.toLowerCase().indexOf(q) >= 0) return true;
    return op.covenants.some((id) => {
      const c = COV_BY_ID.get(id);
      return c && c.name.toLowerCase().indexOf(q) >= 0;
    });
  });
}

/* 卡片：只显示除 excludeId 之外的盟约，被禁的排在后面 */
function opCardHtml(op, excludeId) {
  const reason = banReason(op);
  const banned = reason !== null;
  const tags = op.covenants
    .filter((id) => id !== excludeId)
    .map((id) => ({ id, cov: COV_BY_ID.get(id) }))
    .filter((x) => x.cov)
    .sort((a, b) => Number(state.bans.has(a.id)) - Number(state.bans.has(b.id)));
  const tagHtml = tags.length
    ? tags.map((t) => '<span class="cv-tag' + (state.bans.has(t.id) ? " is-off" : "") + '">' + esc(t.cov.name) + "</span>")
        .join('<span class="cv-dot">·</span>')
    : "";
  return '<button type="button" class="op-card mx-op' + (banned ? " banned" : "") + '" data-op="' + esc(op.name) + '" title="' + esc(op.name) + (banned ? "｜不可用：" + reason : "") + '">' +
    avaHtml(op, "ava ava-xs") +
    '<span class="col"><span class="nm"><span class="nm-text">' + esc(op.name) + "</span>" + traitTag(op.traitType) + "</span>" +
    '<span class="cv">' + tagHtml + "</span></span>" +
    "</button>";
}

function colHead(col) {
  const c = col.cov;
  const dead = state.bans.has(c.id);
  return '<div class="mx-head' + (dead ? " is-dead" : "") + '" style="--c:' + c.color + ";--c-line:" + c.color + '66">' +
    (c.icon ? '<img class="h-ico" src="' + ASSET + c.icon + '" alt="" loading="lazy" />' : "") +
    '<span class="h-name">' + esc(c.name) + "</span>" +
    (dead ? '<span class="h-off">已禁用</span>' : "") +
    '<span class="h-count">' + col.ops.length + "</span>" +
    "</div>";
}

/* 让 5 列正好铺满可视宽度，其余列靠横向滚动 */
function columnWidth(box, perView) {
  const width = box ? box.clientWidth : 0;
  if (!width) return 172;
  const gap = 8;
  const usable = width - gap * (perView - 1);
  return Math.max(120, Math.floor(usable / perView));
}

/* 行头（阶数）放在滚动容器外面，按矩阵每行实际高度对齐 */
function layoutLabels(id, rows) {
  const box = $("#" + id);
  const shell = box.closest(".mx-shell");
  const labels = shell ? shell.querySelector(".mx-labels") : null;
  if (!labels) return;
  if (!rows.length) {
    labels.innerHTML = "";
    labels.style.height = "0px";
    return;
  }
  const matrix = box.querySelector(".matrix");
  if (!matrix) return;
  const base = matrix.getBoundingClientRect().top;
  const raw = rows.map((t) => {
    const cell = box.querySelector('.mx-cell[data-tier="' + t + '"]');
    return cell ? cell.getBoundingClientRect().top - base : 0;
  });

  /* 页面整体有 zoom，style 的 px 与测量值之间差一个比例；
     先放两个探针量出这个比例，再换算成 style px，避免逐行累积偏移 */
  let scale = 1;
  if (rows.length > 1) {
    labels.innerHTML = rows.map((t, i) => '<span style="top:' + (i === 0 ? 0 : 100) + 'px">' + t + "</span>").join("");
    const a = labels.children[0].getBoundingClientRect().top;
    const b = labels.children[1].getBoundingClientRect().top;
    const measured = (b - a) / 100;
    if (measured > 0.01 && isFinite(measured)) scale = measured;
  }

  labels.innerHTML = rows.map((t, i) => '<span style="top:' + Math.round(raw[i] / scale) + 'px">' + t + "</span>").join("");
  labels.style.height = Math.round(matrix.getBoundingClientRect().height / scale) + "px";
}

/* 图片/字体加载完后高度可能变化，再对齐一次 */
function relayoutLabels() {
  ["ops", "ops-sub"].forEach((id) => {
    const box = $("#" + id);
    if (!box) return;
    const tiers = [];
    box.querySelectorAll(".mx-cell").forEach((c) => {
      if (c.dataset.tier && tiers.indexOf(c.dataset.tier) < 0) tiers.push(c.dataset.tier);
    });
    layoutLabels(id, tiers);
  });
}

function renderMatrix(id, cols, perView) {
  const box = $("#" + id);
  const rows = cols.length ? TIERS.filter((t) => cols.some((c) => c.ops.some((o) => o.tier === t))) : [];
  if (!cols.length) {
    box.innerHTML = '<div class="empty">没有符合条件的干员</div>';
    layoutLabels(id, []);
    return;
  }
  const w = columnWidth(box, perView || 5);
  const parts = ['<div class="matrix" style="grid-template-columns: repeat(' + cols.length + ", " + w + 'px)">'];
  parts.push(cols.map(colHead).join(""));
  rows.forEach((t, index) => {
    if (index > 0) parts.push('<div class="mx-sep"></div>');
    parts.push(cols.map((col) => {
      const cellOps = col.ops.filter((o) => o.tier === t).sort((a, b) => a.name.localeCompare(b.name, "zh"));
      return '<div class="mx-cell" data-tier="' + t + '">' + cellOps.map((o) => opCardHtml(o, col.id)).join("") + "</div>";
    }).join(""));
  });
  parts.push("</div>");
  box.innerHTML = parts.join("");
  layoutLabels(id, rows);
  requestAnimationFrame(relayoutLabels);
}

/* 可用干员：核心盟约一张表、附属盟约一张表，都是盟约分列 + 阶数分行 */
function renderOps() {
  const list = filteredOps();
  const cids = coreIds();
  const hasCore = (op) => op.covenants.some((id) => cids.indexOf(id) >= 0);

  /* 一、核心盟约 */
  const coreCols = COV.filter((c) => c.type === "core").map((c) => ({ cov: c, id: c.id, ops: [] }));
  const orphans = [];
  for (const op of list) {
    const hits = coreCols.filter((col) => op.covenants.indexOf(col.id) >= 0);
    if (hits.length) hits.forEach((col) => col.ops.push(op));
    else if (!hasCore(op)) orphans.push(op);
  }
  const liveCore = coreCols.filter((c) => !state.bans.has(c.id) && c.ops.length);
  const deadCore = coreCols.filter((c) => state.bans.has(c.id) && c.ops.length);
  const shownCore = liveCore.concat(deadCore);

  $("#ops-hint").textContent = "共 " + list.length + " 名" + (state.query || state.tier ? "（已筛选）" : "");
  $("#core-hint").textContent = shownCore.length ? liveCore.length + " 列可用" + (deadCore.length ? " · " + deadCore.length + " 列已禁用" : "") : "";
  renderMatrix("ops", shownCore, 5);

  /* 二、附属盟约（只放没有任何核心盟约的干员） */
  const subCols = COV.filter((c) => c.type === "sub" && c.operatorCount > 0).map((c) => ({ cov: c, id: c.id, ops: [] }));
  for (const op of orphans) {
    for (const id of op.covenants) {
      const col = subCols.find((c) => c.id === id);
      if (col) col.ops.push(op);
    }
  }
  const liveSub = subCols.filter((c) => !state.bans.has(c.id) && c.ops.length);
  const deadSub = subCols.filter((c) => state.bans.has(c.id) && c.ops.length);
  const shownSub = liveSub.concat(deadSub);

  $("#sub-hint").textContent = orphans.length
    ? orphans.length + " 名 · " + liveSub.length + " 列可用" + (deadSub.length ? " · " + deadSub.length + " 列已禁用" : "")
    : "";
  if (orphans.length) renderMatrix("ops-sub", shownSub, 7);
  else {
    $("#ops-sub").innerHTML = '<div class="empty">没有被筛选出来的无核心盟约干员</div>';
    layoutLabels("ops-sub", []);
  }
}

function render() {
  renderBans();
  renderOps();
}

/* ---------------- 交互 ---------------- */

function toggleBan(id) {
  const cov = COV_BY_ID.get(id);
  if (!cov) return;
  if (state.bans.has(id)) {
    state.bans.delete(id);
  } else {
    const max = cov.type === "core" ? MAX_CORE : MAX_SUB;
    const used = (cov.type === "core" ? coreCovs() : subCovs()).filter((c) => state.bans.has(c.id)).length;
    if (used >= max) {
      toast("最多禁用 " + max + " 个" + (cov.type === "core" ? "核心" : "附加") + "盟约");
      const el = document.querySelector('.chip[data-id="' + id + '"]');
      if (el) { el.classList.add("pulse"); setTimeout(() => el.classList.remove("pulse"), 320); }
      return;
    }
    state.bans.add(id);
  }
  syncHash();
  render();
}

function bindEvents() {
  document.querySelector(".banbar").addEventListener("click", (e) => {
    const chip = e.target.closest(".chip");
    if (chip) toggleBan(chip.dataset.id);
  });

  $("#btn-random").addEventListener("click", () => {
    /* 调和、协防、独行不参与随机 ban */
    const skip = ["harmony", "defense", "lone"];
    const pick = (arr, n) => {
      const a = arr.slice();
      for (let i = a.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        const t = a[i]; a[i] = a[j]; a[j] = t;
      }
      return a.slice(0, n);
    };
    const subPool = subCovs().filter((c) => skip.indexOf(c.id) < 0);
    state.bans = new Set(pick(coreCovs(), MAX_CORE).concat(pick(subPool, MAX_SUB)).map((c) => c.id));
    syncHash();
    render();
    toast("已随机禁用 5 个核心 + 5 个附加盟约");
  });

  $("#btn-clear").addEventListener("click", () => {
    state.bans.clear();
    syncHash();
    render();
  });

  $("#search").addEventListener("input", (e) => {
    state.query = e.target.value;
    syncSearchUi();
    renderOps();
  });

  $("#search-clear").addEventListener("click", () => {
    state.query = "";
    $("#search").value = "";
    syncSearchUi();
    $("#search").focus();
    renderOps();
  });

  $("#btn-reset").addEventListener("click", () => {
    state.query = "";
    state.tier = "";
    $("#search").value = "";
    syncSearchUi();
    document.querySelectorAll("#tier-filter button").forEach((b) => b.classList.toggle("on", b.dataset.tier === ""));
    renderOps();
  });

  let resizeTimer = null;
  window.addEventListener("resize", () => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(renderOps, 120);
  });
  window.addEventListener("load", () => setTimeout(relayoutLabels, 60));

  /* 左右滚动：按钮 + 鼠标拖拽 */
  document.querySelectorAll(".mx-nav").forEach((nav) => {
    nav.addEventListener("click", (e) => {
      const btn = e.target.closest("button[data-dir]");
      if (!btn) return;
      const box = $("#" + nav.dataset.target);
      if (!box) return;
      const delta = Number(btn.dataset.dir) * Math.max(240, box.clientWidth * 0.8);
      if (typeof box.scrollBy === "function") box.scrollBy({ left: delta, behavior: "smooth" });
      else box.scrollLeft += delta;
      setTimeout(() => updateNavState(nav.dataset.target), 320);
    });
  });

  ["ops", "ops-sub"].forEach((id) => {
    const box = $("#" + id);
    if (!box) return;
    box.addEventListener("scroll", () => updateNavState(id), { passive: true });
    enableDragScroll(box);
  });

  /* 拖拽后抑制一次误触点击 */
  document.addEventListener("click", (e) => {
    if (dragMoved) {
      dragMoved = false;
      e.preventDefault();
      e.stopPropagation();
    }
  }, true);

  setTimeout(() => { updateNavState("ops"); updateNavState("ops-sub"); }, 60);

  $("#tier-filter").addEventListener("click", (e) => {
    const btn = e.target.closest("button[data-tier]");
    if (!btn) return;
    state.tier = btn.dataset.tier;
    document.querySelectorAll("#tier-filter button").forEach((b) => b.classList.toggle("on", b === btn));
    renderOps();
  });

  $("#show-banned").addEventListener("change", (e) => {
    state.showBanned = e.target.checked;
    renderOps();
  });

  document.addEventListener("click", (e) => {
    const opEl = e.target.closest("[data-op]");
    if (opEl) { openOpModal(opEl.dataset.op); return; }
  });

  $("#modal-close").addEventListener("click", closeOpModal);
  $("#op-modal").addEventListener("click", (e) => {
    if (e.target.id === "op-modal") closeOpModal();
  });

  $("#show-banned").checked = state.showBanned;
  syncSearchUi();
}

let dragMoved = false;

function updateNavState(id) {
  const box = $("#" + id);
  const nav = document.querySelector('.mx-nav[data-target="' + id + '"]');
  if (!box || !nav) return;
  const max = box.scrollWidth - box.clientWidth;
  const overflow = max > 2;
  nav.style.display = overflow ? "" : "none";
  nav.querySelectorAll("button[data-dir]").forEach((btn) => {
    const dir = Number(btn.dataset.dir);
    btn.disabled = dir < 0 ? box.scrollLeft <= 1 : box.scrollLeft >= max - 1;
  });
}

/* 鼠标按住拖动横向滚动（触屏交给浏览器原生惯性） */
function enableDragScroll(box) {
  let down = false;
  let startX = 0;
  let startLeft = 0;
  let moved = false;

  box.addEventListener("pointerdown", (e) => {
    if (e.pointerType !== "mouse" || e.button !== 0) return;
    down = true;
    moved = false;
    dragMoved = false;
    startX = e.clientX;
    startLeft = box.scrollLeft;
  });

  box.addEventListener("pointermove", (e) => {
    if (!down) return;
    const dx = e.clientX - startX;
    if (!moved) {
      if (Math.abs(dx) < 5) return;
      moved = true;
      box.classList.add("dragging");
    }
    box.scrollLeft = startLeft - dx;
  });

  const stop = () => {
    if (!down) return;
    down = false;
    box.classList.remove("dragging");
    if (moved) dragMoved = true;
    moved = false;
  };
  box.addEventListener("pointerup", stop);
  box.addEventListener("pointerleave", stop);
  box.addEventListener("pointercancel", stop);
}

function syncSearchUi() {
  const wrap = $("#search-wrap");
  if (wrap) wrap.classList.toggle("has-value", state.query.length > 0);
}

/* ---------------- 干员详情 ---------------- */

function openOpModal(name) {
  const op = OPS.find((o) => o.name === name);
  if (!op) return;
  const reason = banReason(op);
  const banned = reason !== null;
  const covs = op.covenants.map((id) => COV_BY_ID.get(id)).filter(Boolean);
  const traitBlocks = op.trait.map((t, i) =>
    '<div class="om-trait-block"><span class="om-k">' + (i === 0 ? "基础" : "进阶") + "</span><p>" + esc(t) + "</p></div>").join("");
  const covEffects = covs.map((c) =>
    '<div class="om-eff"><span class="om-eff-name" style="color:' + c.color + '">' + esc(c.name) +
    "<em>需 " + c.need + " 人</em></span><p>" + esc(c.effect) + "</p></div>").join("");

  $("#modal-body").innerHTML =
    '<div class="om-head">' +
      (op.avatar
        ? '<img class="om-ava" src="' + ASSET + op.avatar + '" alt="" />'
        : '<span class="om-ava ava-fallback">' + esc(op.name.slice(0, 1)) + "</span>") +
      "<div>" +
        "<h3>" + esc(op.name) + '<span class="tier" style="' + tierStyle(op.tierColor) + '">' + esc(op.tier) + "</span></h3>" +
        '<div class="om-sub">' + (banned ? '<span class="om-state bad">不可用 · ' + reason + "</span>" : '<span class="om-state ok">可用</span>') +
        covs.map((c) => esc(c.name)).join(" · ") + "</div>" +
      "</div>" +
    "</div>" +
    '<div class="om-covs">' + covs.map(covBadge).join("") + "</div>" +
    (op.traitType ? '<div class="om-label">特质 · ' + esc(op.traitType) + "</div>" : "") +
    (traitBlocks || '<div class="om-trait-block"><p class="dim">暂无特质数据</p></div>') +
    '<details class="om-details"><summary>所属盟约效果</summary>' + covEffects + "</details>";

  const dlg = $("#op-modal");
  if (typeof dlg.showModal === "function") dlg.showModal();
  else dlg.setAttribute("open", "");
}

function closeOpModal() {
  const dlg = $("#op-modal");
  if (typeof dlg.close === "function") dlg.close();
  else dlg.removeAttribute("open");
}

/* ---------------- 杂项 ---------------- */

let toastTimer = null;
function toast(msg) {
  const el = $("#toast");
  el.textContent = msg;
  el.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove("show"), 2000);
}

function syncHash() {
  const parts = [];
  if (state.bans.size) parts.push("b=" + Array.from(state.bans).join(","));
  history.replaceState(null, "", parts.length ? "#" + parts.join("&") : location.pathname + location.search);
}

function readHash() {
  const hash = location.hash.replace(/^#/, "");
  if (!hash) return;
  const params = new URLSearchParams(hash);
  const b = params.get("b");
  if (!b) return;
  b.split(",").forEach((id) => {
    const cov = COV_BY_ID.get(id);
    if (!cov || cov.bannable === false) return;
    const max = cov.type === "core" ? MAX_CORE : MAX_SUB;
    const used = (cov.type === "core" ? coreCovs() : subCovs()).filter((c) => state.bans.has(c.id)).length;
    if (used < max) state.bans.add(id);
  });
}