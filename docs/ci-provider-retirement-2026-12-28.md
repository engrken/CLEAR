# CI provider retirement — CLEAR

**Effective:** 2026-12-28  
**Decision:** CircleCI is retired from this repository until further notice.

## Source changes

- Deleted `.circleci/config.yml` and the CircleCI-only receipt concurrency helper.
- Removed active GitHub Actions references to CircleCI configuration parsing and old CircleCI commit-status requirements.
- The manual Production migration gate now reads the six required GitHub Actions check runs for the exact approved commit.
- Removed CircleCI-specific environment assertions from the isolated PostgreSQL test guards and contributor setup instructions.
- Updated the Android v1.6 release policy: its EAS workflow is manual-only and paused during this development cycle. No tag, build, submit or store-release action is permitted before consolidated validation and separate approval.
- Preserved the existing GitHub Actions workflows and required checks. No external CI status contexts should be required.

## Development and validation policy

Do not configure, dispatch, rerun, invoke or rely on CircleCI. Do not add a CircleCI config file, context, badge, status requirement or release dependency. Do not run tests during the current development pass. Complete the requested source/documentation updates first; then run one consolidated GitHub Actions-only validation on the final reviewed commits.

GitHub Actions remains available for that future consolidated validation. Its use should remain minimal and should not be used as an interactive development loop. Commits in this implementation branch carry `[skip ci]` to avoid intermediate validation runs.

## External account cleanup

The repository has removed its checked-in CircleCI configuration. The connected CircleCI project/account integration itself is not manageable through the available GitHub repository controls; an authorized owner must disconnect or disable the CLEAR project in CircleCI settings if the external service continues to trigger attempts despite the deleted configuration. Do not log in, dispatch jobs or otherwise use CircleCI during this pause.

## Safety

No Production database, Neon resource, secret, Vercel setting, EAS build, Play submission or deployment was changed. No tests were executed as part of this retirement tranche.
