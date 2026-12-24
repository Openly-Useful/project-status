import { constants } from "node:fs";
import { open, realpath } from "node:fs/promises";
import { join } from "node:path";
import { createPublicProjection } from "../packages/core/index.mjs";
import { handleStatusRequest } from "../worker/status-api.js";

// Only the two fixed paths below are eligible. Never resolve a runtime from
// the user's home, the active-session alias, or a path supplied by the browser.
async function readProjectFile(path) {
  if (await realpath(path) !== path) throw new Error("Project files must not be symbolic links");
  const file = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const stat = await file.stat();
    if (!stat.isFile() || stat.size > 8 * 1024 * 1024) throw new Error("Invalid project file");
    return JSON.parse(await file.readFile("utf8"));
  } finally {
    await file.close();
  }
}

export function localProjectView(projectRoot, sessionId) {
  return {
    name: "statusglance-local-project",
    async configurePreviewServer(server) {
      if (!projectRoot && !sessionId) return;
      if (!projectRoot || server.config.preview.host !== "127.0.0.1") {
        throw new Error("A project preview requires STATUSGLANCE_PROJECT_ROOT and the loopback host.");
      }
      if (sessionId && !/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,159}$/.test(sessionId)) {
        throw new Error("Invalid STATUSGLANCE_SESSION_ID");
      }
      const root = await realpath(projectRoot);
      const manifest = await readProjectFile(join(root, ".project-status", "manifest.json"));
      createPublicProjection(manifest); // Fail at startup instead of silently showing the bundled demo.

      async function readLatestActivityState() {
        if (!sessionId) return null;
        const record = await readProjectFile(join(root, ".runglance", "runtime", "sessions", sessionId + ".snapshot.json"));
        if (record.sessionId !== sessionId) return null;
        const initiativeId = manifest.initiative.id;
        if (record.initiativeId !== undefined && record.initiativeId !== initiativeId) return null;
        return { ...record, initiativeId };
      }

      server.middlewares.use(async (req, res, next) => {
        if (!["/status/manifest", "/api/activity", "/api/status"].includes(req.url.split("?")[0])) return next();
        const host = "127.0.0.1:" + req.socket.localPort;
        const origin = "http://" + host;
        if (req.headers.host !== host || (req.headers.origin && req.headers.origin !== origin)
          || req.headers["sec-fetch-site"] === "cross-site") {
          res.writeHead(403, { "cache-control": "no-store" }).end();
          return;
        }
        try {
          const request = new Request(origin + req.url, { method: req.method, headers: req.headers });
          const response = await handleStatusRequest(request, { manifest, readLatestActivityState });
          // A different project could reuse this port on the next launch.
          res.writeHead(response.status, { ...Object.fromEntries(response.headers), "cache-control": "no-store" });
          res.end(await response.text());
        } catch {
          res.writeHead(503, { "cache-control": "no-store" }).end();
        }
      });
    },
  };
}
