# CLEAR Vercel Git deployment block

**Reviewed:** 2026-12-27  
**Repository:** `engrken/CLEAR`  
**Vercel project:** `clearsys`

## Required deployment posture

CLEAR currently keeps Vercel automatic Git deployments disabled in the committed `vercel.json`:

```json
{
  "git": {
    "deploymentEnabled": false
  }
}
```

Vercel documents `git.deploymentEnabled: false` as disabling automatic deployments for all branches. This is deliberately stricter than allowing `main` and `preview`: the project is not to generate routine preview or production deployments from Git pushes or pull requests.

Production changes remain an explicitly reviewed release operation. Do not add Vercel CLI deploy/promote commands, direct deployment API calls, or Vercel credentials to ordinary GitHub Actions or CircleCI jobs. A manual deployment or promotion is a separate release authorization and is not granted by this repository setting.

## Regression enforcement

`scripts/ci/vercel-git-deployment-block.test.mjs` is included in `npm run test:security`, which is run by the production build and release checks. It verifies:

- `vercel.json.git.deploymentEnabled` remains the literal boolean `false`.
- Checked-in GitHub Actions and CircleCI configuration do not invoke Vercel CLI deployment/promotion or a direct Vercel deployment API action.

This source check protects the repository contract. The Vercel API project response does not expose the effective Git integration toggle, so that control is not claimed to have been independently read back through the project-settings API.

## Superseded deployment restriction change

Draft PR #172 ("Restrict Vercel deployments to main and preview branches") is stale relative to current `main`. Its proposed `vercel.json` sets a wildcard deny but then explicitly sets `main: true` and `preview: true`. Vercel's Git configuration rules allow a deployment when a branch matches multiple rules and at least one matching rule is true. That PR would therefore re-enable automatic deployments for `main` and `preview`, contrary to the current all-Git-deployments-off policy. Do not merge PR #172 as currently written.

## Vercel observation snapshot

On 2026-12-27, the authenticated Vercel deployment record for the latest `main` commit inspected in this audit was in `CANCELED` state with target `production`. The preceding `main` production attempt was also `CANCELED`. The latest project record reported `live: false`. This is supporting operational evidence, not a substitute for a Vercel settings read-back; the project details endpoint did not return the effective Git auto-deployment setting.

No Vercel project setting was changed by this guard PR. No deployment was created, promoted, paused, or unpaused.
