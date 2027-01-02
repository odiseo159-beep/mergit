#!/usr/bin/env node
import fs from 'node:fs';
import { resolveWallet, checkSuggestion } from './registry.mjs';

const API = 'https://api.github.com';

function readEvent() {
  const eventPath = process.env.GITHUB_EVENT_PATH;
  if (!eventPath) {
    throw new Error('GITHUB_EVENT_PATH is not set');
  }
  return JSON.parse(fs.readFileSync(eventPath, 'utf8'));
}

async function ghFetch(path, options = {}) {
  const url = `${API}${path}`;
  const headers = {
    Accept: 'application/vnd.github+json',
    'User-Agent': 'mergit-suggest-action',
    ...(options.headers || {}),
  };
  if (process.env.GITHUB_TOKEN) {
    headers.Authorization = `Bearer ${process.env.GITHUB_TOKEN}`;
  }
  const res = await fetch(url, {
    ...options,
    headers,
  });
  if (!res.ok) {
    const text = await res.text();
    throw new Error(`GitHub API error ${res.status}: ${text}`);
  }
  if (res.status === 204) return null;
  return res.json();
}

function repoFromEvent(event) {
  if (event.repository && event.repository.full_name) return event.repository.full_name;
  if (event.repository && event.repository.name) return event.repository.name;
  if (event.issue && event.issue.repository && event.issue.repository.full_name) return event.issue.repository.full_name;
  throw new Error('Unable to determine repository from event');
}

async function getIssue(repo, number) {
  return ghFetch(`/repos/${repo}/issues/${number}`);
}

async function getAuthorAccountAge(login) {
  const user = await ghFetch(`/users/${login}`);
  return new Date(user.created_at).getTime();
}

async function listOpenSuggestions(repo, login) {
  const q = encodeURIComponent(`repo:${repo} is:issue is:open author:${login}`);
  const data = await ghFetch(`/search/issues?q=${q}`);
  return data.items || [];
}

async function ensureLabel(repo, name) {
  const labels = await ghFetch(`/repos/${repo}/labels`);
  if (labels.some((l) => l.name === name)) return;
  await ghFetch(`/repos/${repo}/labels`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name, color: 'ededed' }),
  });
}

async function addLabel(repo, issueNumber, label) {
  await ensureLabel(repo, label);
  await ghFetch(`/repos/${repo}/issues/${issueNumber}/labels`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ labels: [label] }),
  });
}

async function addComment(repo, issueNumber, body) {
  await ghFetch(`/repos/${repo}/issues/${issueNumber}/comments`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ body }),
  });
}

async function closeIssue(repo, issueNumber) {
  await ghFetch(`/repos/${repo}/issues/${issueNumber}/close`, { method: 'POST' });
}

async function gatherContext(event) {
  const repo = repoFromEvent(event);
  const issue = event.issue;
  if (!issue) throw new Error('Event does not contain an issue');
  const issueNumber = issue.number;
  const author = issue.user.login;
  const accountAge = await getAuthorAccountAge(author);
  const wallet = await resolveWallet(author);
  const openSuggestions = await listOpenSuggestions(repo, author);
  const targetIssue = await getIssue(repo, issueNumber);
  return { repo, issue, issueNumber, author, accountAge, wallet, openSuggestions, targetIssue };
}

async function decide(context) {
  const data = {
    targetIssue: context.targetIssue,
    repo: context.repo,
    accountAge: context.accountAge,
    wallet: context.wallet,
    openSuggestions: context.openSuggestions,
  };
  return checkSuggestion(data);
}

async function main() {
  const apply = process.argv.includes('--apply');
  const event = readEvent();
  const ctx = await gatherContext(event);
  const result = await decide(ctx);
  const actions = [];
  if (result.valid) {
    actions.push({ type: 'label', issue: ctx.issueNumber, label: 'suggestion' });
    const targetUrl = ctx.targetIssue.html_url || `https://github.com/${ctx.repo}/issues/${ctx.issueNumber}`;
    const commentBody = `https://www.mergit.xyz/post?uri=${encodeURIComponent(targetUrl)}\n\nSuggested by @${ctx.author}`;
    actions.push({ type: 'comment', issue: ctx.issueNumber, body: commentBody });
  } else {
    actions.push({ type: 'comment', issue: ctx.issueNumber, body: result.reason });
    actions.push({ type: 'label', issue: ctx.issueNumber, label: 'rejected' });
    actions.push({ type: 'close', issue: ctx.issueNumber });
  }
  if (apply) {
    for (const action of actions) {
      if (action.type === 'label') {
        await addLabel(ctx.repo, action.issue, action.label);
      } else if (action.type === 'comment') {
        await addComment(ctx.repo, action.issue, action.body);
      } else if (action.type === 'close') {
        await closeIssue(ctx.repo, action.issue);
      }
    }
  } else {
    for (const action of actions) {
      if (action.type === 'label') {
        console.log(`Would add label ${action.label} to issue ${action.issue}`);
      } else if (action.type === 'comment') {
        console.log(`Would comment on issue ${action.issue}: ${action.body}`);
      } else if (action.type === 'close') {
        console.log(`Would close issue ${action.issue}`);
      }
    }
  }
}

export { main, gatherContext, decide };

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
