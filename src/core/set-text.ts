/**
 * Short text for logged sets, for "last time" lines and the Previous column.
 */
import { parseIsoDate } from './dates';
import { formatWeight, weightInputValue, type WeightUnit } from './units';

type S = { weightKg: number; reps: number };

const num = (kg: number, unit: WeightUnit) => weightInputValue(kg, unit);

/**
 * "80 kg × 8, 8, 7" when every set used the same weight, otherwise "80×8, 80×8, 75×10 kg".
 * Bodyweight sets (0 kg) read "BW × 12".
 */
export function setsText(sets: S[], unit: WeightUnit): string {
  if (!sets.length) return '';
  const same = sets.every((s) => s.weightKg === sets[0].weightKg);
  if (same) {
    const w = sets[0].weightKg === 0 ? 'BW' : formatWeight(sets[0].weightKg, unit);
    return `${w} × ${sets.map((s) => s.reps).join(', ')}`;
  }
  return `${sets.map((s) => `${s.weightKg === 0 ? 'BW' : num(s.weightKg, unit)}×${s.reps}`).join(', ')} ${unit}`;
}

/** One set for the narrow Previous column: "80×8", "BW×12". */
export function setCompact(s: S, unit: WeightUnit): string {
  return `${s.weightKg === 0 ? 'BW' : num(s.weightKg, unit)}×${s.reps}`;
}

/** "Today", "Yesterday", "3 days ago" (under two weeks), otherwise "12 Dec". */
export function daysAgo(date: string, today: string): string {
  const diff = Math.round((parseIsoDate(today).getTime() - parseIsoDate(date).getTime()) / 86_400_000);
  if (diff <= 0) return 'Today';
  if (diff === 1) return 'Yesterday';
  if (diff < 14) return `${diff} days ago`;
  const d = parseIsoDate(date);
  const sameYear = date.slice(0, 4) === today.slice(0, 4);
  return d.toLocaleDateString('en-AU', sameYear ? { day: 'numeric', month: 'short' } : { day: 'numeric', month: 'short', year: 'numeric' });
}

export type Compare = { dir: 'up' | 'down' | 'same'; text: string };

/**
 * This set against the same set last time: heavier (or the same weight for more reps) is up,
 * lighter or fewer reps is down. `text` is the difference: "+2.5 kg", "−1 rep", "Same".
 */
export function compareSet(cur: { weightKg: number | null; reps: number | null }, prev: S | null | undefined, unit: WeightUnit): Compare | null {
  if (!prev || cur.weightKg == null || cur.reps == null) return null;
  const dw = Math.round((cur.weightKg - prev.weightKg) * 1000) / 1000;
  if (Math.abs(dw) > 1e-6) {
    const w = formatWeight(Math.abs(dw), unit);
    return { dir: dw > 0 ? 'up' : 'down', text: `${dw > 0 ? '+' : '−'}${w}` };
  }
  const dr = cur.reps - prev.reps;
  if (dr === 0) return { dir: 'same', text: 'Same' };
  return { dir: dr > 0 ? 'up' : 'down', text: `${dr > 0 ? '+' : '−'}${Math.abs(dr)} rep${Math.abs(dr) === 1 ? '' : 's'}` };
}

/** Volume change against last time as a whole percent ("+4%"), or null when there's nothing to compare. */
export function volumeChange(today: number, last: number): { dir: 'up' | 'down' | 'same'; text: string } | null {
  if (!last || !today) return null;
  const pct = Math.round(((today - last) / last) * 100);
  if (pct === 0) return { dir: 'same', text: 'Same volume' };
  return { dir: pct > 0 ? 'up' : 'down', text: `${pct > 0 ? '+' : '−'}${Math.abs(pct)}%` };
}
