import test from 'node:test';
import assert from 'node:assert/strict';
import { maskPhone, formatPhone, phoneDigits } from '../src/phone.js';

test('máscara formata (XX) XXXXX-XXXX progressivamente', () => {
  assert.equal(maskPhone(''), '');
  assert.equal(maskPhone('3'), '(3');
  assert.equal(maskPhone('35'), '(35)');
  assert.equal(maskPhone('359'), '(35) 9');
  assert.equal(maskPhone('3599834'), '(35) 99834-');
  assert.equal(maskPhone('35998796701'), '(35) 99879-6701');
});

test('máscara apaga letras e corta o excesso de dígitos', () => {
  assert.equal(maskPhone('abc35998796701xyz'), '(35) 99879-6701');
  assert.equal(maskPhone('359987875744444'), '(35) 99878-7574');
  assert.equal(phoneDigits('359987875744444').length, 11);
});

test('máscara aceita colar com +55 sem deslocar o DDD', () => {
  assert.equal(maskPhone('+5535998796701'), '(35) 99879-6701');
  assert.equal(maskPhone('+55 (35) 99879-6701'), '(35) 99879-6701');
});

test('exibição do telefone gravado volta ao formato brasileiro', () => {
  assert.equal(formatPhone('+5535998796701'), '(35) 99879-6701');
  assert.equal(formatPhone(''), '');
});
