#!/usr/bin/env node
import { listBounties, pointsAtIssue } from './bounties.mjs';
const API = 'https://api.github.com';
const DAY = 86400000;
function repo() { return process.env.GITHUB_REPOSITORY || 'owner/repo'; }
async function gh(path, options) {
  options = options || {};
  const headers = { Accept: 'application/vnd.github+json' };
  if (options.token) headers.Authorization = 'Bearer ' + options.token;
  return fetch(API + path, {
    method: options.method || 'GET',
    headers: headers,
    ...(options.body ? { body: JSON.stringify(options.body) } : {})
  });
}
async function gj(path, options) {
  const res = await gh(path, options);
  if (!res.ok) throw new Error(path + ' ' + res.status);
  return res.json();
}
async function openSuggestions() {
  const q = encodeURIComponent('repo:' + repo() + ' label:suggestion is:open');
  const data = await gj('/search/issues?q=' + q + '&per_page=100');
  return data.items.map(function (item) {
    return { number: item.number, body: item.body || '', createdAt: item.created_at };
  });
}
function targetOf(body) {
  const idx = body.indexOf('#');
  if (idx < 0) return null;
  let i = idx + 1;
  let digits = '';
  while (i < body.length && body.charCodeAt(i) >= 48 && body.charCodeAt(i) <= 57) {
    digits += body.charAt(i);
    i += 1;
  }
  return digits ? parseInt(digits, 10) : null;
}
function sweepDecision(context) {
  if (context.funded) return 'funded';
  if (context.targetClosed || context.ageDays >= 30) return 'expired';
  return null;
}
async function findBounty(targetNumber) {
  const bounties = await listBounties();
  for (const bounty of bounties) {
    if (await pointsAtIssue(bounty, targetNumber)) return bounty;
  }
  return null;
}
async function sweep() {
  const apply = process.argv.includes('--apply');
  const actions = [];
  const suggestions = await openSuggestions();
  for (const issue of suggestions) {
    const targetNumber = targetOf(issue.body);
    if (targetNumber === null) continue;
    const target = await gj('/repos/' + repo() + '/issues/' + targetNumber);
    const targetClosed = !target || target.state === 'closed';
    const ageDays = Math.floor((Date.now() - new Date(issue.createdAt).getTime()) / DAY);
    let funded = false;
    let fundedBounty = null;
    if (!targetClosed) {
      fundedBounty = await findBounty(targetNumber);
      funded = !!fundedBounty;
    }
    const decision = sweepDecision({ funded: funded, targetClosed: targetClosed, ageDays: ageDays });
    if (decision === 'funded') actions.push({ type: 'funded', issue: issue.number, bounty: fundedBounty, target: targetNumber });
    else if (decision === 'expired') actions.push({ type: 'expired', issue: issue.number, target: targetNumber });
  }
  if (apply) {
    for (const action of actions) {
      if (action.type === 'funded') {
        await gj('/repos/' + repo() + '/issues/' + action.issue + '/labels', { method: 'POST', body: { labels: ['funded'] } });
        await gj('/repos/' + repo() + '/issues/' + action.issue + '/comments', { method: 'POST', body: { body: 'Funded: bounty #' + action.bounty.number + ' points at #' + action.target } });
      } else {
        await gj('/repos/' + repo() + '/issues/' + action.issue + '/labels', { method: 'POST', body: { labels: ['expired'] } });
        await gj('/repos/' + repo() + '/issues/' + action.issue, { method: 'PATCH', body: { state: 'closed' } });
      }
    }
  } else {
    console.log(JSON.stringify(actions, null, 2));
  }
}
if (process.argv[1] && import.meta.url === 'file://' + process.argv[1]) {
  sweep().catch(function (err) { console.error(err); process.exit(1); });
}
export { sweep, sweepDecision };
