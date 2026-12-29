# Instructions for agents

Read [CONTRIBUTING.md](CONTRIBUTING.md) for setup, checks and code layout.

## Releases

A release happens when a pull request changes `version` in `package.json` and merges into `main`. The `Release` workflow builds the app and publishes it.

Change the version only when the user asks for a build or a release.

Make a beta unless the user asks for a full release. A full release reaches every user.

A change goes out in three stages. The user decides when it moves to the next one:

1. Run the app on the user's Mac. Release nothing.
2. Publish a beta when the change works for the user and they want others to try it.
3. Publish a full release when the user has used the beta for a few days without faults.

A beta is public. GitHub marks it as a pre-release. Only people with **Get beta updates** turned on are told about it.

Every build comes from `main`, so a release includes all merged changes. Do not merge unfinished work.

Choose the number from the changes since the last full release:

| Changes | From `1.0.0` |
| --- | --- |
| Fixes only | `1.0.1` |
| A new feature | `1.1.0` |
| A change that loses or converts user data | `2.0.0` |

To make a beta, add `-beta.1` to that number. For each later beta, increase the last number.

To make a full release from a beta, remove `-beta` and its number.

A beta must not change saved data in a way that the last full release cannot read. Then a tester can go back.

Do not create tags or releases by hand.
