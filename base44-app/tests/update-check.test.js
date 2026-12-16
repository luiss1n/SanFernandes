import test from 'node:test';
import assert from 'node:assert/strict';
import { mainAsset, hasNewVersion } from '../src/update-check.js';

test('extrai o arquivo principal com hash do HTML', () => {
  assert.equal(mainAsset('<script src="/assets/index-AbC123.js">'), 'assets/index-AbC123.js');
  assert.equal(mainAsset('<html>sem script</html>'), null);
  assert.equal(mainAsset(''), null);
});

test('versão nova só quando o hash muda', () => {
  const html = '<script src="/assets/index-Novo456.js">';
  assert.equal(hasNewVersion('assets/index-Velho123.js', html), true);
  assert.equal(hasNewVersion('assets/index-Novo456.js', html), false);
  assert.equal(hasNewVersion(null, html), false);
  assert.equal(hasNewVersion('assets/index-Velho123.js', ''), false);
});
