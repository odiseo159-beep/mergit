import { test } from 'node:test';
import assert from 'node:assert/strict';
// Assumes listBounties reads from a URL containing /bounties and pointsAtIssue is pure.
global.fetch = async function (url) {
  const u = String(url);
  if (u.indexOf('/search/issues') !== -1) {
    return { ok: true, json: async () => ({ items: [
      { number: 10, title: 'Suggestion A', body: 'Target: #5', state: 'open', labels: [{ name: 'suggestion' }], created_at: '2026-01-01T00:00:00Z' },
      { number: 11, title: 'Suggestion B', body: 'Target: #7', state: 'open', labels: [{ name: 'suggestion' }], created_at: '2020-01-01T00:00:00Z' }
    ] }) };
  }
  if (u.indexOf('/bounties') !== -1) {
    return { ok: true, json: async () => ([{ number: 73, issue: 5 }, { number: 74, issue: 6 }]) };
  }
  const parts = u.split('/');
  const last = parts[parts.length - 1];
  if (u.indexOf('/issues/') !== -1 && last && !isNaN(Number(last))) {
    return { ok: true, json: async () => ({ number: 5, state: 'open', created_at: '2026-01-01T00:00:00Z' }) };
  }
  return { ok: true, json: async () => ({}) };
};
const { sweep, sweepDecision } = await import('../suggest-sweep.mjs');
test('sweepDecision', function () {
  assert.equal(sweepDecision({ funded: true, targetClosed: false, ageDays: 1 }), 'funded');
  assert.equal(sweepDecision({ funded: false, targetClosed: false, ageDays: 40 }), 'expired');
  assert.equal(sweepDecision({ funded: false, targetClosed: false, ageDays: 1 }), null);
});
test('sweep dry run', async function () {
  const logs = [];
  const orig = console.log;
  console.log = function (x) { logs.push(x); };
  await sweep();
  console.log = orig;
  const actions = JSON.parse(logs[0]);
  assert.equal(actions.length, 2);
  assert.equal(actions[0].type, 'funded');
  assert.equal(actions[0].bounty.number, 73);
  assert.equal(actions[1].type, 'expired');
});
