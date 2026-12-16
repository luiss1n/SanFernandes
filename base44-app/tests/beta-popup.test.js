import test from 'node:test';
import assert from 'node:assert/strict';
import { BETA_POPUP_KEY, detectPlatform, shouldShowBetaPopup, installSteps } from '../src/beta-popup.js';

test('chave versionada do popup de beta', () => {
  assert.equal(BETA_POPUP_KEY, 'sf-beta-popup-v1');
});

test('detecta iPhone, iPad disfarçado de Mac, Android e desktop', () => {
  assert.equal(detectPlatform('Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)'), 'ios');
  assert.equal(detectPlatform('Mozilla/5.0 (iPad; CPU OS 16_0 like Mac OS X)'), 'ios');
  assert.equal(detectPlatform('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', 5), 'ios');
  assert.equal(detectPlatform('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', 0), 'desktop');
  assert.equal(detectPlatform('Mozilla/5.0 (Linux; Android 14; SM-S918B)'), 'android');
  assert.equal(detectPlatform('Mozilla/5.0 (Windows NT 10.0; Win64; x64)'), 'desktop');
  assert.equal(detectPlatform(''), 'desktop');
});

test('mostra só na primeira visita do cliente na tela de agendar', () => {
  assert.equal(shouldShowBetaPopup({}), true);
  assert.equal(shouldShowBetaPopup({ seen: true }), false);
  assert.equal(shouldShowBetaPopup({ admin: true }), false);
  assert.equal(shouldShowBetaPopup({ preview: true }), false);
  assert.equal(shouldShowBetaPopup({ standalone: true }), false);
  assert.equal(shouldShowBetaPopup({ route: 'privacidade' }), false);
  assert.equal(shouldShowBetaPopup({ route: 'painel' }), false);
  assert.equal(shouldShowBetaPopup({ route: 'conta' }), false);
});

test('passo a passo por plataforma; desktop sem instalação', () => {
  assert.match(installSteps('ios').join(' '), /Compartilhar/);
  assert.match(installSteps('ios').join(' '), /Adicionar à Tela de Início/);
  assert.match(installSteps('android').join(' '), /menu do navegador/);
  assert.match(installSteps('android').join(' '), /Instalar aplicativo/);
  assert.deepEqual(installSteps('desktop'), []);
});
