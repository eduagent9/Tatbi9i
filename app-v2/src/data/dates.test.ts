import {describe,expect,it} from 'vitest';
import {localBusinessDate} from './dates';

describe('local business date',()=>{
 it('formats a device-local calendar date without converting it to UTC',()=>{
  expect(localBusinessDate(new Date(2026,11,17,0,30,0))).toBe('2026-12-17');
 });
 it('rejects invalid date input',()=>{
  expect(()=>localBusinessDate('not-a-date')).toThrow(RangeError);
 });
});
