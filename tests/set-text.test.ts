import { describe, expect, it } from 'vitest';

import { daysAgo, setCompact, setsText } from '@/core/set-text';

describe('set text', () => {
  it('groups sets at one weight and lists mixed weights in full', () => {
    expect(setsText([{ weightKg: 80, reps: 8 }, { weightKg: 80, reps: 8 }, { weightKg: 80, reps: 7 }], 'kg')).toBe('80 kg × 8, 8, 7');
    expect(setsText([{ weightKg: 80, reps: 8 }, { weightKg: 75, reps: 10 }], 'kg')).toBe('80×8, 75×10 kg');
    expect(setsText([{ weightKg: 0, reps: 12 }], 'kg')).toBe('BW × 12');
    expect(setCompact({ weightKg: 100, reps: 5 }, 'lb')).toBe('220.5×5');
    expect(setCompact({ weightKg: 22.5, reps: 10 }, 'kg')).toBe('22.5×10');
  });
  it('says how long ago', () => {
    expect(daysAgo('2026-12-17', '2026-12-17')).toBe('Today');
    expect(daysAgo('2026-12-16', '2026-12-17')).toBe('Yesterday');
    expect(daysAgo('2026-12-10', '2026-12-17')).toBe('7 days ago');
    expect(daysAgo('2026-11-01', '2026-12-17')).toMatch(/1 Nov/);
  });
});
