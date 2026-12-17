import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const css = await readFile(new URL('../src/style.css', import.meta.url), 'utf8');

test('celular: faixa de fundo fechado atrás da navegação inferior', () => {
  const block = css.match(/@media\(max-width:767px\)\{\s*body::after\{([^}]*)\}/);
  assert.ok(block, 'faixa body::after dentro do media mobile');
  const rule = block[1];
  assert.match(rule, /position:fixed/);
  assert.match(rule, /left:0;right:0;bottom:0/);
  assert.match(rule, /height:calc\(96px \+ env\(safe-area-inset-bottom,0px\)\)/);
  assert.match(rule, /background:var\(--paper\)/);
  assert.match(rule, /pointer-events:none/);
  // Abaixo do botão Continuar (z 25) e da navegação de vidro (z 40).
  const z = Number(rule.match(/z-index:(\d+)/)[1]);
  assert.ok(z < 25, `z-index ${z} abaixo da .booking-cta`);
});

test('faixa some quando a navegação está oculta', () => {
  assert.match(css, /body\.admin-exclusive::after,body\.access-locked::after\{display:none\}/);
});

test('fim da página continua alcançável acima da faixa', () => {
  // Rodapé reserva 128px embaixo no mobile; a faixa tem 96px + safe-area.
  assert.match(css, /\.site-footer\{padding:28px 20px calc\(128px \+ env\(safe-area-inset-bottom,0px\)\)\}/);
});
