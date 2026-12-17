import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const css = await readFile(new URL('../src/style.css', import.meta.url), 'utf8');

test('celular: faixa de fundo fechado atrás da navegação inferior', () => {
  const block = css.match(/@media\(max-width:767px\)\{\s*body::after\{([^}]*)\}/);
  assert.ok(block, 'faixa body::after dentro do media mobile');
  const rule = block[1];
  assert.match(rule, /position:fixed/);
  assert.match(rule, /left:0;right:0/);
  assert.match(rule, /background:var\(--paper\)/);
  assert.match(rule, /pointer-events:none/);
  // Abaixo do botão Continuar (z 25) e da navegação de vidro (z 40).
  const z = Number(rule.match(/z-index:(\d+)/)[1]);
  assert.ok(z < 25, `z-index ${z} abaixo da .booking-cta`);
});

test('faixa se estende abaixo do viewport, sob a barra de vidro do Safari', () => {
  const block = css.match(/@media\(max-width:767px\)\{\s*body::after\{([^}]*)\}/);
  const rule = block[1];
  // Bottom negativo com altura maior: tampa a zona sob a barra de endereço
  // do Safari sem mover a borda superior (280 - 120 = 160px acima do fundo,
  // mesma altura da faixa do Continuar no Agendar: tampa tudo até rolar).
  const bottom = Number(rule.match(/bottom:(-?\d+)px/)[1]);
  const height = Number(rule.match(/height:calc\((\d+)px \+ env\(safe-area-inset-bottom,0px\)\)/)[1]);
  assert.ok(bottom < 0, `bottom ${bottom}px abaixo do viewport`);
  assert.equal(height + bottom, 160, 'borda superior na altura da faixa do Continuar');
});

test('faixa some quando a navegação está oculta', () => {
  assert.match(css, /body\.admin-exclusive::after,body\.access-locked::after\{display:none\}/);
});

test('rodapé termina acima da navegação e da barra do Safari', () => {
  // Respiro de 220px depois do conteúdo do rodapé no mobile, igual ao
  // Agendar: selo, nome e endereço não caem atrás da barra do Safari ao
  // rolar até o fim. O respiro é no fim do rodapé, não antes dele.
  assert.match(css, /\.site-footer\{padding:28px 20px calc\(220px \+ env\(safe-area-inset-bottom,0px\)\)\}/);
  assert.match(css, /\.has-booking-cta \.site-footer\{padding-bottom:calc\(220px \+ env\(safe-area-inset-bottom,0px\)\)\}/);
});

test('forced-colors mantém a faixa com cor do sistema', () => {
  assert.match(css, /@media\(forced-colors:active\)\{body::after\{background:Canvas\}\}/);
});
