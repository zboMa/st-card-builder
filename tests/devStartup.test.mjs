import { it } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { devApiProxyTarget, windowsDependencyResolver } from '../scripts/devVite.mjs';

const require = createRequire(import.meta.url);
const unexpected = () => assert.fail('unexpected probe');

it('respects explicit dev API URLs and skips WSL if the native API is available',async () => {
  const opts = { platform:'win32', override:'', local:unexpected, wsl:unexpected };
  const loopback = 'http://127.0.0.1:8787';
  assert.equal(await devApiProxyTarget({...opts,override:'http://localhost:9999'}),'http://localhost:9999');
  assert.equal(await devApiProxyTarget({...opts,platform:'linux'}),loopback);
  assert.equal(await devApiProxyTarget({...opts,local:async()=>true}),loopback);
  assert.equal(await devApiProxyTarget({...opts,local:async()=>false,wsl:()=> 'wsl-target'}),'wsl-target');
});

it('resolves real dependency scripts on Windows, leaving application code, assets and bare imports to Vite',()=>{
  let resolve;
  windowsDependencyResolver.setup({
    onResolve({filter,namespace},handler) {
      assert.equal(namespace,'file');
      resolve = (importer,path) => filter.test(path) ? handler({importer,path}) : undefined;
    },
  });
  const vue = require.resolve('@astrojs/vue/client.js');
  const g6 = require.resolve('@antv/g6').replace(/lib[\\/]index\.js$/,'esm/index.js');
  assert.ok(existsSync(resolve(vue,'./static-html.js').path));
  assert.ok(existsSync(resolve(g6,'./preset').path));
  for (const id of ['vue','./missing-module.js','./app.css','./asset.svg']) assert.equal(resolve(vue,id),undefined);
  assert.equal(resolve(require.resolve('../src/lib/card-builder/state.mjs'),'./workDesign.mjs'),undefined);
});

it('keeps the trial stylesheet import valid and the opening selector native during hydration',()=>{
  const chat = readFileSync(new URL('../src/components/ChatPlayground.astro',import.meta.url),'utf8');
  assert.match(chat,/<style is:global>\s*@import ['"]\.\.\/styles\/chat-playground\.css['"]/);
  assert.match(chat,/<select id="chatOpening"[^>]*cs-native-skip[^>]*hidden/);
});
