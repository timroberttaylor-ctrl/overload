/**
 * Keeps the phone from locking while mounted (the workout player, when the setting is on).
 * Loaded lazily and guarded: a build without the native module simply does nothing.
 */
import { useEffect } from 'react';

const TAG = 'ovrld-workout';

type KeepAwake = typeof import('expo-keep-awake');
let mod: KeepAwake | null | undefined;

function load(): KeepAwake | null {
  if (mod !== undefined) return mod;
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    mod = require('expo-keep-awake') as KeepAwake;
  } catch {
    mod = null;
  }
  return mod;
}

export function KeepScreenOn() {
  useEffect(() => {
    const m = load();
    if (!m) return;
    m.activateKeepAwakeAsync(TAG).catch(() => {});
    return () => {
      m.deactivateKeepAwake(TAG).catch(() => {});
    };
  }, []);
  return null;
}
