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
  async function load(output) {
    window.fetch = async (url, options) => {
      requests.push(JSON.parse(options.body));
      const content = '结果\n```json\n' + JSON.stringify(output) + '\n```';
      return { ok: true, json: async () => ({ choices: [{ message: { content } }] }) };
    };
    $('#openImport').click();
    $('#sourceText').value = prose;
    $('#aiKey').value = 'mock';
    await $('#parseButton').onclick();
    assert.equal($('#importer').open, false, $('#importError').textContent);
    assert.match($('#scope').textContent, /BYOK/);
    assert.equal($('#modal').open, false);
    $('#scoreButton').click();
  }
  return { $, rows, score, load, requests };
}

test('one BYOK call reports all three prose contradictions, dedupes and locates them', async t => {
  const { $, rows, score, load, requests } = page(t);
  await load({ ...graph, semanticIssues: [name, seal, key, { ...name, reason: name.reason + '。' }] });
  assert.equal(requests.length, 1);
  const prompt = requests[0].messages[0].content;
  for (const token of ['semanticIssues', 'knowledge', 'relationship', 'continuity', 'missing_item', 'ability', prose])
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
