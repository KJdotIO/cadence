# Instructions for agents

Read [CONTRIBUTING.md](CONTRIBUTING.md) for setup, checks and code layout.

## Checks

Before you push, run `pnpm check` and `pnpm test:app`. Pull requests run `pnpm check` on GitHub; beta releases also run `pnpm test:images`, and full releases add `pnpm test:app`.

## Releases

A release happens when a new `version` in `package.json` reaches `main` or `beta`. The `Release` workflow builds the app and publishes it. Only `main` makes full releases.

Change the version only when the user asks for a build or a release.

Make a beta unless the user asks for a full release. A full release reaches every user.

A change goes out in three stages. The user decides when it moves to the next one:

1. Run the app on the user's Mac. Release nothing.
2. Publish a beta when the change works for the user and they want others to try it.
3. Publish a full release when the user has used the beta for a few days without faults.

A beta is public. GitHub marks it as a pre-release. It builds **Cadence Beta**, a second app with its own data. Only Cadence Beta is told about newer betas.

Collect new work on `beta`, with one commit for each change. Merge `beta` into `main` for a full release. Do not merge unfinished work into `main`. After a change reaches `main`, merge `main` into `beta`.

To try a change, run `pnpm dist` and open the app on the user's Mac. This needs no CI run.

Choose the number from the changes since the last full release:

| Changes | From `1.0.0` |
| --- | --- |
| Fixes only | `1.0.1` |
| A new feature | `1.1.0` |
| A change that loses or converts user data | `2.0.0` |

To make a beta, add `-beta.1` to that number. For each later beta, increase the last number.

To make a full release from a beta, remove `-beta` and its number.

Do not create tags or releases by hand.
