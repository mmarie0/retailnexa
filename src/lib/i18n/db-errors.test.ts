import { describe, expect, it } from 'vitest';
import { friendlyError } from '@/lib/actions';
import { AR } from './ar';

// Messages raised in SQL are shown through friendlyError(), which capitalizes them and adds a period.
// Their Arabic must be keyed on that shown form, or the Arabic never appears.
describe('Arabic for database error messages', () => {
  it.each([
    'this form was already used for another payout; refresh the page and try again',
    'only checks and cash can have their deposit undone',
    'this payment is already deposited; undo the deposit first',
  ])('%s', (raw) => {
    const shown = friendlyError({ message: raw });
    expect(shown).not.toBe('Something went wrong. Please try again.');
    expect(AR[shown]).toBeTruthy();
  });
});
