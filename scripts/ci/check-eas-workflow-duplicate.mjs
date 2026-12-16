#!/usr/bin/env node
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const PLAY_INTERNAL_WORKFLOW_FILE = 'clear-v16-play-internal-aab.yml';
const SHA_PATTERN = /^[0-9a-f]{40}$/i;

/**
 * Fail closed if a prior Play Internal workflow run cannot be inspected from
 * the EAS workflow:runs summary. The summary already contains gitCommitHash,
 * so a separate workflow:view GraphQL lookup is unnecessary.
 *
 * @param {unknown} payload Parsed EAS workflow:runs --json response.
 * @param {string} expectedGitSha Full SHA of the exact release tag commit.
 * @returns {number} Number of prior Play Internal workflow runs inspected.
 */
export function assertNoDuplicatePlayInternalWorkflowRun(payload, expectedGitSha) {
  if (typeof expectedGitSha !== 'string' || !SHA_PATTERN.test(expectedGitSha)) {
    throw new Error('Expected release source SHA must be a full 40-character Git commit hash.');
  }

  let runs;
  if (Array.isArray(payload)) {
    runs = payload;
  } else if (Array.isArray(payload?.data?.runs)) {
    runs = payload.data.runs;
  } else if (Array.isArray(payload?.runs)) {
    runs = payload.runs;
  } else if (Array.isArray(payload?.data)) {
    runs = payload.data;
  } else {
    throw new Error('EAS workflow:runs response shape was unexpected; refusing release.');
  }

  for (const run of runs) {
    if (!run || typeof run !== 'object' || typeof run.workflowFileName !== 'string') {
      throw new Error('An EAS workflow run record is missing workflowFileName; refusing release.');
    }
  }

  const matching = runs.filter(
    run => run.workflowFileName === PLAY_INTERNAL_WORKFLOW_FILE
  );

  for (const run of matching) {
    const sourceSha = run.gitCommitHash ?? run.git_commit_hash;
    if (typeof sourceSha !== 'string' || !SHA_PATTERN.test(sourceSha)) {
      throw new Error(
        `Matching Play Internal workflow run ${String(run.id ?? '(unknown ID)')} has no readable full source SHA; refusing release.`
      );
    }

    if (sourceSha.toLowerCase() === expectedGitSha.toLowerCase()) {
      throw new Error(
        `EAS workflow run ${String(run.id ?? '(unknown ID)')} already exists for this release commit. Refusing to dispatch a duplicate build or submission.`
      );
    }
  }

  return matching.length;
}

function main() {
  const [jsonPath, expectedGitSha] = process.argv.slice(2);
  if (!jsonPath || !expectedGitSha) {
    throw new Error(
      'Usage: node scripts/ci/check-eas-workflow-duplicate.mjs <workflow-runs.json> <expected-git-sha>'
    );
  }

  const payload = JSON.parse(readFileSync(jsonPath, 'utf8'));
  const count = assertNoDuplicatePlayInternalWorkflowRun(payload, expectedGitSha);
  console.log(`Matching Play Internal workflow runs inspected: ${count}`);
  console.log('No existing Play Internal EAS workflow run references this release commit.');
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    main();
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  }
}
