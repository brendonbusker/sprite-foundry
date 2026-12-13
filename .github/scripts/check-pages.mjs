import { createHash } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";

const digest = (bytes) => createHash("sha256").update(bytes).digest("hex");

function manifest(root) {
  const hashes = new Map();
  const versioned = new Map();
  for (const file of readdirSync(root, { recursive: true })) {
    if (!/\.(html|css|m?js|woff2|svg|png|wasm|onnx)$/.test(file)) continue;
    const bytes = readFileSync(path.join(root, file));
    if (!bytes.length) throw new Error(`Empty build asset: ${file}`);
    hashes.set(file, digest(bytes));

    // Read cache-busted URLs after stamping, resolving imports from their module.
    if (!/\.(html|js)$/.test(file) || file.includes("vendor/")) continue;
    for (const match of bytes.toString().matchAll(/["'](\.\.?\/[^"'\s?]+\.(?:js|css))(\?[^"'\s]+)["']/g)) {
      const name = path.posix.join(path.posix.dirname(file), match[1]);
      versioned.set(name + match[2], name);
    }
  }
  const urls = new Map(hashes);
  for (const [url, file] of versioned) {
    if (!hashes.has(file)) throw new Error(`Missing build asset: ${url}`);
    urls.delete(file);
    urls.set(url, hashes.get(file));
  }
  if (!hashes.has("index.html")) throw new Error("Missing index.html in the build.");
  urls.set("./", hashes.get("index.html"));
  return Object.fromEntries(urls);
}

async function verify(base, pending) {
  // Allow a complete 600-second Pages cache lifetime before failing a release.
  const retrySeconds = [0, 10, 20, 40, ...Array(10).fill(60)];
  for (const seconds of retrySeconds) {
    if (seconds) await delay(seconds * 1000);
    const failures = [];
    for (let start = 0; start < pending.length; start += 6) {
      await Promise.all(pending.slice(start, start + 6).map(async ([name, hash]) => {
        try {
          const response = await fetch(new URL(name, base), {
            signal: AbortSignal.timeout(20000),
            headers: { "Accept-Encoding": "gzip, deflate, br" },
          });
          if (!response.ok) throw new Error(`HTTP ${response.status}`);
          const bytes = Buffer.from(await response.arrayBuffer());
          if (digest(bytes) !== hash) throw new Error(`different content (${bytes.length} bytes)`);
        } catch (error) {
          console.error(`${name}: ${error.message}`);
          failures.push([name, hash]);
        }
      }));
    }
    if (failures.length === 0) return;
    pending = failures;
  }
  throw new Error(`${pending.length} published URLs still differ from the uploaded build.`);
}

if (process.argv[2] === "manifest") {
  console.log(JSON.stringify(manifest(process.argv[3])));
} else {
  const base = new URL(process.argv[2]);
  if (!base.pathname.endsWith("/")) base.pathname += "/";
  const { "./": homepage, ...assets } = JSON.parse(process.env.PAGES_HASHES);
  await verify(base, [["./", homepage]]);
  await verify(base, Object.entries(assets));
  console.log(`Verified the published contents of ${Object.keys(assets).length + 1} studio URLs.`);
}
