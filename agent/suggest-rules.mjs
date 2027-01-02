// agent/suggest-rules.mjs
// Reglas puras para sugerencias de bounties de Mergit

export function parseSuggestion(body) {
  if (typeof body !== "string") return { error: "Body is not a string." };
  const normalized = body.replace(/\r\n/g, "\n").replace(/\r/g, "\n");

  const pick = (heading) => {
    const re = new RegExp(`^###\\s+${heading}\\s*$`, "m");
    const idx = normalized.search(re);
    if (idx === -1) return null;
    const rest = normalized.slice(idx).split("\n").slice(1);
    const collected = [];
    for (const line of rest) {
      if (/^###\s+/.test(line)) break;
      collected.push(line);
    }
    return collected.join("\n").trim();
  };

  const issueRaw = pick("Issue");
  const amountRaw = pick("Suggested amount \\(ETH\\)") || pick("Suggested amount (ETH)");
  const notSecRaw = pick("Not a security report");

  if (!issueRaw) return { error: "Missing '### Issue' section." };
  const urlRe = /^https:\/\/github\.com\/([^\/\s]+)\/([^\/\s]+)\/issues\/(\d+)$/;
  const m = issueRaw.match(urlRe);
  if (!m) return { error: "Issue must be a URL like https://github.com/<owner>/<repo>/issues/<n>." };
  const [, owner, repo, numStr] = m;
  const issue = parseInt(numStr, 10);
  if (!Number.isInteger(issue) || issue <= 0) return { error: "Issue number is invalid." };

  if (amountRaw === null) return { error: "Missing '### Suggested amount (ETH)' section." };
  const amountEth = Number(amountRaw);
  if (!Number.isFinite(amountEth)) return { error: "Suggested amount is not a number." };

  const notSecurity = (notSecRaw || "").toLowerCase().includes("[x]") || (notSecRaw || "").trim().toLowerCase() === "true" || (notSecRaw || "").toLowerCase().startsWith("x");
  return { owner, repo, issue, amountEth, notSecurity };
}

export function checkSuggestion({ suggestion, author, now }) {
  if (!suggestion || suggestion.error) return { ok: false, reason: "Suggestion could not be parsed." };
  if (!suggestion.targetOpen) return { ok: false, reason: "Target issue is not open." };
  if (!suggestion.targetPublic) return { ok: false, reason: "Target repository is not public." };
  if (suggestion.owner === "odiseo159-beep" && suggestion.repo === "mergit-suggestions") return { ok: false, reason: "Target cannot be mergit-suggestions itself." };

  const labels = (suggestion.targetLabels || []).map((l) => String(l).toLowerCase());
  if (labels.some((l) => l === "security" || l === "vulnerability")) return { ok: false, reason: "Security-labelled targets are not eligible." };
  if (!suggestion.notSecurity) return { ok: false, reason: "You must confirm this is not a security report." };

  if (!(suggestion.amountEth > 0)) return { ok: false, reason: "Suggested amount must be greater than 0 ETH." };
  if (suggestion.amountEth > 0.01) return { ok: false, reason: "Suggested amount exceeds the 0.01 ETH maximum." };

  if (!author || !author.hasWallet) return { ok: false, reason: "Author must have a wallet registered." };
  const THIRTY_DAYS = 30 * 24 * 60 * 60 * 1000;
  const ageMs = now - Date.parse(author.createdAt);
  if (!Number.isFinite(ageMs) || ageMs < THIRTY_DAYS) return { ok: false, reason: "GitHub account must be older than 30 days." };

  if ((author.openSuggestions ?? 0) >= 3) return { ok: false, reason: "Author already has 3 open suggestions." };

  const SEVEN_DAYS = 7 * 24 * 60 * 60 * 1000;
  if (author.lastToSameRepoAt && author.lastToSameRepoAt[suggestion.repo]) {
    const lastAt = Date.parse(author.lastToSameRepoAt[suggestion.repo]);
    if (Number.isFinite(lastAt) && now - lastAt < SEVEN_DAYS) return { ok: false, reason: "Author already suggested to this repository in the last 7 days." };
  }

  if (suggestion.duplicateOf) return { ok: false, reason: `Target already has an open suggestion (#${suggestion.duplicateOf}).` };

  return { ok: true };
}

export function sweepDecision({ openedAt, targetOpen, liveBounty, now }) {
  if (liveBounty) return "funded";
  const THIRTY_DAYS = 30 * 24 * 60 * 60 * 1000;
  if (!targetOpen) return "expired";
  if (now - openedAt >= THIRTY_DAYS) return "expired";
  return "keep";
}
