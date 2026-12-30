# Changelog

All notable changes to `mergit-mcp`. Versions follow semver: a new tool or field is a minor
version, a fix is a patch, removing or renaming a tool or field is a major version.

## 0.1.1 — unreleased

- `mergit_check_pull_request` and `mergit_fund_link` read where Mergit's agent pays from
  https://www.mergit.xyz/repos.json on every call, instead of a list built into the package.
  If the site does not answer, they fall back to the two connected repositories with the
  watcher off.
- When the watcher is on, a public repository without the Mergit workflow is no longer reported
  as unpayable: the answer says the watcher pays it on its next run, with no receipt on the pull
  request, and flags a bounty over the watcher's cap.
- `mergit_fund_link` gains `who_pays` and `where_it_pays`, and warns when the issue already has a
  live bounty.

## 0.1.0 — 2026-11-25

First release.

- Tools: `mergit_list_open_bounties`, `mergit_get_bounty`, `mergit_check_pull_request`,
  `mergit_builder_record`, `mergit_fund_link`, `mergit_payout_setup`.
- Prompt: `write_bounty_spec`.
- Read-only. No key, no signing. Escrows v1 and v2 and the identity registry on GIWA Sepolia.
- Decision rules bundled from `agent/` at build time.
