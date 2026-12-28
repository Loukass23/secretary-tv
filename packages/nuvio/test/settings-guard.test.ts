import { test } from "node:test";
import assert from "node:assert/strict";
import { type NuvioClient, NuvioError, pushSettingsGuarded } from "../src/index.ts";

const client = (guarded: () => void) => {
  const calls: [string, unknown][] = [];
  const rpc = async (name: string, body: Record<string, unknown>) => {
    calls.push([name, body.p_expected_updated_at]);
    if (name.endsWith("_guarded")) guarded();
  };
  return { calls, c: { rpc } as unknown as NuvioClient };
};

test("an entry somebody wrote meanwhile is not written over", async () => {
  const ok = client(() => {});
  assert.equal(await pushSettingsGuarded(ok.c, 1, "x", { a: 1 }, "t1"), true);
  assert.deepEqual(ok.calls, [["sync_push_profile_settings_blob_guarded", "t1"]]);
  const late = client(() => {
    throw new NuvioError(409, "changed on another device", "PT409");
  });
  assert.equal(await pushSettingsGuarded(late.c, 1, "x", { a: 1 }, "t1"), false);
  assert.equal(late.calls.length, 1);
});

test("a server without that call gets the plain one; any other refusal is told", async () => {
  const old = client(() => {
    throw new NuvioError(404, "no such function", "PGRST202");
  });
  assert.equal(await pushSettingsGuarded(old.c, 1, "x", null, null), true);
  assert.deepEqual(old.calls.map((c) => c[0]), ["sync_push_profile_settings_blob_guarded", "sync_push_profile_settings_blob"]);
  const down = client(() => {
    throw new NuvioError(500, "down");
  });
  await assert.rejects(pushSettingsGuarded(down.c, 1, "x", {}, null));
});
