import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { createPublicProjection } from "../packages/core/index.mjs";
import { createActivitySnapshot, reduceActivityEvents } from "../skill/runglance/scripts/runglance-core.mjs";
import { mergeStatus } from "../src/status-adapter.js";
import { handleStatusRequest } from "../worker/status-api.js";

const manifest = JSON.parse(readFileSync(new URL("../.project-status/manifest.json", import.meta.url), "utf8"));
const project = createPublicProjection(manifest, { now: manifest.audit.evidenceAsOf });
const now = "2026-09-25T12:00:01.000Z";
const snapshot = createActivitySnapshot(reduceActivityEvents([{
  schemaVersion: 1, eventId: "ev-1", sequence: 1, sessionId: "private-session",
  observedAt: "2026-09-25T12:00:00.000Z", source: "test", type: "entity.started",
  entity: { kind: "workflow", id: "qa", name: "Check package" }, state: "running",
  progress: { completed: 1, total: 2 },
}]), { clock: () => new Date(now) });

function getActivity(initiativeId, record, requested = manifest.initiative.id) {
  const headers = { "X-StatusGlance-Initiative": requested };
  return handleStatusRequest(new Request("https://example.test/api/activity", { headers }), {
    manifest, latestActivityState: { ...record, initiativeId }, now,
  });
}

test("a real RunGlance snapshot reaches its own project without earning readiness credit", async () => {
  const response = await getActivity("project-status", snapshot);
  assert.equal(response.status, 200);
  const projection = await response.json();
  assert.equal(projection.initiativeId, "project-status");
  assert.doesNotMatch(JSON.stringify(projection), /private-session/);
  const view = mergeStatus(project, null, undefined, projection, Date.parse(now));
  assert.equal(view.liveActivity.activeWork[0].name, "Check package");
  assert.equal(view.liveActivity.thread.state, "running");
  assert.equal(view.liveActivity.progress.percent, 50);
  assert.equal(view.score.earnedWeight, 61);
  assert.deepEqual(view.audit, mergeStatus(project, null).audit);
});

test("a scoped dashboard request fails closed before exposing anonymous or other-project work", async () => {
  for (const id of [undefined, "another-project", "", null]) {
    const response = await getActivity(id, snapshot);
    assert.equal(response.status, 503, String(id));
    assert.equal(response.headers.get("cache-control"), "no-store");
    assert.doesNotMatch(await response.text(), /Check package|private-session/);
  }
  assert.equal((await getActivity("project-status", snapshot, "other")).status, 503);
});

test("the UI cannot fall back to an unscoped session, previously cached project or monitor activity", () => {
  for (const raw of [null, snapshot, { ...snapshot, initiativeId: "other" }]) {
    const view = mergeStatus(project, { liveActivity: snapshot }, undefined, raw);
    assert.equal(view.liveActivity.available, false);
    assert.equal(view.liveActivity.counts.agents, null);
    assert.deepEqual(view.liveActivity.activeWork, []);
    assert.equal(view.score.displayPercent, 61);
  }
});

test("a frozen heartbeat becomes stale without implying a lock or erasing finished work", async () => {
  const projection = await (await getActivity("project-status", snapshot)).json();
  projection.finishedWork = [{ name: "Finished", state: "completed" }];
  const view = mergeStatus(project, null, undefined, projection, Date.parse(now) + 12000);
  assert.equal(view.liveActivity.thread.state, "stale");
  assert.equal(view.liveActivity.freshness.ageSeconds, 13);
  assert.equal(view.liveActivity.lock.state, "unknown");
  assert.equal(view.liveActivity.finishedWork[0].name, "Finished");
  assert.equal(view.score.earnedWeight, 61);
});

test("an unscoped request cannot read a project-bound or raw session from the hosted dashboard", async () => {
  for (const latestActivityState of [snapshot, { ...snapshot, initiativeId: manifest.initiative.id }]) {
    const response = await handleStatusRequest(new Request("https://example.test/api/activity"), {
      manifest, latestActivityState, now,
    });
    assert.equal(response.status, 503);
    assert.doesNotMatch(await response.text(), /Check package|private-session/);
  }
});
