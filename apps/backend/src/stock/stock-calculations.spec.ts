import { describe, expect, it } from 'vitest';
import { availableStock, effectiveMinimum, minimumTopUp, stockStatus } from './stock-calculations.js';

describe('stock calculations',()=>{
 it('classifies gross 12 reserved 4 as low stock',()=>{
  expect(availableStock('12','4').toString()).toBe('8');
  expect(stockStatus('8','10')).toBe('LOW_STOCK');
 });
 it('classifies reserved stock as out of stock',()=>{
  expect(availableStock('5','5').toString()).toBe('0');
  expect(stockStatus('0','10')).toBe('OUT_OF_STOCK');
 });
 it('classifies at minimum',()=>{
  expect(stockStatus('10','10')).toBe('AT_MINIMUM');
 });
 it('handles no inventory and NULL maximum with minimum top-up',()=>{
  expect(stockStatus('0','10')).toBe('OUT_OF_STOCK');
  expect(minimumTopUp('2','10').toString()).toBe('8');
 });
 it('preserves decimal precision',()=>{
  expect(availableStock('12.125','4.125').toString()).toBe('8');
  expect(minimumTopUp('2.125','10.000').toString()).toBe('7.875');
 });

 it('uses product minimum first and global minimum as fallback',()=>{
  expect(effectiveMinimum('12.500','10').toString()).toBe('12.5');
  expect(effectiveMinimum(null,'10').toString()).toBe('10');
  expect(effectiveMinimum(undefined,'10').toString()).toBe('10');
 });
});
