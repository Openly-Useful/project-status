import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { createServer, preview } from "vite";
import manifest from "../.project-status/manifest.json" with { type: "json" };
import { recordActivityEvent } from "../skill/runglance/scripts/runglance.mjs";

test("local preview reads only an explicitly selected session under the project", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "sg-selected-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const selected = structuredClone(manifest);
  selected.initiative.id = "selected-project";
  selected.initiative.name = "Selected project";
  await mkdir(join(root, ".project-status"));
  await writeFile(join(root, ".project-status", "manifest.json"), JSON.stringify(selected));

  const runtimeDirectory = join(root, ".runglance", "runtime");
  for (const sessionId of ["chosen", "unrelated"]) {
    recordActivityEvent({
      type: "entity.started", source: "fixture", entity: { kind: "workflow", id: "checks", name: sessionId + " job" },
      state: "running",
    }, { sessionId, runtimeDirectory });
  }
  // The global latest file now points at the wrong session.
  process.env.STATUSGLANCE_PROJECT_ROOT = root;
  process.env.STATUSGLANCE_SESSION_ID = "chosen";
  const server = await preview({ preview: { host: "127.0.0.1", port: 0 }, logLevel: "error" });
  t.after(() => server.close());
  const base = "http://127.0.0.1:" + server.httpServer.address().port;
  const headers = { "X-StatusGlance-Initiative": "selected-project" };
  const manifestResponse = await fetch(base + "/status/manifest");
  assert.match(manifestResponse.headers.get("content-type"), /application\/json/);
  assert.equal((await manifestResponse.json()).initiative.name, "Selected project");
  const read = () => fetch(base + "/api/activity", { headers });
  assert.equal((await fetch(base + "/api/activity")).status, 503);
  const result = await read();
  assert.equal(result.status, 200);
  const activity = await result.json();
  assert.equal(activity.activeWork[0].label, "chosen job");
  assert.doesNotMatch(JSON.stringify(activity), /unrelated|sessionId/);
  assert.equal((await fetch(base + "/api/activity", { headers: { ...headers, Origin: "https://elsewhere.invalid" } })).status, 403);
  const file = join(runtimeDirectory, "sessions/chosen.snapshot.json");
  await rm(file);
  assert.equal((await read()).status, 503);
  await symlink(join(runtimeDirectory, "sessions/unrelated.snapshot.json"), file);
  assert.equal((await read()).status, 503);
  await rm(file);
  await writeFile(file, JSON.stringify({ ...activity, sessionId: "another" }));
  assert.equal((await read()).status, 503);
});

test("the Vite development server does not serve raw project and runtime files", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "sg-dev-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const files = [".project-status/manifest.json", ".runglance/runtime/sessions/chosen.snapshot.json"];
  for (const file of files) {
    await mkdir(join(root, file, ".."), { recursive: true });
    await writeFile(join(root, file), JSON.stringify({ name: "fixture-private" }));
  }
  const server = await createServer({
    configFile: fileURLToPath(new URL("../vite.config.mjs", import.meta.url)),
    root, logLevel: "silent", server: { host: "127.0.0.1", port: 0, hmr: false },
    optimizeDeps: { noDiscovery: true, include: [] },
  });
  t.after(() => server.close());
  await server.listen();
  for (const file of files) {
    const response = await fetch("http://127.0.0.1:" + server.httpServer.address().port + "/" + file);
    assert.equal(response.status, 403);
    assert.doesNotMatch(await response.text(), /fixture-private/);
  }
});
