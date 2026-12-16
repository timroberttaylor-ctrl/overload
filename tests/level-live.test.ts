import { describe, expect, it } from 'vitest';

import { liveSessionXp, sessionXp } from '@/db/repositories/leveling';
import { addExerciseToSession, finishSession, getSessionDetail, logSet, startQuickSession } from '@/db/repositories/sessions';
import { createTestDb } from './helpers';

const T0 = Date.UTC(2026, 11, 14, 20, 0);

describe('Level Up: live quest during a workout', () => {
  it('shows nothing earned until a set is logged, then exactly what the summary will award', async () => {
    const { db } = await createTestDb();
    const s = startQuickSession(db, { date: '2026-12-15', now: T0 });
    addExerciseToSession(db, s.id, 'bench_press');
    const empty = liveSessionXp(db, s.id, '2026-12-15')!;
    expect(empty).toMatchObject({ xp: 0, setsDone: 0, setsPlanned: 3, level: 1 });

    const sets = getSessionDetail(db, s.id)!.groups[0].sets;
    logSet(db, sets[0].id, { weightKg: 80, reps: 8 }, T0 + 60_000);
    const partial = liveSessionXp(db, s.id, '2026-12-15')!;
    expect(partial.setsDone).toBe(1);
    expect(partial.parts[0].label).toMatch(/partial/);

    logSet(db, sets[1].id, { weightKg: 80, reps: 8 }, T0 + 120_000);
    logSet(db, sets[2].id, { weightKg: 80, reps: 8 }, T0 + 180_000);
    const live = liveSessionXp(db, s.id, '2026-12-15')!;
    expect(live.parts[0].label).toBe('Workout complete');
    expect(live.progressAfter).toBeGreaterThan(live.progressBefore);

    finishSession(db, s.id, T0 + 3_600_000);
    expect(sessionXp(db, s.id)!.xp).toBe(live.xp);
    expect(liveSessionXp(db, s.id)).toBeNull(); // finished: no live quest
  });
});
