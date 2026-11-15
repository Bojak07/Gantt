import test from 'node:test';
import assert from 'node:assert/strict';
import { CURRENCY_CODES, formatMoney, formatMoneyCompact } from '../src/utils/formatters.js';

const RATES = { USD: 1, SEK: 10.5, EUR: 0.88 };
// Kurs 1 för alla valutor isolerar kompaktformatet från omräkningen
const UNIT = { USD: 1, SEK: 1, EUR: 1 };
const sv = (n) => n.toLocaleString('sv-SE');

test('CURRENCY_CODES är USD/SEK/EUR med USD först (basvaluta)', () => {
  assert.deepEqual(CURRENCY_CODES, ['USD', 'SEK', 'EUR']);
});

test('formatMoney: tusentalsavgränsare + ISO-kod efter talet', () => {
  assert.equal(formatMoney(1500, 'USD', RATES), `${sv(1500)} USD`);
  assert.equal(formatMoney(1500, 'SEK', RATES), `${sv(15750)} SEK`);
  assert.equal(formatMoney(1050000, 'EUR', RATES), `${sv(924000)} EUR`);
  assert.equal(formatMoney(0, 'USD', RATES), '0 USD');
});

test('formatMoneyCompact: mkr/tkr för SEK (användarens exempel)', () => {
  assert.equal(formatMoneyCompact(1000000, 'SEK', UNIT), '1 mkr');
  assert.equal(formatMoneyCompact(1050000, 'SEK', UNIT), '1,1 mkr');
  assert.equal(formatMoneyCompact(1500, 'SEK', UNIT), '1,5 tkr');
  assert.equal(formatMoneyCompact(68880000, 'SEK', UNIT), '68,9 mkr');
  assert.equal(formatMoneyCompact(999, 'SEK', UNIT), '999');
});

test('formatMoneyCompact: m$/t$ för USD och m€/t€ för EUR', () => {
  assert.equal(formatMoneyCompact(1000000, 'USD', UNIT), '1 m$');
  assert.equal(formatMoneyCompact(1500, 'USD', UNIT), '1,5 t$');
  assert.equal(formatMoneyCompact(1000000, 'EUR', UNIT), '1 m€');
  assert.equal(formatMoneyCompact(1500, 'EUR', UNIT), '1,5 t€');
});

test('formatMoneyCompact: omräknar från USD med kurs innan kompaktformat', () => {
  // 100 000 USD * 10.5 = 1 050 000 SEK → "1,1 mkr"
  assert.equal(formatMoneyCompact(100000, 'SEK', RATES), '1,1 mkr');
  // Portföljsumman 6 560 000 USD * 10.5 = 68 880 000 SEK → "68,9 mkr"
  assert.equal(formatMoneyCompact(6560000, 'SEK', RATES), '68,9 mkr');
});
