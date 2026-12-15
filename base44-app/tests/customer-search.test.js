import test from 'node:test';
import assert from 'node:assert/strict';
import { filterCustomers } from '../src/customer-search.js';
import { serviceIcon } from '../src/ui.js';

const customers = [
  { id: '1', name: 'João Silva', email: 'joao@example.test', phone: '+5535998796701' },
  { id: '2', name: 'Pedro Santos', email: 'pedro@example.test', phone: '+5535997646263' },
  { id: '3', name: 'Ana Beatriz', email: 'ana@example.test', phone: '+5511988881234' }
];

test('busca vazia mostra todos', () => {
  assert.equal(filterCustomers(customers, '').length, 3);
  assert.equal(filterCustomers(customers, '   ').length, 3);
});

test('busca por nome ignora acento e caixa', () => {
  assert.deepEqual(filterCustomers(customers, 'joao').map(c => c.id), ['1']);
  assert.deepEqual(filterCustomers(customers, 'BEATRIZ').map(c => c.id), ['3']);
});

test('busca por telefone usa só dígitos', () => {
  assert.deepEqual(filterCustomers(customers, '99879').map(c => c.id), ['1']);
  assert.deepEqual(filterCustomers(customers, '(35) 99764').map(c => c.id), ['2']);
});

test('busca por e-mail e sem resultado', () => {
  assert.deepEqual(filterCustomers(customers, 'pedro@').map(c => c.id), ['2']);
  assert.equal(filterCustomers(customers, 'xyz').length, 0);
});

test('ícone do serviço inferido pelo nome', () => {
  assert.equal(serviceIcon('Corte'), 'scissors');
  assert.equal(serviceIcon('Corte + barba'), 'scissors');
  assert.equal(serviceIcon('Barba'), 'razor');
  assert.equal(serviceIcon('Pezinho'), 'pole');
  assert.equal(serviceIcon('Serviço novo'), 'scissors');
});
