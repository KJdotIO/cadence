# Instructions for agents

Read [CONTRIBUTING.md](CONTRIBUTING.md) for setup, checks and code layout.

## Releases

A release happens when a pull request changes `version` in `package.json` and merges into `main`. The `Release` workflow builds the app and publishes it.

Change the version only when the user asks for a build or a release.

Make a beta unless the user asks for a full release. A full release reaches every user.

Choose the number from the changes since the last full release:

| Changes | From `1.0.0` |
| --- | --- |
| Fixes only | `1.0.1` |
| A new feature | `1.1.0` |
| A change that loses or converts user data | `2.0.0` |

To make a beta, add `-beta.1` to that number. For each later beta, increase the last number.

To make a full release from a beta, remove `-beta` and its number.

Do not create tags or releases by hand.
