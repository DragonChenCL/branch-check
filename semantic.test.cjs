// Node 24: npm install --no-save --no-package-lock jsdom@31.3.0
// Run with node --test semantic.test.cjs. No network or real API key is used.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { JSDOM, VirtualConsole } = require('jsdom');

const html = readFileSync(join(__dirname, 'index.html'), 'utf8');
const graph = {
  name: '档案室', start: 'a',
  nodes: [
    { id: 'a', title: '来访', content: '小林从未见过门卫，也不知道他的姓。桌上是一枚红色印章。小林没有钥匙。' },
    { id: 'b', title: '相遇', content: '小林对门卫说：“老周，早！”' },
    { id: 'c', title: '盖章', content: '他拿起桌上那枚蓝色印章。' },
    { id: 'd', title: '进门', content: '小林打开了上锁的门。', ending: true },
  ],
  edges: [{ from: 'a', to: 'b' }, { from: 'b', to: 'c' }, { from: 'c', to: 'd' }],
};
const prose = graph.nodes.map(n => n.content).join('\n');
const name = {
  kind: 'knowledge', nodeId: 'b', severity: 'error', location: '小林的对白',
  evidence: ['不知道他的姓', '老周，早'], reason: '初次见面却知道门卫姓周',
  suggestion: '把称呼改为师傅。', patch: { before: '老周', after: '师傅' },
};
const seal = {
  kind: 'continuity', nodeId: 'c', severity: 'warning',
  evidence: ['红色印章', '蓝色印章'], reason: '同一枚印章无故变色',
  suggestion: '统一为红色印章。', patch: { before: '蓝色印章', after: '红色印章' },
};
const key = {
  kind: 'missing_item', nodeId: 'd', item: '钥匙', severity: 'error',
  evidence: '小林没有钥匙。', reason: '无钥匙却打开上锁的门', suggestion: '先让门卫把钥匙交给小林。',
};

// Exercise the shipped UI, including model extraction, graph checks and delegated clicks.
function page(t) {
  const errors = [], requests = [];
  const virtualConsole = new VirtualConsole();
  virtualConsole.on('jsdomError', error => errors.push(error));
  const { window } = new JSDOM(html, {
    runScripts: 'dangerously', pretendToBeVisual: true, virtualConsole,
    beforeParse(w) {
      w.matchMedia = () => ({ matches: false });
      w.structuredClone = structuredClone;
      w.HTMLElement.prototype.scrollIntoView = () => {};
      w.HTMLDialogElement.prototype.showModal = function () { this.open = true; };
      w.HTMLDialogElement.prototype.close = function () { this.open = false; };
    },
  });
  t.after(() => { window.close(); assert.deepEqual(errors, []); });
  const $ = selector => window.document.querySelector(selector);
  const rows = () => [...window.document.querySelectorAll('.finding')];
  const score = () => Number($('#scoreValue').textContent);
  async function run(respond, input = prose) {
    window.fetch = async (url, options) => {
      requests.push(JSON.parse(options.body));
      return respond(requests.length, options.signal);
    };
    $('#openImport').click();
    $('#sourceText').value = input;
    $('#aiKey').value = 'mock';
    await $('#parseButton').onclick();
  }
  async function load(output) {
    // Keep compatibility with responses from legacy prompts.
    await run(() => completion('结果\n```json\n' + JSON.stringify(output) + '\n```'));
    assert.equal($('#importer').open, false, $('#importError').textContent);
    assert.match($('#scope').textContent, /BYOK/);
    assert.equal($('#modal').open, false);
    $('#scoreButton').click();
  }
  return { $, rows, score, load, requests, run, window };
}

test('one BYOK call reports all three prose contradictions, dedupes and locates them', async t => {
  const { $, rows, score, load, requests } = page(t);
  await load({ ...graph, semanticIssues: [name, seal, key, { ...name, reason: name.reason + '。' }] });
  assert.equal(requests.length, 1);
  assert.equal(requests[0].enable_thinking, false);
  assert.equal(requests[0].max_tokens, 4096);
  const prompt = requests[0].messages[0].content;
  assert.equal(prompt.split('输入：\n').at(-1), prose.split('\n').map((s, i) => (i + 1) + '|' + s).join('\n'));
  for (const token of ['semanticIssues', 'knowledge', 'relationship', 'continuity', 'missing_item', 'ability'])
    assert.ok(prompt.includes(token), token);
  assert.equal(rows().length, 3);
  assert.equal(score(), 50);
  assert.equal($('#healthSub').textContent, '3 处问题');
  for (const [i, issue] of [name, seal, key].entries()) {
    const row = rows()[i];
    for (const value of [issue.reason, issue.suggestion, ...[issue.evidence].flat(),
      issue.severity === 'error' ? '严重' : '警告']) assert.ok(row.textContent.includes(value), value);
    row.querySelector('[data-locate]').click();
    assert.equal($('#sceneTitle').textContent, graph.nodes[i + 1].title);
    assert.ok($('#issueCopy').textContent.includes(issue.suggestion));
    $('#action').click();
  }
  assert.equal(rows()[2].querySelector('[data-patch],[data-repair]'), null);
  assert.equal($('[data-all]'), null);
});

test('a unique replacement edits the actual scene, rescores and supports undo', async t => {
  const { $, rows, score, load, requests } = page(t);
  await load({ ...graph, semanticIssues: [name, seal, key] });
  $('[data-locate="1"]').click();
  $('#scoreButton').click();
  $('[data-patch="1"]').click();
  assert.equal($('#dialogue').textContent, '他拿起桌上那枚红色印章。');
  assert.equal(rows().length, 2);
  assert.equal(score(), 60);
  $('#modal [data-undo]').click();
  assert.equal($('#dialogue').textContent, graph.nodes[2].content);
  assert.equal(score(), 50);
  assert.equal(rows().length, 3);
  assert.equal(requests.length, 1);
});

test('a structural gate and the model share one deduction and preserve other findings', async t => {
  const { $, rows, score, load } = page(t);
  const story = structuredClone(graph);
  story.nodes[3].requires = '钥匙';
  story.nodes.push({ id: 'e', title: '旁支', content: '无人知晓。', ending: true });
  await load({ ...story, semanticIssues: [name, seal, key, { ...key, reason: '缺少开门道具' }] });
  assert.equal(rows().length, 4);
  assert.equal(score(), 40);
  const gate = rows().find(row => row.textContent.includes('因果断裂'));
  assert.match(gate.textContent, /来访 → 相遇 → 盖章 → 进门/);
  assert.ok(gate.textContent.includes(key.suggestion));
  assert.ok(gate.querySelector('[data-repair]'));
  $('[data-all]').click();
  assert.equal(rows().length, 3);
  assert.equal(score(), 50);
  assert.doesNotMatch($('#modalContent').textContent, /不可达|因果断裂/);
  assert.equal($('[data-all]'), null);
  assert.equal(rows().filter(row => row.querySelector('[data-patch]')).length, 2);
});

test('legacy or malformed lists do not discard the model graph or local checks', async t => {
  const { $, rows, score, load } = page(t);
  for (const semanticIssues of [undefined, {}, null, 'bad', []]) {
    const story = structuredClone(graph);
    story.nodes[3].requires = '钥匙';
    await load({ ...story, semanticIssues });
    assert.equal(score(), 80);
    assert.equal(rows().length, 1);
    assert.match(rows()[0].textContent, /因果断裂/);
    $('[data-repair]').click();
    assert.equal(score(), 100);
    $('#close').click();
  }
});

test('untrusted fields cannot inject HTML, synthesize paths, or enable unsafe patches', async t => {
  const { $, rows, score, load } = page(t);
  const story = structuredClone(graph);
  story.nodes[1].content += '老周';
  await load({ ...story, semanticIssues: [
    null, [], false, 1, 'bad', {}, { reason: {}, suggestion: [] },
    name, { ...seal, patch: { before: '蓝色印章', after: '<img src=x>' } },
    { ...key, nodeId: 'unknown', severity: {}, path: ['unknown'], location: '末段',
      suggestion: '<button data-all>unsafe</button>', patch: { before: '小林', after: '他' } },
  ] });
  assert.equal(rows().length, 3);
  assert.equal(score(), 60);
  assert.equal($('#modalContent [data-patch],#modalContent [data-all],#modalContent img'), null);
  assert.equal(rows()[2].querySelector('[data-locate]'), null);
  assert.match(rows()[2].textContent, /末段.*<button data-all>/);
  assert.match($('#modalContent').textContent, /已忽略/);
});

test('overlapping edits are rechecked and replacement text is literal', async t => {
  const { $, rows, score, load } = page(t);
  await load({ ...graph, semanticIssues: [
    { ...name, patch: { before: '老周', after: '师傅$&' } },
    { ...name, kind: 'relationship', reason: '称呼与人物关系不符', patch: { before: '老周，早', after: '您好' } },
  ] });
  assert.equal(rows().filter(row => row.querySelector('[data-patch]')).length, 2);
  $('[data-locate="0"]').click();
  $('#scoreButton').click();
  $('[data-patch="0"]').click();
  assert.match($('#dialogue').textContent, /师傅\$&，早/);
  assert.equal(score(), 80);
  assert.equal($('[data-patch]'), null);
});

test('conflicting edits stay manual, with the higher severity and one deduction', async t => {
  const { $, rows, score, load } = page(t);
  await load({ ...graph, semanticIssues: [
    seal, { ...seal, nodeId: '盖章', reason: '变色缺少解释', severity: 'high',
      patch: { before: '蓝色印章', after: '朱红色印章' } },
  ] });
  assert.equal(score(), 80);
  assert.equal(rows().length, 1);
  assert.equal($('[data-patch]'), null);
  assert.ok(rows()[0].textContent.includes(seal.suggestion));
});

test('score has a zero floor, and a new import clears previous model findings', async t => {
  const { $, rows, score, load } = page(t);
  await load({ ...graph, semanticIssues: Array.from({ length: 6 }, (_, i) => ({
    kind: 'ability', nodeId: 'd', severity: 'error', reason: '未学会技能' + i, suggestion: '加入教学场景' + i,
  })) });
  assert.equal(score(), 0);
  assert.equal(rows().length, 6);
  $('#close').click();
  await load(graph);
  assert.equal(score(), 100);
  assert.equal(rows().length, 0);
  assert.match($('#modalContent').textContent, /仅展示本地检查结果/);
});

function completion(content, finish_reason = 'stop') {
  return Response.json({ choices: [{ finish_reason, message: { content } }] });
}
const unsupported = { error: { param: 'enable_thinking', code: 'unsupported_parameter' } };

test('retry a named parameter rejection once, preserving the request and deadline', async t => {
  const { $, run, requests, window } = page(t);
  let deadlines = 0;
  const original = window.setTimeout;
  window.setTimeout = (fn, ms) => {
    if (ms === 180000) deadlines++;
    return original(fn, ms);
  };
  for (const response of [
    Response.json(unsupported, { status: 400 }),
    new Response("The model does not support the parameter 'enable_thinking'", { status: 400 }),
    new Response("Invalid value for 'enable_thinking'", { status: 422 }),
    new Response("Unsupported parameters: ['enable_thinking']", { status: 400 }),
    new Response("Unrecognized request argument supplied: 'enable_thinking'", { status: 400 }),
    Response.json({ detail: [{ loc: ['body', 'enable_thinking'], type: 'extra_forbidden' }] }, { status: 422 }),
    Response.json({ error: { message: '模型不支持参数 enable_thinking' } }, { status: 400 }),
  ]) {
    requests.length = deadlines = 0;
    const signals = [], labels = [];
    await run((i, signal) => {
      signals.push(signal);
      labels.push($('#parseButton span').textContent);
      return i === 1 ? response : completion(JSON.stringify({ ...graph, semanticIssues: [seal] }));
    });
    assert.equal(requests.length, 2);
    const { enable_thinking, ...rest } = requests[0];
    assert.equal(enable_thinking, false);
    assert.deepEqual(requests[1], rest);
    assert.equal(deadlines, 1);
    assert.equal(signals[0], signals[1]);
    assert.match(labels[1], /兼容重试 .*180s/);
    assert.equal($('#parseButton span').textContent, '解析并导入');
    assert.match($('#scope').textContent, /BYOK/);
    assert.equal($('#modal').open, false);
    assert.match($('#issueCopy').textContent, /印章/);
  }
});

test('a second rejection is final and its reason is visible alongside local fallback', async t => {
  const { $, run, requests } = page(t);
  for (const status of [400, 429]) {
    requests.length = 0;
    await run(i => Response.json(unsupported, { status: i === 1 ? 400 : status }));
    assert.equal(requests.length, 2);
    assert.equal($('#modal').open, true);
    assert.match($('#modalContent').textContent, new RegExp('兼容重试失败.*HTTP ' + status + '.*本地规则'));
    $('#close').click();
  }
});

test('no compatibility retries for unrelated errors, invalid output or a timeout', async t => {
  const { $, run, requests, window } = page(t);
  for (const [respond, reason] of [
    ...[401, 403, 408, 429, 500, 504].map(status => [
      () => Response.json(unsupported, { status }), new RegExp('HTTP ' + status),
    ]),
    [() => Response.json({ error: { message: 'Invalid temperature', param: 'temperature' } }, { status: 400 }), /400/],
    [() => new Response('Invalid model. Request: {"enable_thinking":false}', { status: 400 }), /400/],
    [() => new Response('Unsupported parameter: temperature, enable_thinking was supplied', { status: 400 }), /400/],
    [() => Response.json({ detail: [{ loc: ['body', 'model'], msg: 'invalid', input: { enable_thinking: false } }] }, { status: 422 }), /422/],
    [() => { throw new Error('network'); }, /网络/],
    [() => completion('{"nodes":', 'length'), /长度上限/],
    [() => completion('no JSON'), /有效的故事 JSON/],
  ]) {
    requests.length = 0;
    await run(respond);
    assert.equal(requests.length, 1, String(reason));
    assert.ok($('#modal').open);
    assert.match($('#modalContent').textContent, reason);
    assert.match($('#issueCopy').textContent, /已回退到本地规则/);
    $('#close').click();
  }
  requests.length = 0;
  let timeout;
  const original = window.setTimeout;
  window.setTimeout = (fn, ms) => ms === 180000 ? (timeout = fn) : original(fn, ms);
  await run((i, signal) => new Promise((_, reject) => {
    signal.addEventListener('abort', () => reject(signal.reason));
    timeout();
  }));
  assert.equal(requests.length, 1);
  assert.match($('#modalContent').textContent, /180 秒后超时.*本地规则/);
  assert.equal($('#parseButton span').textContent, '解析并导入');
});

test('compact 11-scene branching response retains source text, six findings and a safe edit', async t => {
  const { $, run, rows, score, requests } = page(t);
  const scenes = [
    ['来访', graph.nodes[0].content + '他不会游泳，独自一人，没有兄弟姐妹。', [1, 2]],
    ['相遇', graph.nodes[1].content, [3]],
    ['侧门', '小林去了侧门。', [3]],
    ['盖章', graph.nodes[2].content, [4]],
    ['进门', graph.nodes[3].content, [5, 6]],
    ['河边', '小林游过了河。', [7]],
    ['桥上', '小林走过石桥。', [7]],
    ['会合', '小林与亲妹妹会合。', [8]],
    ['大厅', '门卫将印章锁进保险柜。', [9]],
    ['站台', '同一枚印章在小林手中。', [10]],
    ['终点', '汽笛响起。', []],
  ];
  const lines = [], edges = [];
  const nodes = scenes.map(([title, content, to]) => {
    const line = lines.length + 1;
    lines.push('## ' + title, content, ...to.map(i => '- 去' + scenes[i][0] + ' → ' + scenes[i][0]));
    return { line, title };
  });
  nodes[4].requires = ['钥匙'];
  nodes[10].ending = true;
  scenes.forEach(([, , targets], i) => targets.forEach(j =>
    edges.push({ from: nodes[i].line, to: nodes[j].line, label: '去' + nodes[j].title })));
  const semanticIssues = [
    { ...name, nodeId: nodes[1].line }, { ...seal, nodeId: nodes[3].line }, { ...key, nodeId: nodes[4].line },
    { nodeId: nodes[5].line, kind: 'ability', severity: 'warning', reason: '不会游泳却过河', suggestion: '改为撑船。' },
    { nodeId: nodes[7].line, kind: 'relationship', severity: 'warning', reason: '独生子有亲妹', suggestion: '改为表妹。' },
    { nodeId: nodes[9].line, kind: 'continuity', severity: 'warning', reason: '印章从柜中消失', suggestion: '交代取回。' },
  ];
  const compact = JSON.stringify({ nodes, edges, semanticIssues });
  assert.ok(!compact.includes('"content"'));
  await run(() => completion(compact), '# 档案室\n' + lines.join('\n'));
  assert.equal(requests.length, 1);
  assert.equal(requests[0].enable_thinking, false);
  assert.equal($('#modal').open, false, $('#modalContent').textContent);
  assert.equal($('#cards').querySelectorAll('.node').length, 11);
  assert.equal($('#issueCopy').textContent.includes('本地规则'), false);
  assert.equal($('#sceneTitle').textContent, '来访');
  assert.equal($('#dialogue').textContent, scenes[0][1]);
  assert.match($('#cards').textContent, /站台/);
  $('#scoreButton').click();
  assert.equal(rows().length, 6);
  assert.equal(score(), 20);
  assert.match($('#modalContent').textContent, /11 个节点 · 12 条分支/);
  const stamp = rows().find(row => row.textContent.includes(seal.reason));
  stamp.querySelector('[data-locate]').click();
  assert.equal($('#dialogue').textContent, scenes[3][1]);
  $('#scoreButton').click();
  rows().find(row => row.textContent.includes(seal.reason)).querySelector('[data-patch]').click();
  assert.equal($('#dialogue').textContent, '他拿起桌上那枚红色印章。');
  assert.equal(rows().length, 5);
  assert.equal(score(), 30);
});

test('existing JSON graphs need only semanticIssues, invalid source references fail visibly', async t => {
  const { $, run, score, requests } = page(t);
  await run(() => completion(JSON.stringify({ semanticIssues: [seal] })), JSON.stringify(graph));
  assert.equal(requests.length, 1);
  assert.equal(requests[0].enable_thinking, false);
  assert.match(requests[0].messages[0].content, /只返回 \{"semanticIssues":\[\]\}/);
  assert.equal($('#cards').querySelectorAll('.node').length, 4);
  assert.equal(score(), 90);
  assert.match($('#scope').textContent, /BYOK/);
  await run(() => completion('{"nodes":[{"line":999,"title":"错位"}],"edges":[],"semanticIssues":[]}'));
  assert.match($('#modalContent').textContent, /场景行号无效.*本地规则/);
});
