import { useEffect, useRef, useState } from 'react';
import { Animated, Pressable, View } from 'react-native';

import { LevelColors as L } from '@/constants/level-theme';
import { XP } from '@/core/leveling';
import type { LiveQuest } from '@/db/repositories/leveling';

import { HudText, SystemPanel } from './system-panel';

/**
 * Level Up mode, top of the workout: the quest in progress. Sets cleared, EXP earned so far
 * (exactly what finishing now would give) and the EXP bar with this workout's gain glowing on
 * top. Tap to see where the EXP comes from. Each logged set pops a short "+EXP".
 */
export function QuestTracker({ quest: q, name }: { quest: LiveQuest; name: string }) {
  const [open, setOpen] = useState(false);
  const levelsUp = q.levelAfter > q.level;
  const before = Math.min(1, q.progressBefore);
  const after = Math.min(1, q.progressAfter);

  // "+N EXP" pop whenever the total goes up
  const last = useRef(q.xp);
  const [gain, setGain] = useState<{ key: number; xp: number } | null>(null);
  const [pop] = useState(() => new Animated.Value(0));
  useEffect(() => {
    const d = q.xp - last.current;
    last.current = q.xp;
    if (d <= 0) return;
    setGain((g) => ({ key: (g?.key ?? 0) + 1, xp: d }));
    pop.setValue(0);
    Animated.sequence([Animated.timing(pop, { toValue: 1, duration: 180, useNativeDriver: true }), Animated.delay(900), Animated.timing(pop, { toValue: 2, duration: 300, useNativeDriver: true })]).start();
  }, [q.xp, pop]);

  return (
    <Pressable
      onPress={() => setOpen((o) => !o)}
      accessibilityRole="button"
      accessibilityState={{ expanded: open }}
      accessibilityLabel={`Quest in progress. ${q.setsDone} of ${q.setsPlanned} sets cleared. ${q.xp} EXP so far${levelsUp ? ', levels you up when finished' : ''}. ${open ? 'Hide' : 'Show'} breakdown`}
    >
      <SystemPanel title="Quest in progress" accent={levelsUp ? L.gold : L.frame} style={{ gap: 10, padding: 14 }}>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', gap: 8 }}>
          <HudText size={13} color={L.text} weight="700" style={{ flex: 1 }}>
            {name.toUpperCase()}
          </HudText>
          <HudText size={12} color={L.dim}>
            SETS {q.setsDone}/{q.setsPlanned}
          </HudText>
        </View>

        {/* EXP bar: what you had, plus this workout's gain glowing on top */}
        <View style={{ height: 8, borderRadius: 2, backgroundColor: L.xpTrack, overflow: 'hidden', borderWidth: 1, borderColor: L.panelEdge, flexDirection: 'row' }}>
          <View style={{ width: `${before * 100}%`, backgroundColor: L.xp }} />
          <View style={{ width: `${Math.max(0, after - before) * 100}%`, backgroundColor: levelsUp ? L.gold : L.glow, opacity: 0.95, shadowColor: levelsUp ? L.gold : L.glow, shadowOpacity: 1, shadowRadius: 8, shadowOffset: { width: 0, height: 0 } }} />
        </View>

        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
          <HudText size={11} color={levelsUp ? L.gold : L.dim} weight="700" style={{ flexShrink: 1 }}>
            {levelsUp ? `LV ${q.level} → ${q.levelAfter} ON FINISH` : `LV ${q.level}`}
          </HudText>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            {gain ? (
              <Animated.View
                key={gain.key}
                style={{
                  opacity: pop.interpolate({ inputRange: [0, 1, 2], outputRange: [0, 1, 0] }),
                  transform: [{ translateY: pop.interpolate({ inputRange: [0, 1, 2], outputRange: [6, 0, -8] }) }],
                }}
              >
                <HudText size={12} color={L.gold} weight="700">
                  +{gain.xp}
                </HudText>
              </Animated.View>
            ) : null}
            <HudText size={18} color={L.xp} weight="700">
              {q.xp ? `+${q.xp.toLocaleString()} EXP` : 'LOG A SET TO START'}
            </HudText>
          </View>
        </View>

        {open && q.parts.length ? (
          <View style={{ borderTopWidth: 1, borderTopColor: L.panelEdge, paddingTop: 8, gap: 3 }}>
            {q.parts.map((p, i) => (
              <View key={i} style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 8 }}>
                <HudText size={11} style={{ flex: 1 }}>
                  › {p.label}
                </HudText>
                <HudText size={11} color={L.text}>
                  +{p.xp}
                </HudText>
              </View>
            ))}
            {q.setsDone < q.setsPlanned ? (
              <HudText size={10} color={L.dim}>
                CLEAR EVERY SET FOR THE FULL COMPLETION BONUS (+{XP.completed - XP.partial})
              </HudText>
            ) : null}
          </View>
        ) : null}
      </SystemPanel>
    </Pressable>
  );
}
