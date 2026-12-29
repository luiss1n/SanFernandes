import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const admin = readFileSync(new URL('../src/admin.js', import.meta.url), 'utf8');
const app = readFileSync(new URL('../src/app.js', import.meta.url), 'utf8');
const ui = readFileSync(new URL('../src/ui.js', import.meta.url), 'utf8');
const css = readFileSync(new URL('../src/style.css', import.meta.url), 'utf8');

test('polimento Diniz: nome genérico, capitalização e plural', () => {
  assert.match(app, /user\|usuário\|usuario/);
  assert.doesNotMatch(css, /\.month-heading span\{[^}]*capitalize/);
  assert.match(admin, /label\.charAt\(0\)\.toUpperCase\(\)/);
  assert.match(admin, /month_completed === 1 \? 'concluído' : 'concluídos'/);
});

test('polimento Diniz: painel preserva rolagem e seções, sumidos fechado, comissão uma vez', () => {
  assert.match(admin, /preservedBefore/);
  assert.match(admin, /data-details-key="away"/);
  assert.doesNotMatch(admin, /<details class="panel" open><summary>Clientes sumidos/);
  assert.equal(admin.split('Percentuais de comissão provisórios').length - 1, 1);
});

test('polimento Diniz: cancelado sem ações e futuro pede confirmação', () => {
  assert.match(admin, /a\.status !== 'cancelled' \? `<button class="button secondary" data-payment/);
  assert.match(admin, /Concluir atendimento futuro\?/);
});

test('polimento Diniz: gasto sem categoria pré-selecionada e vencimento só com conta fixa', () => {
  assert.match(admin, /EXPENSE_CATEGORY_BUTTONS\.includes\(expense\.category\) \? expense\.category : ''/);
  assert.match(admin, /class="due-day" hidden/);
  assert.match(admin, /Escolha a categoria do gasto/);
  assert.match(css, /dialog\{[^}]*overflow-y:auto/);
});

test('polimento Diniz: toast escuro sem bloquear e select não salva no Enter', () => {
  assert.match(css, /body\.panel-dark #toast\{background:#24211c/);
  assert.match(css, /#toast\.visible\{[^}]*pointer-events:none/);
  assert.match(ui, /e\.target\?\.tagName === 'SELECT'/);
  assert.match(app, /for="price-notices"/);
});
