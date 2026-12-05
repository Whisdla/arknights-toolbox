#!/usr/bin/env node
/**
 * 从 PRTS 百科抓取《卫戍协议·规程》的盟约与干员数据，生成 data/covenants.json 与 data/operators.json。
 *
 * 用法：node scripts/build-data.mjs
 * 需要 Node 18+（内置 fetch）。数据来源：https://prts.wiki/
 */
import { writeFile, mkdir, readdir, stat } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const DATA = join(ROOT, "data");
const IMG = join(ROOT, "assets", "img");
const API = "https://prts.wiki/api.php";
const SEASON = "规程";
const PAGE_COVENANT = "卫戍协议·" + SEASON + "/PRTS盟约记录/盟约报告";
const PAGE_OPERATOR = "卫戍协议·" + SEASON + "/PRTS盟约记录/干员数据库";

/** 盟约元数据：id、颜色、是否可被禁用 */
const COVENANT_META = [
  { name: "炎", id: "yan", type: "core", color: "#e2603f" },
  { name: "萨尔贡", id: "sargon", type: "core", color: "#d9a441" },
  { name: "维多利亚", id: "victoria", type: "core", color: "#c05a8e" },
  { name: "谢拉格", id: "kjerag", type: "core", color: "#6fb7e8" },
  { name: "阿戈尔", id: "aegir", type: "core", color: "#3fb6a8" },
  { name: "叙拉古", id: "siracusa", type: "core", color: "#b06be0" },
  { name: "卡西米尔", id: "kazimierz", type: "core", color: "#d7c26a" },
  { name: "乌萨斯", id: "ursus", type: "core", color: "#8fa3b8" },
  { name: "伊比利亚", id: "iberia", type: "core", color: "#59c2b5" },
  { name: "莱塔尼亚", id: "leithanien", type: "core", color: "#9b8cff" },
  { name: "精准", id: "precise", type: "sub", color: "#7fb2ff" },
  { name: "迅捷", id: "swift", type: "sub", color: "#5ad1c8" },
  { name: "灵巧", id: "dexter", type: "sub", color: "#ffd166" },
  { name: "坚守", id: "guard", type: "sub", color: "#a8b6c4" },
  { name: "助力", id: "boost", type: "sub", color: "#f0a35e" },
  { name: "远见", id: "foresight", type: "sub", color: "#c9a0ff" },
  { name: "奇迹", id: "miracle", type: "sub", color: "#ff8fb1" },
  { name: "投资人", id: "investor", type: "sub", color: "#ffcf5c" },
  { name: "突袭", id: "raid", type: "sub", color: "#ff6b6b" },
  { name: "不屈", id: "unyielding", type: "sub", color: "#d0d6dd" },
  { name: "绝技", id: "ace", type: "sub", color: "#ff9f1c" },
  { name: "聚合", id: "aggregate", type: "sub", color: "#8bd17c" },
  { name: "奥术", id: "arcane", type: "sub", color: "#b48cff" },
  { name: "调和", id: "harmony", type: "sub", color: "#8ee3a1" },
  { name: "协防干员", id: "defense", type: "sub", color: "#7ed0f0" },
  { name: "独行", id: "lone", type: "sub", color: "#b5b5b5" },
];

const TIER_COLORS = { "Ⅰ": "#c5c5c5", "Ⅱ": "#e8e8e8", "Ⅲ": "#17a589", "Ⅳ": "#00B0FF", "Ⅴ": "#ffbb00", "Ⅵ": "#ff7f00" };

async function fetchWikitext(page) {
  const url = API + "?action=parse&format=json&prop=wikitext&page=" + encodeURIComponent(page);
  const res = await fetch(url, { headers: { "User-Agent": "arknights-toolbox/1.0 (data builder)" } });
  if (!res.ok) throw new Error("PRTS 请求失败 " + res.status + ": " + page);
  const json = await res.json();
  const wt = json && json.parse && json.parse.wikitext && json.parse.wikitext["*"];
  if (!wt) throw new Error("页面解析失败: " + page);
  return wt;
}

/** 去掉 MediaWiki 模板 / 链接 / HTML，保留可读文本 */
function clean(s) {
  let t = (s || "").replace(/<!--[\s\S]*?-->/g, "");
  for (let i = 0; i < 8; i++) {
    const next = t.replace(/\{\{([^{}]*)\}\}/g, (_, inner) => {
      const seg = inner.split("|");
      return seg.length === 1 ? "" : seg[seg.length - 1];
    });
    if (next === t) break;
    t = next;
  }
  t = t
    .replace(/\[\[[^\]|]*\|([^\]]*)\]\]/g, "$1")
    .replace(/\[\[([^\]]*)\]\]/g, "$1")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<hr\s*\/?>/gi, "\n")
    .replace(/'''?/g, "")
    /* 只去掉真正的 HTML 标签，保留 <在场6名…> 这类触发条件标记 */
    .replace(/<\s*\/?\s*(br|hr|span|div|b|i|u|s|center|small|big|sup|sub|ruby|rt|rp|font|p|a|table|tr|td|th|ul|li|ol)(\s[^<>]*)?\/?>/gi, "")
    .replace(/[ \t]+/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  return t;
}

/** 按顶层 "|" 切分模板参数，嵌套模板不会切断参数 */
function splitTemplate(body) {
  const params = {};
  let depth = 0, cur = "", key = null;
  const commit = () => { if (key !== null) params[key] = cur; };
  for (let i = 0; i < body.length; i++) {
    const pair = body.slice(i, i + 2);
    if (pair === "{{") { depth++; cur += pair; i++; continue; }
    if (pair === "}}") { depth--; cur += pair; i++; continue; }
    const ch = body[i];
    if (ch === "|" && depth === 0) { commit(); key = null; cur = ""; continue; }
    if (ch === "=" && depth === 0 && key === null) { key = cur.trim(); cur = ""; continue; }
    cur += ch;
  }
  commit();
  return params;
}

const byName = new Map(COVENANT_META.map((c) => [c.name, c]));
const byIndex = new Map(COVENANT_META.map((c, i) => [c.id, i]));

function parseCovenants(wikitext) {
  const items = [];
  const halves = wikitext.split("=== 附加盟约 ===");
  const scan = (text) => {
    const starts = [...text.matchAll(/\{\{卫戍协议\/盟约/g)].map((m) => m.index);
    for (let i = 0; i < starts.length; i++) {
      const raw = text.slice(starts[i], starts[i + 1] || text.length);
      const cut = raw.indexOf("}}<!--");
      const body = raw.slice(0, cut >= 0 ? cut : raw.length).replace(/^\{\{卫戍协议\/盟约\s*\|?/, "");
      const p = splitTemplate(body);
      const name = (p["盟约"] || "").trim();
      if (!name) continue;
      const meta = byName.get(name);
      if (!meta) { console.warn("未知盟约（未收录）: " + name); continue; }
      items.push({
        id: meta.id,
        name: name,
        type: meta.type,
        color: meta.color,
        need: Number((p["人数"] || "").trim()) || null,
        bannable: meta.bannable !== false,
        effect: clean(p["效果"]),
        variant: clean(p["变体效果1"] || ""),
      });
    }
  };
  scan(halves[0]);
  if (halves[1]) scan(halves[1]);
  return items;
}

function parseOperators(wikitext) {
  const sections = [...wikitext.matchAll(/===(.)阶干员===/g)].map((m) => ({ roman: m[1], index: m.index }));
  const ops = [];
  for (let i = 0; i < sections.length; i++) {
    const chunk = wikitext.slice(sections[i].index, sections[i + 1] ? sections[i + 1].index : wikitext.length);
    const starts = [...chunk.matchAll(/\{\{卫戍协议\/参战干员\|/g)].map((m) => m.index);
    for (let j = 0; j < starts.length; j++) {
      const raw = chunk.slice(starts[j], starts[j + 1] ? starts[j + 1] : chunk.length);
      const headEnd = raw.indexOf("|特质1=");
      const head = (headEnd > 0 ? raw.slice(0, headEnd) : raw.split("|特质")[0]).replace(/^\{\{卫戍协议\/参战干员\|/, "");
      const p = splitTemplate(head);
      const name = (p["干员"] || "").trim();
      if (!name) continue;
      const covNames = ["盟约1", "盟约2", "盟约3"].map((k) => (p[k] || "").trim()).filter(Boolean);
      const covenants = [];
      for (const cn of covNames) {
        const meta = byName.get(cn);
        if (!meta) { console.warn("干员 " + name + " 的盟约未收录: " + cn); continue; }
        covenants.push(meta.id);
      }
      const m1 = /\|特质1=([\s\S]*?)(?=\|特质2=|$)/.exec(raw);
      const m2 = /\|特质2=([\s\S]*?)$/.exec(raw);
      const trimBraces = (s) => {
        let t = (s || "").trim();
        /* 切模板时可能多带出右括号，只在「右括号多于左括号」时修剪，避免误伤嵌套模板 */
        while (t.endsWith("}}")) {
          const opens = (t.match(/\{\{/g) || []).length;
          const closes = (t.match(/\}\}/g) || []).length;
          if (closes > opens) t = t.slice(0, -2).trim();
          else break;
        }
        return t;
      };
      ops.push({
        name: name,
        tier: sections[i].roman,
        tierColor: TIER_COLORS[sections[i].roman] || "#cccccc",
        covenants: covenants,
        traitType: (p["特质类型"] || "").trim(),
        trait: [clean(trimBraces(m1 ? m1[1] : "")), clean(trimBraces(m2 ? m2[1] : ""))].filter(Boolean),
        proto: (p["原型"] || "").trim() || null,
      });
    }
  }
  return ops;
}

/* ---------- 图片：头像与盟约图标 ---------- */

/** 批量向 MediaWiki 查询文件直链（每次最多 50 个标题） */
async function resolveImageUrls(titles) {
  const map = new Map();
  for (let i = 0; i < titles.length; i += 50) {
    const batch = titles.slice(i, i + 50);
    const query = batch.map((t) => "File:" + t).join("|");
    const url = API + "?action=query&format=json&prop=imageinfo&iiprop=url&titles=" + encodeURIComponent(query);
    const res = await fetch(url, { headers: { "User-Agent": "arknights-toolbox/1.0 (data builder)" } });
    const json = await res.json();
    const norm = (t) => String(t || "").replace(/^(?:File|文件):/, "").replace(/ /g, "_");
    /* MediaWiki 会把 File: 规范化成「文件:」、下划线换成空格，这里统一回来 */
    for (const page of Object.values(json.query.pages)) {
      const info = page.imageinfo && page.imageinfo[0];
      if (info && info.url) map.set(norm(page.title), info.url);
    }
  }
  return map;
}

/** 用 MediaWiki 的缩略图接口，按需尺寸取图，省掉本地缩放 */
function thumbUrl(original, width) {
  const idx = original.indexOf("media.prts.wiki/");
  if (idx < 0) return original;
  const head = original.slice(0, idx + "media.prts.wiki/".length);
  const rest = original.slice(idx + "media.prts.wiki/".length);
  const parts = rest.split("/");
  const file = parts.pop();
  return head + "thumb/" + parts.join("/") + "/" + file + "/" + width + "px-" + file;
}

async function downloadImage(url, dest, width) {
  const res = await fetch(thumbUrl(url, width), { headers: { "User-Agent": "arknights-toolbox/1.0 (data builder)" } });
  if (!res.ok) throw new Error("HTTP " + res.status);
  const buf = Buffer.from(await res.arrayBuffer());
  await writeFile(dest, buf);
  return buf.length;
}

/** 限制并发地跑任务 */
async function pool(items, limit, worker) {
  const results = [];
  let cursor = 0;
  const runners = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (cursor < items.length) {
      const index = cursor++;
      results[index] = await worker(items[index], index);
    }
  });
  await Promise.all(runners);
  return results;
}

async function main() {
  console.log("读取 PRTS 页面…");
  const pages = await Promise.all([fetchWikitext(PAGE_COVENANT), fetchWikitext(PAGE_OPERATOR)]);
  const covenants = parseCovenants(pages[0]);
  /* 页面顺序和展示顺序不同，按 COVENANT_META 的顺序重排（协防、调和放最后） */
  covenants.sort((a, b) => (byIndex.get(a.id) ?? 99) - (byIndex.get(b.id) ?? 99));
  const operators = parseOperators(pages[1]);

  const known = new Set(covenants.map((c) => c.id));
  const counts = {};
  for (const o of operators) {
    for (const id of o.covenants) {
      if (!known.has(id)) console.warn("未知盟约 id: " + id + " (" + o.name + ")");
      counts[id] = (counts[id] || 0) + 1;
    }
    if (!o.covenants.length) console.warn("干员无盟约: " + o.name);
  }
  for (const c of covenants) {
    if (!counts[c.id]) console.warn("盟约没有干员: " + c.name);
    c.operatorCount = counts[c.id] || 0;
    /* 没有直属干员的盟约（如绝技）不进 ban 位 */
    c.bannable = c.operatorCount > 0;
  }

  console.log("查询图片直链…");
  const covFiles = covenants.map((c) => "卫戍协议_盟约_" + c.name + ".png");
  const opFiles = operators.map((o) => "头像_" + o.name + ".png");
  const urls = await resolveImageUrls(covFiles.concat(opFiles));

  await mkdir(join(IMG, "cov"), { recursive: true });
  await mkdir(join(IMG, "op"), { recursive: true });

  let saved = 0;
  let missing = 0;
  await pool(covenants, 6, async (c) => {
    const src = urls.get("卫戍协议_盟约_" + c.name + ".png");
    if (!src) { c.icon = null; missing++; return; }
    const rel = "assets/img/cov/" + c.id + ".png";
    try {
      saved += await downloadImage(src, join(ROOT, rel), 96);
      c.icon = rel;
    } catch (e) {
      c.icon = null;
      missing++;
      console.warn("图标下载失败 " + c.name + ": " + e.message);
    }
  });

  await pool(operators, 6, async (o, i) => {
    const src = urls.get("头像_" + o.name + ".png");
    if (!src) { o.avatar = null; missing++; return; }
    const rel = "assets/img/op/" + String(i + 1).padStart(3, "0") + ".png";
    try {
      saved += await downloadImage(src, join(ROOT, rel), 96);
      o.avatar = rel;
    } catch (e) {
      o.avatar = null;
      missing++;
      console.warn("头像下载失败 " + o.name + ": " + e.message);
    }
  });
  let totalBytes = 0;
  for (const dir of ["cov", "op"]) {
    const files = await readdir(join(IMG, dir));
    for (const f of files) totalBytes += (await stat(join(IMG, dir, f))).size;
  }
  console.log("图片: " + (covFiles.length + opFiles.length - missing) + " 张，合计 " + Math.round(totalBytes / 1024) + " KB，缺失 " + missing);

  await mkdir(DATA, { recursive: true });
  const meta = {
    season: SEASON,
    game: "明日方舟",
    source: [PAGE_COVENANT, PAGE_OPERATOR],
    sourceUrl: [
      "https://prts.wiki/w/" + encodeURIComponent(PAGE_COVENANT),
      "https://prts.wiki/w/" + encodeURIComponent(PAGE_OPERATOR),
    ],
    fetchedAt: new Date().toISOString(),
    counts: { covenants: covenants.length, operators: operators.length },
  };
  await writeFile(join(DATA, "covenants.json"), JSON.stringify({ meta: meta, items: covenants }, null, 2) + "\n", "utf8");
  await writeFile(join(DATA, "operators.json"), JSON.stringify({ meta: meta, items: operators }, null, 2) + "\n", "utf8");
  console.log("完成: " + covenants.length + " 个盟约 / " + operators.length + " 名干员 -> data/*.json");
}

main().catch((e) => { console.error(e); process.exit(1); });