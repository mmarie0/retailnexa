import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import { AR } from './ar';
import { TILES } from '../dashboard/overview';

/** #221 batch 14: Customize Overview. */
describe('Arabic: Customize Overview', () => {
  it('every box name and note, and every customize message, has Arabic', () => {
    const src = fs.readFileSync('src/app/app/customize/actions.ts', 'utf8');
    const msgs = [...src.matchAll(/(?:fail|ok)\('([^']+)'/g)].map((m) => m[1]);
    expect(msgs.length).toBeGreaterThanOrEqual(3);
    const keys = [...TILES.flatMap((x) => [x.name, x.note]), ...msgs];
    expect(keys.filter((k) => !(k in AR))).toEqual([]);
  });
});
