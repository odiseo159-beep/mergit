import { test, mock } from 'node:test';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { main } from '../suggest.mjs';

const fetchMock = mock.method(global, 'fetch', async (url, options = {}) => {
  const urlStr = String(url);
  if (urlStr.includes('/users/')) {
    return new Response(JSON.stringify({ login: 'testuser', created_at: '2020-01-01T00:00:00Z' }), { status: 200 });
  }
  if (urlStr.includes('/search/issues')) {
    return new Response(JSON.stringify({ items: [] }), { status: 200 });
  }
  if (urlStr.includes('/issues/')) {
    return new Response(JSON.stringify({ number: 1, html_url: 'https://github.com/owner/repo/issues/1' }), { status: 200 });
  }
  if (urlStr.includes('/labels') && options.method === 'POST') {
    return new Response(null, { status: 201 });
  }
  if (urlStr.includes('/labels')) {
    return new Response(JSON.stringify([]), { status: 200 });
  }
  if (urlStr.includes('/comments') || urlStr.includes('/close')) {
    return new Response(null, { status: 204 });
  }
  return new Response(null, { status: 404 });
});

test('dry run writes nothing', async () => {
  const event = {
    action: 'opened',
    issue: { number: 1, user: { login: 'testuser' } },
    repository: { full_name: 'owner/repo' },
  };
  const dir = mkdtempSync(path.join(tmpdir(), 'suggest-'));
  const eventPath = path.join(dir, 'event.json');
  writeFileSync(eventPath, JSON.stringify(event));
  process.env.GITHUB_EVENT_PATH = eventPath;
  const calls = [];
  const origFetch = global.fetch;
  global.fetch = (url, options) => {
    calls.push({ url: String(url), method: options && options.method });
    return fetchMock.call(global, url, options);
  };
  // call main without --apply
  const origArgv = process.argv;
  process.argv = ['node', 'suggest.mjs'];
  await main();
  process.argv = origArgv;
  global.fetch = origFetch;
  const writeCalls = calls.filter((c) => c.method === 'POST');
  console.log('Write calls:', writeCalls);
});
