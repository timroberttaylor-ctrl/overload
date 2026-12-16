import { describe, expect, it } from 'vitest';

import { compareSet, daysAgo, setCompact, setsText, volumeChange } from '@/core/set-text';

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

describe('set comparison', () => {
  it('compares weight first, then reps', () => {
    expect(compareSet({ weightKg: 82.5, reps: 6 }, { weightKg: 80, reps: 8 }, 'kg')).toEqual({ dir: 'up', text: '+2.5 kg' });
    expect(compareSet({ weightKg: 75, reps: 10 }, { weightKg: 80, reps: 8 }, 'kg')).toEqual({ dir: 'down', text: '−5 kg' });
    expect(compareSet({ weightKg: 80, reps: 9 }, { weightKg: 80, reps: 8 }, 'kg')).toEqual({ dir: 'up', text: '+1 rep' });
    expect(compareSet({ weightKg: 80, reps: 6 }, { weightKg: 80, reps: 8 }, 'kg')).toEqual({ dir: 'down', text: '−2 reps' });
    expect(compareSet({ weightKg: 80, reps: 8 }, { weightKg: 80, reps: 8 }, 'kg')?.dir).toBe('same');
    expect(compareSet({ weightKg: null, reps: 8 }, { weightKg: 80, reps: 8 }, 'kg')).toBeNull();
    expect(compareSet({ weightKg: 80, reps: 8 }, null, 'kg')).toBeNull();
  });
  it('gives volume change as a percent', () => {
    expect(volumeChange(1040, 1000)).toEqual({ dir: 'up', text: '+4%' });
    expect(volumeChange(900, 1000)).toEqual({ dir: 'down', text: '−10%' });
    expect(volumeChange(1000, 0)).toBeNull();
  });
});
