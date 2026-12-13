// Dependency-free, loopback-only static server. Run with node serve.mjs [port].
import http from "node:http";
import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("./dist/", import.meta.url));
const port = Number(process.argv[2] || process.env.PORT || 4173);
if (!Number.isInteger(port) || port < 1 || port > 65535)
  throw new Error("Choose a port between 1 and 65535.");
const types = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".json": "application/json",
  ".woff2": "font/woff2",
  ".wasm": "application/wasm",
  ".onnx": "application/octet-stream",
  ".bin": "application/octet-stream",
  ".webp": "image/webp",
  ".txt": "text/plain; charset=utf-8",
};
const server = http.createServer(async (req, res) => {
  const fail = (status, label) => {
    res.writeHead(status, { "content-type": "text/plain; charset=utf-8" });
    res.end(label);
  };
  if (req.method !== "GET" && req.method !== "HEAD")
    return fail(405, "Method not allowed");
  let pathname;
  try {
    pathname = decodeURIComponent(
      new URL(req.url, "http://localhost").pathname,
    );
  } catch {
    return fail(400, "Invalid path");
  }
  const local = path.resolve(
    root,
    "." + (pathname === "/" ? "/index.html" : pathname),
  );
  if (!local.startsWith(root) || pathname.includes("\0"))
    return fail(404, "File not found");
  try {
    const info = await stat(local);
    if (!info.isFile()) return fail(404, "File not found");
    res.writeHead(200, {
      "content-type":
        types[path.extname(local).toLowerCase()] || "application/octet-stream",
      "content-length": info.size,
      "cache-control": "no-cache",
      "x-content-type-options": "nosniff",
    });
    if (req.method === "HEAD") return res.end();
    createReadStream(local)
      .on("error", () => res.destroy())
      .pipe(res);
  } catch {
    return fail(404, "File not found");
  }
});
server.on("error", (e) => {
  console.error(
    e.code === "EADDRINUSE"
      ? "This port is busy. Run node serve.mjs with another port."
      : e.message,
  );
  process.exitCode = 1;
});
server.listen(port, "127.0.0.1", () =>
  console.log("Sprite Foundry is ready at http://127.0.0.1:" + port),
);
