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
