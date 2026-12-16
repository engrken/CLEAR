import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

function normalizeRuns(raw) {
  if (Array.isArray(raw)) return raw;
  if (Array.isArray(raw?.runs)) return raw.runs;
  if (Array.isArray(raw?.data?.runs)) return raw.data.runs;
  if (Array.isArray(raw?.data)) return raw.data;
  throw new Error('EAS workflow:runs response shape was unexpected; refusing release.');
}

/**
 * Fail closed if a prior run for this exact workflow cannot be tied to a commit.
 * EAS CLI workflow:runs already returns gitCommitHash; do not make a second
 * workflow:view lookup using run IDs, which can be rejected by the workflowRunId
 * UUID resolver even though the run list itself was valid.
 */
export function assertNoDuplicateEasWorkflowRun(rawRuns, {
  workflowFileName,
  expectedGitSha,
}) {
  if (typeof workflowFileName !== 'string' || workflowFileName.trim() === '') {
    throw new Error('A workflow file name is required for duplicate-run verification.');
  }
  if (typeof expectedGitSha !== 'string' || !/^[0-9a-f]{40}$/i.test(expectedGitSha)) {
    throw new Error('Expected release Git SHA is invalid; refusing to inspect EAS runs.');
  }

  const runs = normalizeRuns(rawRuns);
  const matching = runs.filter(run => run && run.workflowFileName === workflowFileName);

  for (const run of matching) {
    const runSha = run.gitCommitHash ?? run.git_commit_hash;
    if (typeof runSha !== 'string' || !/^[0-9a-f]{40}$/i.test(runSha)) {
      const runLabel = typeof run.id === 'string' && run.id ? run.id : '(ID unavailable)';
      throw new Error(
        `Cannot verify source SHA for prior EAS workflow run ${runLabel}; refusing to risk a duplicate release.`
      );
    }
    if (runSha.toLowerCase() === expectedGitSha.toLowerCase()) {
      const runLabel = typeof run.id === 'string' && run.id ? run.id : '(ID unavailable)';
      throw new Error(
        `EAS workflow run ${runLabel} already exists for this exact release commit. Refusing to create a duplicate AAB or submission.`
      );
    }
  }

  return { matchingRunCount: matching.length };
}

function readFlag(name) {
  const index = process.argv.indexOf(name);
  if (index < 0 || !process.argv[index + 1]) {
    throw new Error(`Missing required argument: ${name}`);
  }
  return process.argv[index + 1];
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  try {
    const workflowFileName = readFlag('--workflow');
    const expectedGitSha = readFlag('--commit');
    const inputPath = readFlag('--file');
    const rawRuns = JSON.parse(readFileSync(inputPath, 'utf8'));
    const { matchingRunCount } = assertNoDuplicateEasWorkflowRun(rawRuns, {
      workflowFileName,
      expectedGitSha,
    });
    console.log(`Reviewed ${matchingRunCount} prior run(s) for ${workflowFileName}; no same-commit workflow run exists.`);
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  }
}
