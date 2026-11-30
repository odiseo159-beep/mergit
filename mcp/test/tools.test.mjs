// Lo que no depende de la red: montos, enlaces y el filtro de bounties.
import { test } from "node:test";
import assert from "node:assert/strict";
import { eth, wei, parseIssue, fundLink, listOpenBounties, AGENT, ESCROWS } from "../tools.mjs";

// ── Un explorador de mentira, sin red ──────────────────────────────────────
//
// `listBounties` lee `GET {EXPLORER}/api/v2/addresses/{address}/logs`. Aquí se
// reemplaza `fetch` global por una función que responde con los eventos que le
// damos para cada dirección de escrow, sin tocar la red. Cada prueba lo pone y
// lo quita en un try/finally para no contaminar a las demás.

/** Un evento `BountyPosted` decodificado como lo entrega el explorador. */
function bountyPosted(id, uri, { deadline, amount = "500000000000000", funder = "0x1", verifier = AGENT } = {}) {
  return {
    transaction_hash: "0xtx",
    decoded: {
      method_call: "BountyPosted(uint256 bountyId, address funder, address verifier, uint256 amount, uint256 deadline, string metadataURI)",
      parameters: [
        { name: "bountyId", value: String(id) },
        { name: "funder", value: funder },
        { name: "verifier", value: verifier },
        { name: "amount", value: amount },
        { name: "deadline", value: String(deadline) },
        { name: "metadataURI", value: uri },
      ],
    },
  };
}

/**
 * Reemplaza `fetch` por uno que devuelve los eventos de `porDireccion` según la
 * dirección que se consulta. Si `fallar` es true, responde 500 y así `logsOf`
 * lanza, igual que un explorador caído. Devuelve una función para restaurar.
 */
function montarFetch(porDireccion, { fallar = false } = {}) {
  const original = globalThis.fetch;
  globalThis.fetch = async (url) => {
    if (fallar) return { ok: false, status: 500, json: async () => ({}) };
    const u = String(url).toLowerCase();
    const dir = Object.keys(porDireccion).find((d) => u.includes(d.toLowerCase()));
    const items = dir ? porDireccion[dir] : [];
    return { ok: true, status: 200, json: async () => ({ items, next_page_params: null }) };
  };
  return () => { globalThis.fetch = original; };
}

const futuro = Math.floor(Date.now() / 1000) + 86400 * 5;
const pasado = Math.floor(Date.now() / 1000) - 86400;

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
  // Enlaces y montos malos se rechazan antes de tocar la cadena: nada de red.
  await assert.rejects(() => fundLink({ issue_url: "https://github.com/a/b", amount_eth: "1" }));
  await assert.rejects(() => fundLink({ issue_url: "https://github.com/a/b/issues/3", amount_eth: "0" }));

  const restaurar = montarFetch({}); // explorador sin eventos
  try {
    const r = await fundLink({ issue_url: "https://github.com/a/b/issues/3", amount_eth: "0.0010" });
    assert.equal(r.link, "https://www.mergit.xyz/post?uri=https%3A%2F%2Fgithub.com%2Fa%2Fb%2Fissues%2F3&amount=0.001");
    // El texto dice que la línea `Bounty: #N` va en el pull request, no en el issue.
    assert.match(r.what_the_page_does, /pull request/);
    assert.doesNotMatch(r.what_the_page_does, /to paste in the issue/);
  } finally {
    restaurar();
  }
});

test("fundLink avisa cuando el issue ya tiene un bounty vivo", async () => {
  // Un bounty vivo en v1 que apunta a este issue, y uno vencido que no cuenta.
  const restaurar = montarFetch({
    [ESCROWS.v1.address]: [
      bountyPosted(5, "https://github.com/a/b/issues/3", { deadline: futuro, amount: "700000000000000" }),
      bountyPosted(6, "https://github.com/a/b/issues/3", { deadline: pasado }),
    ],
    [ESCROWS.v2.address]: [],
  });
  try {
    const r = await fundLink({ issue_url: "https://github.com/a/b/issues/3" });
    assert.deepEqual(r.already_funded, [
      { bounty: 5, escrow: "v1", reward_eth: "0.0007", deadline: new Date(futuro * 1000).toISOString() },
    ]);
    assert.match(r.warning, /one bounty per issue/i);
    assert.equal(r.link, "https://www.mergit.xyz/post?uri=https%3A%2F%2Fgithub.com%2Fa%2Fb%2Fissues%2F3&amount=0.0005");
  } finally {
    restaurar();
  }
});

test("fundLink no avisa cuando no hay bounty vivo para el issue", async () => {
  // Un bounty vivo pero de otro issue, y uno de este issue ya vencido.
  const restaurar = montarFetch({
    [ESCROWS.v1.address]: [
      bountyPosted(5, "https://github.com/a/b/issues/99", { deadline: futuro }),
      bountyPosted(6, "https://github.com/a/b/issues/3", { deadline: pasado }),
    ],
    [ESCROWS.v2.address]: [],
  });
  try {
    const r = await fundLink({ issue_url: "https://github.com/a/b/issues/3" });
    assert.deepEqual(r.already_funded, []);
    assert.equal(r.warning, undefined);
    assert.equal(r.note, undefined);
  } finally {
    restaurar();
  }
});

test("fundLink devuelve el enlace aunque la cadena no se pueda leer", async () => {
  const restaurar = montarFetch({}, { fallar: true });
  try {
    const r = await fundLink({ issue_url: "https://github.com/a/b/issues/3" });
    assert.equal(r.already_funded, null);
    assert.match(r.note, /could not read the chain/i);
    assert.equal(r.link, "https://www.mergit.xyz/post?uri=https%3A%2F%2Fgithub.com%2Fa%2Fb%2Fissues%2F3&amount=0.0005");
  } finally {
    restaurar();
  }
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
