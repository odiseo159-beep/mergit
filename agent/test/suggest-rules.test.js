import test from "node:test";
import assert from "node:assert/strict";
import { parseSuggestion, checkSuggestion, sweepDecision } from "../suggest-rules.mjs";

const now = Date.parse("2027-01-02T00:00:00Z");
const oldAuthor = { login: "a", createdAt: "2026-01-01T00:00:00Z", hasWallet: true, openSuggestions: 0, lastToSameRepoAt: {} };
const newAuthor = { login: "b", createdAt: "2026-12-25T00:00:00Z", hasWallet: true, openSuggestions: 0, lastToSameRepoAt: {} };
const noWallet = { login: "c", createdAt: "2026-01-01T00:00:00Z", hasWallet: false, openSuggestions: 0, lastToSameRepoAt: {} };

const formBody = (issue, amt, why = "because", notSec = "true") =>
  `### Issue\n${issue}\n\n### Suggested amount (ETH)\n${amt}\n\n### Why\n${why}\n\n### Not a security report\n${notSec}`;

test("parseSuggestion: valid URL", () => {
  const r = parseSuggestion(formBody("https://github.com/foo/bar/issues/10", "0.005"));
  assert.equal(r.owner, "foo"); assert.equal(r.repo, "bar"); assert.equal(r.issue, 10);
  assert.equal(r.amountEth, 0.005); assert.equal(r.notSecurity, true);
});

test("parseSuggestion: invalid URL rejects", () => {
  const r = parseSuggestion(formBody("https://gitlab.com/foo/bar/issues/1", "0.005"));
  assert.ok(r.error);
});

test("parseSuggestion: issue #1 and #10 both parse", () => {
  assert.equal(parseSuggestion(formBody("https://github.com/a/b/issues/1", "0.001")).issue, 1);
  assert.equal(parseSuggestion(formBody("https://github.com/a/b/issues/10", "0.001")).issue, 10);
});

test("parseSuggestion: Windows line endings in body handled", () => {
  const body = formBody("https://github.com/a/b/issues/1", "0.001").replace(/\n/g, "\r\n");
  assert.equal(parseSuggestion(body).issue, 1);
});

test("parseSuggestion: mergit vs mergit-demo both valid targets", () => {
  assert.equal(parseSuggestion(formBody("https://github.com/o/mergit/issues/1", "0.001")).repo, "mergit");
  assert.equal(parseSuggestion(formBody("https://github.com/o/mergit-demo/issues/1", "0.001")).repo, "mergit-demo");
});

test("checkSuggestion: exactly 0.01 ETH accepted", () => {
  const s = { owner: "x", repo: "y", issue: 1, amountEth: 0.01, notSecurity: true, targetOpen: true, targetPublic: true, targetLabels: [], duplicateOf: null };
  assert.equal(checkSuggestion({ suggestion: s, author: oldAuthor, now }).ok, true);
});

test("checkSuggestion: > 0.01 ETH rejected", () => {
  const s = { owner: "x", repo: "y", issue: 1, amountEth: 0.0100001, notSecurity: true, targetOpen: true, targetPublic: true, targetLabels: [], duplicateOf: null };
  assert.equal(checkSuggestion({ suggestion: s, author: oldAuthor, now }).ok, false);
});

test("checkSuggestion: target open/public required", () => {
  const s = { owner: "x", repo: "y", issue: 1, amountEth: 0.001, notSecurity: true, targetOpen: false, targetPublic: true, targetLabels: [], duplicateOf: null };
  assert.equal(checkSuggestion({ suggestion: s, author: oldAuthor, now }).ok, false);
  s.targetOpen = true; s.targetPublic = false;
  assert.equal(checkSuggestion({ suggestion: s, author: oldAuthor, now }).ok, false);
});

test("checkSuggestion: account exactly 30 days old accepted", () => {
  const s = { owner: "x", repo: "y", issue: 1, amountEth: 0.001, notSecurity: true, targetOpen: true, targetPublic: true, targetLabels: [], duplicateOf: null };
  const exact = { ...oldAuthor, createdAt: new Date(now - 30 * 24 * 60 * 60 * 1000).toISOString() };
  assert.equal(checkSuggestion({ suggestion: s, author: exact, now }).ok, true);
});

test("checkSuggestion: account < 30 days rejected", () => {
  const s = { owner: "x", repo: "y", issue: 1, amountEth: 0.001, notSecurity: true, targetOpen: true, targetPublic: true, targetLabels: [], duplicateOf: null };
  assert.equal(checkSuggestion({ suggestion: s, author: newAuthor, now }).ok, false);
});

test("checkSuggestion: author without wallet rejected", () => {
  const s = { owner: "x", repo: "y", issue: 1, amountEth: 0.001, notSecurity: true, targetOpen: true, targetPublic: true, targetLabels: [], duplicateOf: null };
  assert.equal(checkSuggestion({ suggestion: s, author: noWallet, now }).ok, false);
});

test("checkSuggestion: 3 open suggestions max", () => {
  const s = { owner: "x", repo: "y", issue: 1, amountEth: 0.001, notSecurity: true, targetOpen: true, targetPublic: true, targetLabels: [], duplicateOf: null };
  const a = { ...oldAuthor, openSuggestions: 3 };
  assert.equal(checkSuggestion({ suggestion: s, author: a, now }).ok, false);
});

test("checkSuggestion: duplicate rejected", () => {
  const s = { owner: "x", repo: "y", issue: 1, amountEth: 0.001, notSecurity: true, targetOpen: true, targetPublic: true, targetLabels: [], duplicateOf: 42 };
  assert.equal(checkSuggestion({ suggestion: s, author: oldAuthor, now }).ok, false);
});

test("checkSuggestion: security label rejected (case-insensitive)", () => {
  const s = { owner: "x", repo: "y", issue: 1, amountEth: 0.001, notSecurity: true, targetOpen: true, targetPublic: true, targetLabels: ["Security"], duplicateOf: null };
  assert.equal(checkSuggestion({ suggestion: s, author: oldAuthor, now }).ok, false);
});

test("checkSuggestion: unchecked Not a security report rejected", () => {
  const s = { owner: "x", repo: "y", issue: 1, amountEth: 0.001, notSecurity: false, targetOpen: true, targetPublic: true, targetLabels: [], duplicateOf: null };
  assert.equal(checkSuggestion({ suggestion: s, author: oldAuthor, now }).ok, false);
});

test("checkSuggestion: self-target mergit-suggestions rejected", () => {
  const s = { owner: "odiseo159-beep", repo: "mergit-suggestions", issue: 1, amountEth: 0.001, notSecurity: true, targetOpen: true, targetPublic: true, targetLabels: [], duplicateOf: null };
  assert.equal(checkSuggestion({ suggestion: s, author: oldAuthor, now }).ok, false);
});

test("checkSuggestion: 1 suggestion per repo per 7 days enforced", () => {
  const s = { owner: "x", repo: "y", issue: 1, amountEth: 0.001, notSecurity: true, targetOpen: true, targetPublic: true, targetLabels: [], duplicateOf: null };
  const a = { ...oldAuthor, lastToSameRepoAt: { y: new Date(now - 3 * 24 * 60 * 60 * 1000).toISOString() } };
  assert.equal(checkSuggestion({ suggestion: s, author: a, now }).ok, false);
});

test("sweepDecision: funded when liveBounty", () => {
  assert.equal(sweepDecision({ openedAt: now - 1000, targetOpen: true, liveBounty: true, now }), "funded");
});

test("sweepDecision: expired after 30 days or target closes", () => {
  const THIRTY_DAYS = 30 * 24 * 60 * 60 * 1000;
  assert.equal(sweepDecision({ openedAt: now - THIRTY_DAYS, targetOpen: true, liveBounty: false, now }), "expired");
  assert.equal(sweepDecision({ openedAt: now - 1000, targetOpen: false, liveBounty: false, now }), "expired");
  assert.equal(sweepDecision({ openedAt: now - 1000, targetOpen: true, liveBounty: false, now }), "keep");
});
