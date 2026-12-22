// Unit tests for the settings that the action gives to zan.

import * as assert from "node:assert/strict";
import { test } from "node:test";
import { noSync } from "../../src/setup";

test("ZAN_NO_SYNC is set only on a GitHub-hosted runner", () => {
  assert.ok(noSync({ RUNNER_ENVIRONMENT: "github-hosted" }));
  assert.ok(!noSync({ RUNNER_ENVIRONMENT: "self-hosted" }));
  assert.ok(!noSync({}));
});

test("a ZAN_NO_SYNC of the user stays", () => {
  assert.ok(!noSync({ RUNNER_ENVIRONMENT: "github-hosted", ZAN_NO_SYNC: "" }));
  assert.ok(!noSync({ RUNNER_ENVIRONMENT: "github-hosted", ZAN_NO_SYNC: "1" }));
});
