import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "../..");

function read(relative) {
  return readFileSync(path.join(root, relative), "utf8");
}

test("Vercel Git deployments remain globally disabled", () => {
  const config = JSON.parse(read("vercel.json"));
  assert.equal(
    config.git?.deploymentEnabled,
    false,
    "Keep vercel.json git.deploymentEnabled=false so Git pushes and PR branches do not trigger automatic deployments."
  );
});

test("repository CI does not bypass the Vercel Git deployment block", () => {
  const workflowDirectory = path.join(root, ".github", "workflows");
  const workflowFiles = readdirSync(workflowDirectory, { withFileTypes: true })
    .filter(entry => entry.isFile() && /\.(?:yml|yaml)$/i.test(entry.name))
    .map(entry => readFileSync(path.join(workflowDirectory, entry.name), "utf8"));
  const circleCiPath = path.join(root, ".circleci", "config.yml");
  // .circleci/ is intentionally excluded from the Vercel deployment payload.
  const circleCi = existsSync(circleCiPath)
    ? readFileSync(circleCiPath, "utf8")
    : "";
  const automation = [...workflowFiles, circleCi].join("\n");

  assert.doesNotMatch(
    automation,
    /\bvercel\s+(?:deploy|promote)\b/i,
    "CI must not bypass the Git integration block with Vercel CLI deployment commands."
  );
  assert.doesNotMatch(
    automation,
    /\bcreate_deployment\b/i,
    "CI must not bypass the Git integration block with a direct Vercel deployment API action."
  );
});
