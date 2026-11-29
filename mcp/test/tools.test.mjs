// Lo que no depende de la red: montos, enlaces y el filtro de bounties.
import { test } from "node:test";
import assert from "node:assert/strict";
import { eth, wei, parseIssue, fundLink, listOpenBounties, AGENT } from "../tools.mjs";

test("eth y wei van y vuelven sin perder decimales", () => {
  assert.equal(eth(492500000000000n), "0.0004925");
  assert.equal(eth(0n), "0");
  assert.equal(wei("0.0005"), 500000000000000n);
  assert.equal(eth(wei("1.5")), "1.5");
  assert.throws(() => wei("1e-3"));
  assert.throws(() => wei("-1"));
});

test("parseIssue solo acepta issues de GitHub", () => {
  assert.deepEqual(parseIssue("https://github.com/a/b/issues/7"), { owner: "a", repo: "b", number: 7 });
  assert.deepEqual(parseIssue("github.com/a/b.c/issues/7#x"), { owner: "a", repo: "b.c", number: 7 });
  assert.equal(parseIssue("https://github.com/a/b"), null);
  assert.equal(parseIssue("https://github.com/a/b/pull/7"), null);
  assert.equal(parseIssue("https://evil.com/github.com/a/b/issues/7"), null);
});

test("fundLink arma el enlace de /post y no firma nada", async () => {
  const r = await fundLink({ issue_url: "https://github.com/a/b/issues/3", amount_eth: "0.0010" }, { bounties: [] });
  assert.equal(r.link, "https://www.mergit.xyz/post?uri=https%3A%2F%2Fgithub.com%2Fa%2Fb%2Fissues%2F3&amount=0.001");
  assert.ok(r.what_the_page_does.includes("paste in the pull request"));
  await assert.rejects(async () => fundLink({ issue_url: "https://github.com/a/b", amount_eth: "1" }, { bounties: [] }));
  await assert.rejects(async () => fundLink({ issue_url: "https://github.com/a/b/issues/3", amount_eth: "0" }, { bounties: [] }));
});

test("fundLink advierte si el issue ya tiene un bounty vivo", async () => {
  const now = Date.parse("2026-11-25T00:00:00Z");
  const vivo = Math.floor(now / 1000) + 86400 * 5;
  const bounties = [
    { id: "42", escrow: "v1", amount: "500000000000000", deadline: vivo, uri: "https://github.com/a/b/issues/3", closed: false },
  ];
  const r = await fundLink({ issue_url: "https://github.com/a/b/issues/3", amount_eth: "0.0010" }, { bounties, now });
  assert.ok(r.already_funded);
  assert.equal(r.already_funded.length, 1);
  assert.equal(r.already_funded[0].bounty, 42);
  assert.equal(r.already_funded[0].escrow, "v1");
  assert.equal(r.already_funded[0].reward_eth, "0.0005");
  assert.ok(r.warning.includes("already has a live bounty"));
});

test("la lista deja fuera lo que no es un issue, lo vencido y lo pagado, y marca issues compartidos", async () => {
  const now = Date.parse("2026-11-25T00:00:00Z");
  const vivo = Math.floor(now / 1000) + 86400 * 5;
  const b = (id, uri, extra = {}) => ({
    id: String(id), escrow: "v1", address: "0xffcf", funder: "0x1", verifier: AGENT,
    amount: "500000000000000", deadline: vivo, uri, closed: false, ...extra,
  });
  const r = await listOpenBounties({}, { now, bounties: [
    b(1, "https://github.com/x/y/issues/1"),
    b(2, "https://github.com/x/y/issues/1"),
    b(3, "https://github.com/x/y"),
    b(4, "https://github.com/owner/repo/issues/7"),
    b(5, "https://github.com/x/y/issues/2", { closed: true }),
    b(6, "https://github.com/x/y/issues/3", { deadline: 1 }),
    b(7, "https://github.com/x/y/issues/4", { verifier: "0x9" }),
  ] });
  assert.deepEqual(r.open.map((x) => x.bounty).sort(), [1, 2, 7]);
  assert.equal(r.hidden_without_a_github_issue, 2);
  assert.ok(r.open.find((x) => x.bounty === 1).note);
  assert.equal(r.open.find((x) => x.bounty === 7).paid_automatically_on_merge, false);
  assert.equal(r.total_reward_eth, "0.0015");
});
