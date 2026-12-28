import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '../..');
const workflowDir = path.join(root, '.github/workflows');
const files = readdirSync(workflowDir).filter(name => /\\.ya?ml$/i.test(name));

function readWorkflow(name) {
  return readFileSync(path.join(workflowDir, name), 'utf8');
}

function onBlock(source) {
  const start = source.search(/^on:\\s*$/m);
  if (start < 0) return source.slice(0, 1500);
  const rest = source.slice(start);
  const end = rest.search(/^permissions:\\s*$/m);
  return end < 0 ? rest.slice(0, 1500) : rest.slice(0, end);
}

test('every CLEAR workflow declares explicit least-privilege top-level permissions', () => {
  assert.ok(files.length >= 20, 'Expected the current reviewed workflow inventory');
  for (const name of files) {
    const source = readWorkflow(name);
    assert.match(source, /^permissions:\\s*$/m, name + ' must declare token permissions');
    const permissions = source.match(/^permissions:\\s*\\n((?:^[ \\t]+[^\\n]*\\n?)+)/m)?.[1] ?? '';
    assert.ok(permissions.trim().length > 0, name + ' permissions must not be empty');
    assert.doesNotMatch(permissions, /^\\s*(?:write-all|contents:\\s*write)\\s*$/m,
      name + ' must not grant broad write permissions');
  }
});

test('all third-party workflow actions are pinned to immutable 40-character commit SHAs', () => {
  for (const name of files) {
    const source = readWorkflow(name);
    const actionRefs = [...source.matchAll(/^\\s*-\\s*uses:\\s*([^\\s#]+)/gm)].map(match => match[1]);
    for (const reference of actionRefs) {
      assert.match(reference, /@(?:[a-f0-9]{40})$/i,
        name + ' contains an action reference that is not pinned: ' + reference);
    }
  }
});

test('no workflow runs privileged pull_request_target events', () => {
  for (const name of files) {
    assert.doesNotMatch(readWorkflow(name), /^\\s*pull_request_target:\\s*$/m, name);
  }
});

test('contents:write is confined to the branch-scoped lockfile remediation workflow', () => {
  const writers = files.filter(name => /^\\s*contents:\\s*write\\s*$/m.test(readWorkflow(name)));
  assert.deepEqual(writers, ['security-remediation-validation.yml']);
  const source = readWorkflow('security-remediation-validation.yml');
  assert.match(source, /branches:\\s*\\n\\s*- security\\/dec-2026-hardening/);
  assert.match(source, /github\\.ref == 'refs\\/heads\\/security\\/dec-2026-hardening'/);
  assert.match(source, /git push origin HEAD:security\\/dec-2026-hardening/);
});

test('workflows that consume GitHub or Expo secrets are manually dispatched only', () => {
  for (const name of files) {
    const source = readWorkflow(name);
    const usesSecret = /\\$\\{\\{\\s*secrets\\./.test(source);
    const queuesEas = /\\beas\\s+build\\b/.test(source);
    if (!usesSecret && !queuesEas) continue;
    const events = onBlock(source);
    assert.match(events, /^\\s*workflow_dispatch:/m,
      name + ' must require manual workflow_dispatch');
    for (const event of ['push', 'pull_request', 'pull_request_target', 'schedule', 'workflow_run']) {
      assert.doesNotMatch(events, new RegExp('^\\\\s*' + event + ':', 'm'),
        name + ' must not expose secrets to automatic ' + event + ' runs');
    }
    if (queuesEas) {
      assert.match(events, /workflow_dispatch:[\\s\\S]*inputs:/,
        name + ' EAS build must require explicit dispatch inputs');
      assert.match(source, /inputs\\.[A-Za-z0-9_]*(?:confirmation|confirm)/i,
        name + ' EAS build must gate on an explicit confirmation input');
    }
  }
});
