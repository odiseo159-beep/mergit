// Las reglas del vigilante central que deciden qué bounty mira y qué pull
// request lo cobra. Sin red: solo las funciones puras de watch.mjs.
import { test } from "node:test";
import assert from "node:assert/strict";
import { parseEther } from "viem";
import { issueOf, candidates, closingMerged, AGENT } from "../watch.mjs";

const ahora = Date.parse("2026-11-24T12:00:00Z");
const futuro = Math.floor(ahora / 1000) + 86400;
const bounty = (id, uri, extra = {}) => ({
  id: String(id), uri, verifier: AGENT, funder: "0xf", amount: "500000000000000",
  deadline: futuro, closed: false, ...extra,
});

test("issueOf: solo un issue de GitHub, con o sin esquema", () => {
  assert.deepEqual(issueOf("https://github.com/ana/app/issues/7")?.key, "ana/app#7");
  assert.equal(issueOf("github.com/ana/app/issues/7/")?.number, 7);
  assert.equal(issueOf("https://github.com/ana/app"), null);
  assert.equal(issueOf("https://github.com/ana/app/pull/7"), null);
  assert.equal(issueOf("https://evil.com/github.com/ana/app/issues/7"), null);
  assert.equal(issueOf("texto libre"), null);
});

test("candidates: deja fuera los repos conectados, los vencidos y otro verificador", () => {
  const { ready } = candidates([
    bounty(1, "https://github.com/ana/app/issues/1"),
    bounty(2, "https://github.com/odiseo159-beep/mergit-demo/issues/22"),
    bounty(3, "https://github.com/ana/app/issues/3", { deadline: futuro - 2 * 86400 }),
    bounty(4, "https://github.com/ana/app/issues/4", { verifier: "0xotro" }),
    bounty(5, "https://github.com/ana/app/issues/5", { closed: true }),
  ], { now: ahora });
  assert.deepEqual(ready.map((r) => r.bounty.id), ["1"]);
});

test("candidates: dos bounties vivos sobre el mismo issue no pagan ninguno", () => {
  const { ready, skipped } = candidates([
    bounty(29, "https://github.com/ana/app/issues/22"),
    bounty(30, "https://github.com/ana/app/issues/22"),
  ], { now: ahora });
  assert.equal(ready.length, 0);
  assert.deepEqual(skipped[0].ids, ["29", "30"]);
});

test("candidates: sobre el tope no se paga solo", () => {
  const { ready, skipped } = candidates([bounty(1, "https://github.com/ana/app/issues/1", { amount: parseEther("0.5").toString() })],
    { now: ahora, maxWei: parseEther("0.01") });
  assert.equal(ready.length, 0);
  assert.match(skipped[0].why, /cap/);
});

test("candidates: un bounty sin issue se descarta con motivo", () => {
  const { ready, skipped } = candidates([bounty(1, "https://github.com/ana/app")], { now: ahora });
  assert.equal(ready.length, 0);
  assert.match(skipped[0].why, /issue/);
});

test("closingMerged: solo mergeados, en el mismo repo, que dicen cerrar ese issue", () => {
  const issue = issueOf("https://github.com/ana/app/issues/1");
  const pr = (n, extra) => ({ number: n, merged_at: "2026-11-24T00:00:00Z", base: { repo: { full_name: "ana/app" } }, body: "Closes #1", ...extra });
  const prs = [
    pr(10),
    pr(11, { merged_at: null }),
    pr(12, { body: "Closes #10" }),
    pr(13, { base: { repo: { full_name: "otro/app" } } }),
    pr(14, { body: "Mentions #1 but closes nothing" }),
  ];
  assert.deepEqual(closingMerged(prs, issue).map((p) => p.number), [10]);
});

// ── 29-dic: site/repos.json es la única lista, y el trabajo viejo no cobra ──

import { readFileSync } from "node:fs";
import { mergedAfterPosting, CONNECTED as CONECTADOS } from "../watch.mjs";
import { REPOS } from "../repos.mjs";

test("repos.json: el agente, los conectados y el escrow coinciden con lo que firma el agente", () => {
  const dep = JSON.parse(readFileSync(new URL("../../contracts/deployment.json", import.meta.url), "utf8"));
  assert.equal(REPOS.escrow.address.toLowerCase(), dep.address.toLowerCase(), "repos.json anuncia otro escrow que el que liquida el agente");
  assert.equal(AGENT, "0x28df38871ef4beebd6b0d8cd6d4c99bf4fe3852b");
  assert.deepEqual(CONECTADOS, ["odiseo159-beep/mergit", "odiseo159-beep/mergit-demo"]);
  for (const c of REPOS.connected) assert.equal(c.verifier.toLowerCase(), AGENT);
  assert.equal(REPOS.anyPublicRepo.verifier.toLowerCase(), AGENT);
  assert.equal(typeof REPOS.anyPublicRepo.enabled, "boolean");
  assert.ok(Number(REPOS.anyPublicRepo.maxEthPerBounty) > 0 && Number(REPOS.anyPublicRepo.maxEthPerBounty) <= 0.01);
});

test("repos.json: el sitio no lleva otra lista escrita a mano", () => {
  const post = readFileSync(new URL("../../site/post.html", import.meta.url), "utf8");
  assert.ok(!/const CONNECTED = \[/.test(post), "post.html vuelve a tener la lista de repos a mano: tiene que leer /repos.json");
});

test("mergedAfterPosting: solo cobra un merge posterior al bounty", () => {
  const publicado = Date.parse("2026-12-20T10:00:00Z") / 1000;
  assert.equal(mergedAfterPosting({ merged_at: "2026-12-20T10:00:01Z" }, publicado), true);
  assert.equal(mergedAfterPosting({ merged_at: "2026-12-20T09:59:59Z" }, publicado), false);
  assert.equal(mergedAfterPosting({ merged_at: "2026-12-20T10:00:00Z" }, publicado), false);
  assert.equal(mergedAfterPosting({ merged_at: null }, publicado), false);
  assert.throws(() => mergedAfterPosting({ merged_at: "2026-12-21T00:00:00Z" }, undefined), /unknown/);
  assert.throws(() => mergedAfterPosting({ merged_at: "2026-12-21T00:00:00Z" }, 0), /unknown/);
});

import { postedAtOf } from "../watch.mjs";
test("postedAtOf: la hora del explorador, si no la del bloque, y si no hay nada no decide", async () => {
  const cadena = { getBlock: async ({ blockNumber }) => ({ timestamp: 1000n + blockNumber }), getTransactionReceipt: async () => ({ blockNumber: 7n }) };
  assert.equal(await postedAtOf({ id: "1", postedAt: 1766000000 }, cadena), 1766000000);
  assert.equal(await postedAtOf({ id: "1", postedAt: null, block: 5 }, cadena), 1005);
  assert.equal(await postedAtOf({ id: "1", postedAt: null, block: null, tx: "0xabc" }, cadena), 1007);
  await assert.rejects(postedAtOf({ id: "1", postedAt: null, block: null, tx: null }, cadena), /to date it/);
});

import { closerNumbers, closersOf } from "../watch.mjs";
test("closerNumbers: solo cuenta los cierres hechos por un pull request", () => {
  const data = { repository: { issue: { timelineItems: { nodes: [
    { closer: null }, { closer: { __typename: "Commit" } }, { closer: { __typename: "PullRequest", number: 14 } }, {},
  ] } } } };
  assert.deepEqual(closerNumbers(data), [14]);
  assert.deepEqual(closerNumbers(null), []);
});

test("closersOf: contra GitHub, el issue 4 de mergit-demo lo cerró el PR #5", { skip: !process.env.GITHUB_TOKEN && "sin GITHUB_TOKEN" }, async () => {
  assert.deepEqual(await closersOf({ owner: "odiseo159-beep", repo: "mergit-demo", number: 4 }, process.env.GITHUB_TOKEN), [5]);
  await assert.rejects(closersOf({ owner: "a", repo: "b", number: 1 }, ""), /GITHUB_TOKEN/);
});
