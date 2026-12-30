// Dónde puede pagar el agente de Mergit, leído de `site/repos.json`.
//
// Ese archivo es la única lista: lo sirve el sitio en /repos.json (lo leen /post,
// el servidor MCP y quien integre Mergit, como DeSpell) y lo lee el vigilante
// desde su propia copia del código. Antes la lista de repositorios conectados
// estaba escrita a mano en watch.mjs y en post.html, y podían separarse.
//
// **Sin dependencias**, igual que bounties.mjs: se importa sin instalar nada.
import { readFileSync } from "node:fs";

export const REPOS = JSON.parse(readFileSync(new URL("../site/repos.json", import.meta.url), "utf8"));

/** La dirección del agente, en minúsculas. */
export const AGENT = REPOS.agent.toLowerCase();

/** Los repositorios donde ya corre `on-event.mjs` con la clave del agente, como `owner/repo` en minúsculas. */
export const CONNECTED = REPOS.connected.map((c) => c.repo.toLowerCase());

/** Lo que el vigilante promete en cualquier repositorio público. */
export const ANY_REPO = REPOS.anyPublicRepo;
