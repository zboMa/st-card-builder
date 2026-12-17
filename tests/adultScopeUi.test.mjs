import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

function source(path) {
  return readFileSync(new URL('../src/' + path, import.meta.url), 'utf8');
}

test('场景预览、条目和试聊的作用范围输入框共用主题样式并保留各自的绑定', () => {
  for (const [path, binding] of [
    ['adultConfig/AdultConfigPanel.vue', 'v-model="scene[key]"'],
    ['adultConfig/AdultDashedList.vue', 'data-adult-selection-write'],
    ['ChatPlayground.astro', 'data-chat-adult-scope={key}'],
  ]) {
    const view = source('components/' + path);
    const scope = view.match(/<details\b[^>]*class="adult-scope"[^>]*>([\s\S]*?)<\/details>/)?.[1];
    assert.ok(scope?.includes('adult-scope__fields'), path);
    assert.ok(scope.includes('scopeFields'), path);
    const input = scope.match(/<input\b[^>]*>/g)?.find(tag => tag.includes(binding));
    assert.ok(input?.includes('type="text"') && input.includes('class="ui-input"'), path);
  }
});

test('作用范围按所在面板宽度布局，试聊抽屉随容器换列', () => {
  const css = source('styles/ui-patterns.css');
  assert.match(css, /\.adult-scope\s*\{[^}]*container:\s*adult-scope\s*\/\s*inline-size/);
  assert.match(css, /\.adult-scope__fields\s*\{[^}]*display:\s*grid/);
  assert.match(css, /@container adult-scope [^{]+\{\s*\.adult-scope__fields\s*\{[^}]*repeat\(2,/);
});
