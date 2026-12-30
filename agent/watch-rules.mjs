// Las reglas del vigilante que deciden qué pull request cobra un bounty en un
// repositorio ajeno. Viven aparte de watch.mjs para que el servidor MCP las
// importe sin arrastrar site/repos.json (que no viaja en el paquete de npm):
// si el MCP dijera "esto paga" y el vigilante no pagara, la herramienta mentiría.
import { closedIssues } from "./bounties.mjs";
import { publicClient } from "./chain.mjs";

const API = "https://api.github.com";

/**
 * El issue al que apunta un bounty, o null. Solo un issue: un repositorio
 * suelto obligaría a adivinar qué pull request lo cobra.
 */
export function issueOf(uri) {
  const m = String(uri || "").trim()
    .match(/^(?:https?:\/\/)?(?:www\.)?github\.com\/([A-Za-z0-9._-]+)\/([A-Za-z0-9._-]+)\/issues\/(\d+)\/?(?:[?#].*)?$/i);
  if (!m) return null;
  return { owner: m[1], repo: m[2], number: Number(m[3]), key: `${m[1]}/${m[2]}#${m[3]}`.toLowerCase() };
}

/** Entre los pull requests que mencionan el issue, los mergeados en ese repositorio que dicen cerrarlo. */
export function closingMerged(prs, issue) {
  const repo = `${issue.owner}/${issue.repo}`.toLowerCase();
  return prs.filter((p) => p?.merged_at
    && String(p.base?.repo?.full_name || "").toLowerCase() === repo
    && closedIssues(p.body).includes(issue.number));
}

/**
 * ¿Se mergeó después de que se publicó el bounty? `postedAt` en segundos, como
 * la marca de tiempo de un bloque. Sin `postedAt` no se decide nada: lanza.
 */
export function mergedAfterPosting(pr, postedAt) {
  if (!Number.isFinite(postedAt) || postedAt <= 0) throw new Error("the time the bounty was posted is unknown");
  const merged = Date.parse(pr?.merged_at ?? "") / 1000;
  return Number.isFinite(merged) && merged > postedAt;
}

/** Los números de los pull requests que cerraron un issue, según sus `ClosedEvent`. Pura. */
export function closerNumbers(graphqlData) {
  const nodes = graphqlData?.repository?.issue?.timelineItems?.nodes ?? [];
  return nodes.filter((n) => n?.closer?.__typename === "PullRequest").map((n) => Number(n.closer.number));
}

/** Pregunta a GitHub qué pull requests cerraron el issue. Sin token no se puede: lanza. */
export async function closersOf(issue, token) {
  if (!token) throw new Error("GITHUB_TOKEN is needed to ask GitHub which pull request closed the issue");
  const res = await fetch(`${API}/graphql`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "User-Agent": "mergit-watch", "Content-Type": "application/json" },
    body: JSON.stringify({
      query: `query($o:String!,$r:String!,$n:Int!){repository(owner:$o,name:$r){issue(number:$n){timelineItems(itemTypes:[CLOSED_EVENT],last:20){nodes{... on ClosedEvent{closer{__typename ... on PullRequest{number}}}}}}}}`,
      variables: { o: issue.owner, r: issue.repo, n: issue.number },
    }),
  });
  if (!res.ok) throw new Error(`GitHub GraphQL ${res.status}`);
  const j = await res.json();
  if (j.errors?.length) throw new Error(`GitHub GraphQL: ${j.errors[0].message}`);
  return closerNumbers(j.data);
}

/**
 * Cuándo se publicó un bounty, en segundos: la hora del bloque que trae el
 * explorador o, si falta, la que da la cadena para ese bloque o esa transacción.
 */
export async function postedAtOf(bounty, client = publicClient) {
  if (Number.isFinite(bounty?.postedAt) && bounty.postedAt > 0) return bounty.postedAt;
  let blockNumber = bounty?.block != null ? BigInt(bounty.block) : null;
  if (blockNumber === null && bounty?.tx) blockNumber = (await client.getTransactionReceipt({ hash: bounty.tx })).blockNumber;
  if (blockNumber === null) throw new Error(`bounty #${bounty?.id} has no block or transaction to date it`);
  return Number((await client.getBlock({ blockNumber })).timestamp);
}
