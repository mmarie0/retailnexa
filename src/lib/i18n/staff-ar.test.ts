import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import { AR } from './ar';
import { makeT, tn, weekdayName } from './config';
import { plainT } from './testing';
import { PAY_METHOD_LABEL, TAX_TYPE_LABEL, payLineError } from '../staff/payroll';

const STAFF_PAGES = [
  'src/app/app/staff/page.tsx', 'src/app/app/staff/week-fields.tsx', 'src/app/app/staff/schedule/page.tsx', 'src/app/app/staff/payroll/page.tsx',
  'src/app/app/staff/stubs/page.tsx', 'src/app/app/staff/stubs/[id]/page.tsx', 'src/app/app/staff/labor/page.tsx',
];

/** #221 batch 10: Staff pages. */
describe('Arabic: Staff', () => {
  it('paystubs: pay methods and labels chosen in code have Arabic', () => {
    const keys = [...Object.values(PAY_METHOD_LABEL), 'Hide employer taxes', 'Show employer taxes', 'All', 'Paystubs', 'Employee', 'Voided'];
    expect(keys.filter((k) => !(k in AR))).toEqual([]);
  });
  it('employees and payroll: tax types and messages built in code have Arabic', () => {
    const keys = [...Object.values(TAX_TYPE_LABEL), 'Check {v0}: hours 0 to 400, overtime no more than hours, bonus 0 to 10,000 dollars.', 'an employee',
      '{v0}: enter start and end times.', 'Added {v0}.', 'Last week had no changes from the regular schedule, so this week follows it too.',
      'Lunch paid', 'Lunch unpaid', 'overtime off', 'overtime after {v0} hrs at {v1}×', 'paid every week from {v0}', 'paid every 2 weeks from {v0}',
      'Copied {n} shift from last week.', 'Pay run saved for {n} employee. Open Paystubs to print them.', '1 employee', '1 person'];
    expect(keys.filter((k) => !(k in AR))).toEqual([]);
  });
  it('the pay-line error is Arabic with an Arabic page, and unchanged in English', () => {
    expect(payLineError('Ana')).toBe('Check Ana: hours 0 to 400, overtime no more than hours, bonus 0 to 10,000 dollars.');
    expect(payLineError('')).toContain('Check an employee:');
    expect(payLineError('Ana', plainT(makeT(AR)))).toMatch(/^راجع Ana:/);
    expect(payLineError('', plainT(makeT(AR)))).toContain('أحد الموظفين');
  });
  it('counts on Staff pages use Arabic plurals', () => {
    const t = plainT(makeT(AR));
    expect(tn(t, 'ar', 2, '1 employee', '{n} employees')).toBe('موظفان');
    expect(tn(t, 'ar', 5, '1 person', '{n} people')).toBe('5 أشخاص');
    expect(tn(t, 'ar', 12, 'Copied {n} shift from last week.', 'Copied {n} shifts from last week.')).toBe('تم نسخ 12 وردية من الأسبوع الماضي.');
    expect(tn(makeT(null), 'en', 1, '1 employee', '{n} employees')).toBe('1 employee');
  });
  it('weekday names follow the page language, Sunday first', () => {
    expect(weekdayName('en-US', 0)).toBe('Sunday');
    expect(weekdayName('en-US', 6, 'short')).toBe('Sat');
    expect(weekdayName('ar-u-nu-latn', 0)).toBe('الأحد');
    expect(weekdayName('ar-u-nu-latn', 5)).toBe('الجمعة');
  });
  it('Staff pages build no English dates or weekday names in code', () => {
    for (const f of STAFF_PAGES) {
      const src = fs.readFileSync(f, 'utf8');
      expect(src, f).not.toMatch(/toLocaleDateString\('en-US'/);
      expect(src, f).not.toMatch(/\bWEEKDAYS\b|'Su', 'Mo'/);
    }
  });
  it('the paystub list link does not use the status word “Open” (مفتوح)', () => {
    expect(fs.readFileSync('src/app/app/staff/stubs/page.tsx', 'utf8')).not.toMatch(/t\('Open'\)/);
  });
});
