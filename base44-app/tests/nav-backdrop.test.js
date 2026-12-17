import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const css = await readFile(new URL('../src/style.css', import.meta.url), 'utf8');

test('celular: faixa de fundo fechado atrás da navegação inferior', () => {
  const block = css.match(/@media\(max-width:767px\)\{\s*\.bottom-shield\{([^}]*)\}/);
  assert.ok(block, 'faixa .bottom-shield dentro do media mobile');
  const rule = block[1];
  assert.match(rule, /position:fixed/);
  assert.match(rule, /left:0;right:0/);
  assert.match(rule, /background:var\(--paper\)/);
  assert.match(rule, /pointer-events:none/);
  // Abaixo do botão Continuar (z 25) e da navegação de vidro (z 40).
  const z = Number(rule.match(/z-index:(\d+)/)[1]);
  assert.ok(z < 25, `z-index ${z} abaixo da .booking-cta`);
});

test('faixa é cópia da faixa do Continuar do Agendar', () => {
  const block = css.match(/@media\(max-width:767px\)\{\s*\.bottom-shield\{([^}]*)\}/);
  const rule = block[1];
  // Mesma posição, fundo e borda da .booking-cta, com a altura total dela
  // (12 + botão 48 + 92 + safe-area ≈ 160px): tampa tudo até rolar.
  assert.match(rule, /position:fixed;bottom:0;left:0;right:0/);
  assert.match(rule, /height:calc\(160px \+ env\(safe-area-inset-bottom,0px\)\)/);
  assert.match(rule, /background:var\(--paper\)/);
  assert.match(rule, /border-top:1px solid var\(--line\)/);
});

test('faixa some quando a navegação está oculta', () => {
  assert.match(css, /body\.admin-exclusive \.bottom-shield,body\.access-locked \.bottom-shield\{display:none\}/);
});

test('rodapé termina acima da navegação e da barra do Safari', () => {
  // Respiro de 220px depois do conteúdo do rodapé no mobile, igual ao
  // Agendar: selo, nome e endereço não caem atrás da barra do Safari ao
  // rolar até o fim. O respiro é no fim do rodapé, não antes dele.
  assert.match(css, /\.site-footer\{padding:28px 20px calc\(220px \+ env\(safe-area-inset-bottom,0px\)\)\}/);
  assert.match(css, /\.has-booking-cta \.site-footer\{padding-bottom:calc\(220px \+ env\(safe-area-inset-bottom,0px\)\)\}/);
});

test('forced-colors mantém a faixa com cor do sistema', () => {
  assert.match(css, /@media\(forced-colors:active\)\{\.bottom-shield\{background:Canvas\}\}/);
});
