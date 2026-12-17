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

import { mainStyle, versionAssets, updateCheckUrl, freshPageUrl, shouldDeferReload } from '../src/update-check.js';

test('extrai JS e CSS com hash do HTML', () => {
  const html = '<script src="/assets/index-AbC123.js"></script><link href="/assets/index-XyZ789.css">';
  assert.equal(mainStyle(html), 'assets/index-XyZ789.css');
  assert.deepEqual(versionAssets(html), { js: 'assets/index-AbC123.js', css: 'assets/index-XyZ789.css' });
});

test('mudança só de CSS também é versão nova', () => {
  const running = { js: 'assets/index-AbC123.js', css: 'assets/index-Velho1.css' };
  const fresh = '<script src="/assets/index-AbC123.js"></script><link href="/assets/index-Novo22.css">';
  assert.equal(hasNewVersion(running, fresh), true);
  assert.equal(hasNewVersion(running, '<script src="/assets/index-AbC123.js"></script><link href="/assets/index-Velho1.css">'), false);
});

test('HTML velho da borda não dispara, HTML fresco com hash novo dispara', () => {
  const running = { js: 'assets/index-Velho123.js', css: 'assets/index-Velho123.css' };
  const staleEdge = '<script src="/assets/index-Velho123.js"></script><link href="/assets/index-Velho123.css">';
  const fresh = '<script src="/assets/index-Novo456.js"></script><link href="/assets/index-Novo456.css">';
  assert.equal(hasNewVersion(running, staleEdge), false);
  assert.equal(hasNewVersion(running, fresh), true);
});

test('URLs de verificação e reload levam query única e preservam a página', () => {
  assert.equal(updateCheckUrl(123), '/?sf-update=123');
  assert.equal(freshPageUrl('/', '#horarios', 456), '/?sf-update=456#horarios');
  assert.equal(freshPageUrl('/', '', 789), '/?sf-update=789');
});

test('reload é adiado em momento inseguro e liberado no seguro', () => {
  assert.equal(shouldDeferReload({}), false);
  assert.equal(shouldDeferReload({ bookingStep: 1 }), false);
  assert.equal(shouldDeferReload({ busy: true }), true);
  assert.equal(shouldDeferReload({ dialogOpen: true }), true);
  assert.equal(shouldDeferReload({ overlayOpen: true }), true);
  assert.equal(shouldDeferReload({ formDirty: true }), true);
  assert.equal(shouldDeferReload({ bookingStep: 2 }), true);
  assert.equal(shouldDeferReload({ bookingStep: 3 }), true);
  assert.equal(shouldDeferReload({ rescheduling: true }), true);
});
