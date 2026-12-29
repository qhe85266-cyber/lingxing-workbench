const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');

const source = fs.readFileSync(path.join(__dirname, '../src/chatCommands.ts'), 'utf8');
const js = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
const commands = {};
new Function('exports', js)(commands);
const { sceneIntent, editCommand, flowCommand } = commands;

test('exclusions filter candidates without applying a scene', () => {
  assert.deepEqual(sceneIntent('换个场景，不要办公桌', false), { type: 'open', excluded: [2] });
  assert.deepEqual(sceneIntent('不要办公桌', true), { type: 'open', excluded: [2] });
  assert.equal(editCommand('换个场景，不要办公桌', ''), null);
  assert.equal(sceneIntent('换个场景', true).type, 'open');
});

test('numbers resolve only inside an open chooser; explicit names remain distinct', () => {
  assert.deepEqual(sceneIntent('第二张', true), { type: 'number', index: 1 });
  assert.deepEqual(sceneIntent('选第1张', true), { type: 'number', index: 0 });
  assert.equal(sceneIntent('第二张', false), null);
  assert.deepEqual(sceneIntent('就用办公桌', true), { type: 'select', variant: 2 });
  assert.deepEqual(sceneIntent('换成假日出行场景', false), { type: 'select', variant: 1 });
});

test('ambiguous and conflicting requests never apply', () => {
  assert.deepEqual(sceneIntent('办公桌或者出行都行', true), { type: 'clarify' });
  assert.deepEqual(sceneIntent('换成办公桌，不要办公桌', true), { type: 'clarify' });
  assert.equal(sceneIntent('不要换个场景', true), null);
  assert.equal(flowCommand('继续'), 'next');
  assert.equal(flowCommand('提交审核'), 'submit');
  assert.equal(editCommand('精简第 1 条', '').target, 'bullet:1');
});

test('incidental scene names and negative commands cannot choose an image', () => {
  assert.deepEqual(sceneIntent('换个场景，别用假日出行', true), { type: 'open', excluded: [1] });
  assert.deepEqual(sceneIntent('办公桌不合适', true), { type: 'clarify' });
  assert.deepEqual(sceneIntent('我想看看办公桌的布局', true), { type: 'clarify' });
});
