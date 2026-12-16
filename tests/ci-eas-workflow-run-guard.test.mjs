import test from 'node:test';
import assert from 'node:assert/strict';
import { assertNoDuplicateEasWorkflowRun } from '../scripts/ci/eas-workflow-run-guard.mjs';

const workflowFileName = 'clear-v16-play-internal-aab.yml';
const expectedGitSha = 'a'.repeat(40);
const priorGitSha = 'b'.repeat(40);

test('allows release when no previous Play Internal workflow runs exist', () => {
  assert.deepEqual(
    assertNoDuplicateEasWorkflowRun([], { workflowFileName, expectedGitSha }),
    { matchingRunCount: 0 }
  );
});

test('allows unrelated workflow runs, even when their commit differs', () => {
  const result = assertNoDuplicateEasWorkflowRun([
    { id: 'run-1', workflowFileName: 'nightly.yml', gitCommitHash: expectedGitSha },
    { id: 'run-2', workflowFileName, gitCommitHash: priorGitSha },
  ], { workflowFileName, expectedGitSha });
  assert.equal(result.matchingRunCount, 1);
});

test('accepts the CLI run-list JSON shape and reads gitCommitHash directly', () => {
  const result = assertNoDuplicateEasWorkflowRun({
    data: [
      { id: 'prior-run', workflowFileName, gitCommitHash: priorGitSha },
    ],
  }, { workflowFileName, expectedGitSha });
  assert.equal(result.matchingRunCount, 1);
});

test('blocks a second build when the same workflow and commit already exist', () => {
  assert.throws(() => assertNoDuplicateEasWorkflowRun([
    { id: 'duplicate-run', workflowFileName, gitCommitHash: expectedGitSha },
  ], { workflowFileName, expectedGitSha }), /already exists for this exact release commit/);
});

test('fails closed when a matching prior run has no readable commit SHA', () => {
  assert.throws(() => assertNoDuplicateEasWorkflowRun([
    { id: 'unverifiable-run', workflowFileName, status: 'FAILURE' },
  ], { workflowFileName, expectedGitSha }), /Cannot verify source SHA/);
});

test('fails closed when a matching prior run has a malformed commit SHA', () => {
  assert.throws(() => assertNoDuplicateEasWorkflowRun([
    { id: 'malformed-run', workflowFileName, gitCommitHash: 'not-a-sha' },
  ], { workflowFileName, expectedGitSha }), /Cannot verify source SHA/);
});

test('rejects malformed release SHA and unexpected EAS response shapes', () => {
  assert.throws(() => assertNoDuplicateEasWorkflowRun([], {
    workflowFileName,
    expectedGitSha: 'not-a-sha',
  }), /Expected release Git SHA is invalid/);
  assert.throws(() => assertNoDuplicateEasWorkflowRun({ unexpected: true }, {
    workflowFileName,
    expectedGitSha,
  }), /response shape was unexpected/);
});
