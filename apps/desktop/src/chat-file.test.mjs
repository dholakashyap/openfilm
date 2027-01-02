import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { projectPath } from '../chat/src/lib/chat-file.ts';
import { actOnChatFile, checkedFile, previewResponse, previewRoute } from './chat-file.mjs';
import { MAX_MARKDOWN } from './chat-markdown.mjs';

test('old replies and new links resolve to the same project file', () => {
  for (const root of ['/Volumes/Drive/My 片', '/Users/example/My 片', 'C:\\Movies\\My 片']) {
    const path = 'assets/对白 (1)#A.wav';
    for (const href of ['./assets/对白 (1)%23A.wav', `${root}/assets/对白 (1)%23A.wav`, encodeURI(`${root}/assets/对白 (1)`) + '%23A.wav?x=1#t=2']) {
      assert.equal(projectPath(href, root), path, href);
    }
  }
  assert.equal(projectPath('C:\\Movies\\A\\图.png', 'C:\\Movies\\A'), '图.png');
});

test('a shared prefix is not a project boundary', () => {
  for (const href of ['/film2/a.png', '/film/../other/a', '/film/../film/a', '%2e%2e/a', '..%5Ca', 'assets/../../a', '/else/a', 'C:\\else\\a', '.openfilm/id', '//server/a', 'file:///film/a', 'https://example.org/a.wav', 'a%00.wav', 'a%.wav']) {
    assert.equal(projectPath(href, '/film'), null, href);
  }
});

test('every action checks the real target, including links through directories and deleted files', async t => {
  const dir = await mkdtemp(join(process.cwd(), 'chat-file-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const root = join(dir, 'project');
  await mkdir(root);
  await mkdir(join(dir, 'project-other'));
  await writeFile(join(dir, 'project-other', 'secret.wav'), 'outside');
  await symlink(join(dir, 'project-other'), join(root, 'alias'), 'junction');
  await writeFile(join(root, 'take.wav'), 'inside');
  assert.ok(await checkedFile(root, 'take.wav'));
  for (const path of ['alias/secret.wav', '../project-other/secret.wav', join(dir, 'project-other', 'secret.wav'), 'alias', '.openfilm/id', 'take.wav::$DATA']) {
    assert.equal(await checkedFile(root, path), false, path);
    for (const action of ['open', 'reveal', 'copy']) {
      assert.equal(await actOnChatFile({ id: 'p', path: root }, path, action, { open: assert.fail, reveal: assert.fail, copy: assert.fail }), false);
    }
  }
  const request = range => previewResponse({ root, path: 'take.wav' }, new Request('https://preview.test/content', { headers: { range } }), 'en');
  assert.equal(await (await request('bytes=-3')).text(), 'ide');
  assert.equal((await request('bytes=6-')).status, 416);
  await rm(join(root, 'take.wav'));
  assert.equal(await checkedFile(root, 'take.wav'), null);
  await symlink(join(dir, 'project-other'), join(root, 'take.wav'), 'junction');
  assert.equal((await request('bytes=0-')).status, 404);
});

test('a Markdown file is shown formatted, without running or loading anything it holds', async t => {
  const root = await mkdtemp(join(process.cwd(), 'chat-file-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const show = async (text, { path = 'notes.md', route = '/' } = {}) => {
    await writeFile(join(root, path), text);
    const response = await previewResponse({ root, path }, new Request(`https://preview.test${route}`), 'en');
    return { type: response.headers.get('content-type'), policy: response.headers.get('content-security-policy') ?? '', body: await response.text() };
  };
  const source = '# Shots\n\n| Take | Good |\n| --- | --- |\n| 1 | **yes** |\n\n- [x] done\n';
  for (const path of ['notes.md', 'NOTES.MD', 'notes.markdown']) {
    const page = await show(source, { path });
    assert.equal(page.type, 'text/html; charset=utf-8');
    assert.match(page.body, /<h1>Shots<\/h1>/);
    assert.match(page.body, /<td><strong>yes<\/strong><\/td>/);
    assert.match(page.body, /<input checked="" disabled="" type="checkbox">/);
    assert.match(page.policy, /default-src 'none'.*sandbox/);
    assert.doesNotMatch(page.policy, /script-src|img-src/);
  }
  const raw = await show(source, { route: '/raw' });
  assert.deepEqual([raw.type, raw.body], ['text/plain; charset=utf-8', source]);

  const main = async text => (await show(text)).body.split('<main>')[1] ?? '';
  const hostile = await main([
    '<script>alert(1)</script>', 'a <img src=x onerror=alert(1)> b', '[go](javascript:alert(1))', '[go](<data:text/html,x>)', '[file](file:///etc/passwd)',
    '[x](https://example.org/"onmouseover="alert(1))', '![p"><script>](https://example.org/p.png)', '```"><script>\nx\n```', '[r]: javascript:alert(1)', '[r]',
  ].join('\n\n'));
  assert.deepEqual([...hostile.matchAll(/<([a-z]+)([^>]*)>/g)].filter(([, tag]) => !['p', 'pre', 'code'].includes(tag)).map(([tag]) => tag), [
    '<a href="https://example.org/&quot;onmouseover=&quot;alert(1)" rel="noreferrer">', '<a href="https://example.org/p.png" rel="noreferrer">',
  ]);
  assert.doesNotMatch(hostile, /<[^>]*(?:javascript:|data:|file:|onerror)/);

  assert.match(await main('---\ntitle: <b>\n---\n# After\n'), /^\n<pre><code>title: &lt;b&gt;<\/code><\/pre><h1>After<\/h1>/);
  assert.equal((await show('a'.repeat(MAX_MARKDOWN + 1))).type, 'text/plain; charset=utf-8');
  assert.equal((await show('# A page', { path: 'page.txt' })).type, 'text/plain; charset=utf-8');
  await writeFile(join(root, 'page.html'), '<h1>no</h1>');
  assert.equal((await previewResponse({ root, path: 'page.html' }, new Request('https://preview.test/raw'), 'en')).status, 404);
});

test('a tab asks a preview for its page, a Markdown file as written and its media only', () => {
  assert.deepEqual([
    ['a.md', '/', 'mainFrame'], ['a.md', '/raw', 'mainFrame'], ['a.png', '/content', 'image'], ['a.wav', '/content', 'media'],
    ['a.png', '/raw', 'mainFrame'], ['a.md', '/raw', 'image'], ['a.md', '/', 'subFrame'], ['a.png', '/content', 'mainFrame'], ['a.md', '/other', 'mainFrame'],
  ].map(([path, route, type]) => previewRoute(path, route, type)), [true, true, true, true, false, false, false, false, false]);
});
