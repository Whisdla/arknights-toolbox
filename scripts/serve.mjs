#!/usr/bin/env node
/**
 * 极简静态服务器：node scripts/serve.mjs [port]
 * 默认监听 0.0.0.0，同局域网的手机可以直接访问（会打印可用的局域网地址）。
 */
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { networkInterfaces } from "node:os";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const PORT = Number(process.argv[2]) || 8123;
const HOST = process.env.HOST || "0.0.0.0";
const TYPES = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
};

function lanAddresses() {
  const out = [];
  for (const [name, nets] of Object.entries(networkInterfaces())) {
    for (const net of nets || []) {
      if (net.family === "IPv4" && !net.internal) out.push({ name, address: net.address });
    }
  }
  return out;
}

createServer(async (req, res) => {
  try {
    const url = decodeURIComponent((req.url || "/").split("?")[0]);
    let filePath = normalize(join(ROOT, url));
    if (!filePath.startsWith(ROOT)) { res.writeHead(403).end("forbidden"); return; }
    if (url.endsWith("/")) filePath = join(filePath, "index.html");
    const data = await readFile(filePath);
    res.writeHead(200, { "Content-Type": TYPES[extname(filePath)] || "application/octet-stream", "Cache-Control": "no-store" });
    res.end(data);
  } catch {
    res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
    res.end("404 Not Found");
  }
}).listen(PORT, HOST, () => {
  console.log("本机访问:   http://127.0.0.1:" + PORT + "/");
  const lan = lanAddresses();
  if (lan.length) {
    for (const item of lan) console.log("手机访问:   http://" + item.address + ":" + PORT + "/   [" + item.name + "]");
  } else {
    console.log("没有检测到局域网地址，请确认已连接 Wi-Fi 或有线网络");
  }
});
