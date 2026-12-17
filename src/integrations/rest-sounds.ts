/**
 * Rest-timer sounds: "beep, beep, BEEP".
 *
 * The players live for the whole app run instead of inside the rest bar. The GO beep plays at
 * the very moment the rest ends, which is also when the rest bar closes; a player owned by the
 * bar (useAudioPlayer) is released as the bar unmounts, so the GO beep was cut to silence and
 * only the two count-in beeps were heard. Module-level players (createAudioPlayer) aren't tied
 * to any screen, so the last beep always plays out.
 *
 * One player per beep, so "beep, beep" never waits on a rewind between them (see beep()).
 */
import { createAudioPlayer, type AudioPlayer } from 'expo-audio';

const TICK = require('../../assets/sounds/rest-tick.wav');
const GO = require('../../assets/sounds/rest-done.wav');

let players: { tick2: AudioPlayer; tick1: AudioPlayer; go: AudioPlayer } | null = null;

function get() {
  if (!players) {
    try {
      players = { tick2: createAudioPlayer(TICK), tick1: createAudioPlayer(TICK), go: createAudioPlayer(GO) };
    } catch {
      return null; // sound is a nicety; never break the timer over it
    }
  }
  return players;
}

/** Load the sounds ahead of time (call when a rest starts) so the first beep isn't late. */
export function preloadRestSounds() {
  get();
}

/**
 * Play a sound from its start. A player that has already played sits at its end, and its
 * rewind (seekTo) is asynchronous: calling play() before it completes plays silence. So a
 * fresh player plays straight away, and a used one rewinds first.
 */
function beep(p: AudioPlayer) {
  try {
    if (p.currentTime > 0) {
      p.seekTo(0)
        .then(() => p.play())
        .catch(() => {});
    } else {
      p.play();
    }
  } catch {
    // ignore
  }
}

/** Count-in beep for 2 or 1 seconds left. */
export function playCountIn(secondsLeft: number) {
  const p = get();
  if (p) beep(secondsLeft === 2 ? p.tick2 : p.tick1);
}

/** The louder, longer GO beep at 0. */
export function playGo() {
  const p = get();
  if (p) beep(p.go);
}
