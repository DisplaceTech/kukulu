// The container's entrypoint (SPEC C-03): bridge 127.0.0.1:3128 to the egress
// proxy's Unix socket, then start the harness. It runs inside the boundary and
// imports node: modules only. It never reads a key or writes .kukulu/.

import fs from "node:fs";
import net from "node:net";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";

// How long the entry script waits for the launcher's `ready` file before it gives up (SPEC 5.6).
// ⚠️ ASSUMPTION: one minute covers the launcher's genesis step with headroom.
export const GENESIS_WAIT_MS = 60000;
// How often it looks; fixed, not a tunable. A file watcher is no use on a read-only bind mount.
const READY_POLL_MS = 100;
const READY_PATH = "/run/kukulu/ready";
const PROXY_PORT = 3128;
const PROXY_SOCKET = "/run/kukulu/proxy.sock";
const PLUGIN_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

/** Forward connections on 127.0.0.1:<port> to the Unix socket, both ways. */
export function startBridge({ port = PROXY_PORT, socketPath = PROXY_SOCKET } = {}) {
  const server = net.createServer((conn) => {
    const upstream = net.connect(socketPath);
    conn.on("error", () => upstream.destroy());
    upstream.on("error", () => conn.destroy());
    conn.pipe(upstream);
    upstream.pipe(conn);
  });
  server.listen(port, "127.0.0.1");
  return {
    listening: new Promise((resolve, reject) => {
      server.once("listening", resolve);
      server.once("error", reject);
    }),
    port: () => server.address()?.port,
    close: () => new Promise((resolve) => server.close(() => resolve())),
  };
}

/** Resolve true once `readyPath` exists, or false when `waitMs` passes first. */
export async function waitForReady({ readyPath = READY_PATH, waitMs = GENESIS_WAIT_MS, pollMs = READY_POLL_MS } = {}) {
  const until = Date.now() + waitMs;
  for (;;) {
    if (fs.existsSync(readyPath)) return true;
    if (Date.now() >= until) return false;
    await new Promise((resolve) => setTimeout(resolve, pollMs));
  }
}

export async function main(argv, { readyPath = READY_PATH, waitMs = GENESIS_WAIT_MS, pollMs = READY_POLL_MS, bridgePort = PROXY_PORT } = {}) {
  const bridge = startBridge({ port: bridgePort });
  await bridge.listening;
  // The launcher writes `ready` once the flight's genesis exists; nothing may start before it (SPEC S-01).
  if (!(await waitForReady({ readyPath, waitMs, pollMs }))) {
    process.stderr.write(`sandbox: the launcher did not report a genesis within ${waitMs / 1000} s; nothing was started\n`);
    await bridge.close();
    process.exit(1);
  }
  const [command, args] = argv[0] === "--exec" ? [argv[1], argv.slice(2)] : ["claude", ["--plugin-dir", PLUGIN_ROOT, ...argv]];
  const child = spawn(command, args, { stdio: "inherit" });
  child.on("exit", (code, signal) => {
    bridge.close();
    process.exit(code ?? (signal ? 1 : 0));
  });
  child.on("error", (e) => {
    process.stderr.write(`sandbox-entry: cannot start ${command}: ${e.message}\n`);
    process.exit(127);
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main(process.argv.slice(2));
