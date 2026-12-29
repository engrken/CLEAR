import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = path => readFileSync(new URL("../../" + path, import.meta.url), "utf8");

test("CLEAR pins the Vercel Node runtime and keeps Next ESLint config aligned", () => {
  const pkg = JSON.parse(read("package.json"));
  assert.equal(pkg.engines?.node, "24.x");

  const nextVersion = String(pkg.dependencies?.next || "").replace(/^[^0-9]*/, "");
  const eslintVersion = String(pkg.devDependencies?.["eslint-config-next"] || "").replace(/^[^0-9]*/, "");
  assert.equal(nextVersion, eslintVersion, "eslint-config-next must match the installed Next.js version");

  const config = read("eslint.config.mjs");
  assert.match(config, /eslint-config-next\/core-web-vitals/);
  assert.match(config, /eslint-config-next\/typescript/);
  assert.match(config, /globalIgnores\(/);
  assert.match(config, /src\/generated\/\*\*/);
  assert.match(config, /coverage\/\*\*/);
});
