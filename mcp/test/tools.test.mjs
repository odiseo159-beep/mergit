// Lo que no depende de la red: montos, enlaces y el filtro de bounties.
import { test, describe, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { eth, wei, parseIssue, fundLink, listOpenBounties, AGENT, ESCROWS } from "../tools.mjs";

// ───────────────────── simulador de fetch para fundLink ─────────────────────
// fundLink pide cada escrow por su dirección (vía `listBounties`), así que el
// simulador responde por dirección, igual que agent/test/bounties.test.js.
const realFetch = globalThis.fetch;
let pages;
function keyOf(address) { return String(address).toLowerCase(); }
function mockFetch() {
  globalThis.fetch = async (url) => {
    const m = String(url).match(/addresses\/([0-9a-fA-Fx]+)\/logs/);
    const entry = pages[keyOf(m ? m[1] : "")];
    if (entry?.fail) throw new Error(entry.fail);
    return { ok: true, status: 200, json: async () => ({ items: entry?.items || [], next_page_params: null }) };
  };
}
const posted = (bountyId, uri, extra = {}) => ({
  decoded: {
    method_call: "BountyPosted(uint256,string)",
    parameters: [
      { name: "bountyId", value: String(bountyId) },
      { name: "metadataURI", value: uri },
      { name: "funder", value: "0xfunder1" },
      { name: "verifier", value: AGENT },
      { name: "amount", value: "500000000000000" },
      { name: "deadline", value: String(Math.floor(Date.now() / 1000) + 86400) },
      ...Object.entries(extra).map(([name, value]) => ({ name, value: String(value) })),
    ],
  },
});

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

describe("fundLink", () => {
  beforeEach(() => { pages = {}; mockFetch(); });
  afterEach(() => { globalThis.fetch = realFetch; });

  test("arma el enlace de /post y no firma nada", async () => {
    const r = await fundLink({ issue_url: "https://github.com/a/b/issues/3", amount_eth: "0.0010" });
    assert.equal(r.link, "https://www.mergit.xyz/post?uri=https%3A%2F%2Fgithub.com%2Fa%2Fb%2Fissues%2F3&amount=0.001");
    await assert.rejects(() => fundLink({ issue_url: "https://github.com/a/b", amount_eth: "1" }));
    await assert.rejects(() => fundLink({ issue_url: "https://github.com/a/b/issues/3", amount_eth: "0" }));
  });

  test("sin bounty vivo sobre el issue, already_funded es una lista vacía y no hay aviso", async () => {
    const r = await fundLink({ issue_url: "https://github.com/a/b/issues/5" });
    assert.deepEqual(r.already_funded, []);
    assert.equal(r.warning, undefined);
  });

  test("un bounty vivo sobre el mismo issue avisa con sus datos", async () => {
    pages[keyOf(ESCROWS.v2.address)] = { items: [posted(11, "https://github.com/a/b/issues/5")] };
    const r = await fundLink({ issue_url: "https://github.com/a/b/issues/5" });
    assert.equal(r.already_funded.length, 1);
    assert.deepEqual(r.already_funded[0].bounty, 11);
    assert.equal(r.already_funded[0].escrow, "v2");
    assert.equal(r.already_funded[0].reward_eth, "0.0005");
    assert.match(r.warning, /one bounty per issue/i);
  });

  test("un bounty vencido no cuenta como vivo", async () => {
    const vencido = Math.floor(Date.now() / 1000) - 10;
    pages[keyOf(ESCROWS.v2.address)] = { items: [posted(12, "https://github.com/a/b/issues/5", { deadline: vencido })] };
    const r = await fundLink({ issue_url: "https://github.com/a/b/issues/5" });
    assert.deepEqual(r.already_funded, []);
    assert.equal(r.warning, undefined);
  });

  test("si el explorador falla, igual da el enlace, sin poder confirmar", async () => {
    pages[keyOf(ESCROWS.v1.address)] = { fail: "explorer 500" };
    const r = await fundLink({ issue_url: "https://github.com/a/b/issues/5" });
    assert.ok(r.link);
    assert.equal(r.already_funded, null);
    assert.match(r.note, /explorer 500/);
  });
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
