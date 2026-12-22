// The entry point. GitHub runs this file twice: once as the main step and
// once as the post step at the end of the job.

import * as core from "@actions/core";
import { setup } from "./setup";
import { save } from "./save";

const isPost = core.getState("isPost") === "true";

if (isPost) {
  // A failed save must not fail a job that passed.
  save().catch((err: unknown) => core.warning(`setup-zan did not save the cache: ${message(err)}`));
} else {
  core.saveState("isPost", "true");
  setup().catch((err: unknown) => core.setFailed(message(err)));
}

function message(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}
