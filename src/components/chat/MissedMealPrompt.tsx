import React, { useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, ActivityIndicator, Animated, Easing, Platform, Pressable, type StyleProp, StyleSheet, Text, View, type ViewStyle } from 'react-native';
import { ChevronLeft, HelpCircle } from 'lucide-react-native';
import { Theme } from '../../theme';
import type { LoggableOption, UnconfirmedMeal } from '../../lib/chat';

const SLIDE = 24;
const OUT_MS = 160;
const IN_MS = 220;
/** If the day log hasn't moved on to another question by then, the answered one comes back */
const NEXT_WAIT_MS = 1500;

/**
 * "¿Desayunaste?" for a meal whose time passed with nothing logged. Pive doesn't assume it wasn't eaten, and the user
 * answers with taps: "Sí, lo comí" shows the plan's options to log one as it is (or "Otra cosa" for the chat), and
 * "No lo comí" lets the next meal make up for it. With several, they come one at a time, like a queue: the answered
 * one slides out and the next slides in, so it reads as a new question and not as text that changed.
 * On the advice card and the chat.
 */
export function MissedMealPrompt({
  meal,
  options,
  onLogOption,
  onOther,
  onSkipped,
  style,
}: {
  meal: UnconfirmedMeal;
  /** The slot's plan options, for one-tap logging. Empty: "Sí, lo comí" goes to the chat */
  options: LoggableOption[];
  onLogOption: (option: LoggableOption) => Promise<void>;
  /** Ate something not in the plan: tell Pive in the chat */
  onOther: () => void;
  onSkipped: () => Promise<void>;
  /** Spacing from what surrounds it, which depends on where it sits */
  style?: StyleProp<ViewStyle>;
}) {
  const [picking, setPicking] = useState(false);
  const [busy, setBusy] = useState(false);
  // How many the user answered since the card showed up: with what's left, "2 de 3"
  const [answered, setAnswered] = useState(0);
  const reduceMotion = useReduceMotion();
  const opacity = useRef(new Animated.Value(1)).current;
  const shift = useRef(new Animated.Value(0)).current;
  const shownSlot = useRef(meal.slot);
  const comeBack = useRef<ReturnType<typeof setTimeout> | null>(null);

  const animate = (toOpacity: number, toShift: number, duration: number) =>
    new Promise<void>((resolve) => {
      if (reduceMotion) {
        opacity.setValue(1);
        shift.setValue(0);
        resolve();
        return;
      }
      const config = { duration, easing: Easing.out(Easing.quad), useNativeDriver: Platform.OS !== 'web' };
      Animated.parallel([
        Animated.timing(opacity, { toValue: toOpacity, ...config }),
        Animated.timing(shift, { toValue: toShift, ...config }),
      ]).start(() => resolve());
    });

  /** The question slides in from the right */
  const slideIn = () => {
    shift.setValue(reduceMotion ? 0 : SLIDE);
    opacity.setValue(reduceMotion ? 1 : 0);
    return animate(1, 0, IN_MS);
  };

  // A new question
  useEffect(() => {
    if (shownSlot.current === meal.slot) return;
    shownSlot.current = meal.slot;
    if (comeBack.current) clearTimeout(comeBack.current);
    setPicking(false);
    setBusy(false);
    slideIn();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs on a new slot only
  }, [meal.slot]);

  useEffect(() => () => {
    if (comeBack.current) clearTimeout(comeBack.current);
  }, []);

  /** Slides the question out and saves the answer; the next one arrives with the day log. On an error it comes back. */
  const answer = async (save: () => Promise<void>) => {
    if (busy) return;
    setBusy(true);
    const slot = meal.slot;
    await animate(0, -SLIDE, OUT_MS);
    try {
      await save();
      setAnswered((n) => n + 1);
      comeBack.current = setTimeout(() => {
        if (shownSlot.current !== slot) return;
        setBusy(false);
        slideIn();
      }, NEXT_WAIT_MS);
    } catch (error) {
      console.warn('[Pive] Could not save the answer about the meal:', error);
      setBusy(false);
      slideIn();
    }
  };

  const ate = () => {
    if (options.length === 0) onOther();
    else setPicking(true);
  };

  const total = answered + meal.remaining;
  const progress = total > 1 ? `${Math.min(answered + 1, total)} de ${total}` : null;

  return (
    <View style={[styles.box, style]}>
      <Animated.View style={[styles.content, { opacity, transform: [{ translateX: shift }] }]}>
        <View style={styles.row} accessibilityLabel={`${meal.question} No lo veo registrado.${progress ? ` Pregunta ${progress}.` : ''}`}>
          <HelpCircle size={16} color={Theme.colors.onSurfaceVariant} />
          <Text style={styles.text}>
            <Text style={styles.question}>{meal.question}</Text> {picking ? '¿Qué opción de tu plan?' : 'No lo veo registrado.'}
          </Text>
          {progress ? <Text style={styles.progress}>{progress}</Text> : null}
        </View>

        {picking ? (
          <View style={styles.options}>
            {options.map((option) => (
              <Pressable
                key={option.number}
                style={styles.option}
                onPress={() => answer(() => onLogOption(option))}
                disabled={busy}
                accessibilityRole="button"
                accessibilityLabel={`Opción ${option.number}: ${option.title}, ${Math.round(option.macros.calories)} kilocalorías`}
                accessibilityHint="La registra tal cual"
              >
                <Text style={styles.optionNumber}>Opción {option.number}</Text>
                <Text style={styles.optionTitle} numberOfLines={1}>
                  {option.title}
                </Text>
                <Text style={styles.optionKcal}>{Math.round(option.macros.calories)} kcal</Text>
              </Pressable>
            ))}
            <View style={styles.actions}>
              <Pressable style={[styles.button, styles.quiet]} onPress={() => setPicking(false)} disabled={busy} accessibilityRole="button" accessibilityLabel="Volver">
                <ChevronLeft size={16} color={Theme.colors.onSurfaceVariant} />
                <Text style={[styles.buttonText, styles.quietText]}>Volver</Text>
              </Pressable>
              <Pressable style={styles.button} onPress={onOther} disabled={busy} accessibilityRole="button" accessibilityHint="Le cuentas a Pive qué comiste">
                <Text style={styles.buttonText}>Otra cosa</Text>
              </Pressable>
            </View>
          </View>
        ) : (
          <View style={styles.actions}>
            <Pressable
              style={[styles.button, styles.primary]}
              onPress={ate}
              disabled={busy}
              accessibilityRole="button"
              accessibilityHint={options.length > 0 ? 'Eliges qué opción de tu plan comiste' : 'Le cuentas a Pive qué comiste'}
            >
              <Text style={[styles.buttonText, styles.primaryText]}>Sí, lo comí</Text>
            </Pressable>
            <Pressable
              style={styles.button}
              onPress={() => answer(onSkipped)}
              disabled={busy}
              accessibilityRole="button"
              accessibilityHint="Pive lo compensa en tu próxima comida"
            >
              <Text style={styles.buttonText}>No lo comí</Text>
            </Pressable>
          </View>
        )}
      </Animated.View>
      {busy ? (
        <View style={styles.saving} pointerEvents="none">
          <ActivityIndicator size="small" color={Theme.colors.primary} />
        </View>
      ) : null}
    </View>
  );
}

/** The system setting "Reducir movimiento": with it on, questions change without sliding */
function useReduceMotion() {
  const [reduce, setReduce] = useState(false);
  useEffect(() => {
    AccessibilityInfo.isReduceMotionEnabled()
      .then(setReduce)
      .catch(() => {});
    const sub = AccessibilityInfo.addEventListener('reduceMotionChanged', setReduce);
    return () => sub.remove();
  }, []);
  return reduce;
}

const styles = StyleSheet.create({
  box: {
    backgroundColor: Theme.colors.surfaceContainerLow,
    borderColor: Theme.colors.border,
    borderWidth: 1,
    borderRadius: 16,
    padding: 12,
    overflow: 'hidden',
  },
  content: {
    gap: 10,
  },
  row: {
    flexDirection: 'row',
    gap: 8,
    alignItems: 'flex-start',
  },
  text: {
    flex: 1,
    fontFamily: Theme.fonts.body,
    fontSize: 14,
    lineHeight: 19,
    color: Theme.colors.onSurfaceVariant,
  },
  question: {
    fontFamily: Theme.fonts.label,
    color: Theme.colors.onSurface,
  },
  progress: {
    fontFamily: Theme.fonts.label,
    fontSize: 12,
    lineHeight: 19,
    color: Theme.colors.onSurfaceVariant,
  },
  options: {
    gap: 8,
  },
  option: {
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 14,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: Theme.colors.border,
    backgroundColor: Theme.colors.surfaceContainer,
  },
  optionNumber: {
    fontFamily: Theme.fonts.label,
    fontSize: 13,
    color: Theme.colors.primary,
  },
  optionTitle: {
    flex: 1,
    fontFamily: Theme.fonts.body,
    fontSize: 14,
    color: Theme.colors.onSurface,
  },
  optionKcal: {
    fontFamily: Theme.fonts.body,
    fontSize: 12,
    color: Theme.colors.onSurfaceVariant,
  },
  actions: {
    flexDirection: 'row',
    gap: 8,
  },
  button: {
    flex: 1,
    minHeight: 44,
    flexDirection: 'row',
    gap: 4,
    borderRadius: 22,
    borderWidth: 1,
    borderColor: Theme.colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 12,
  },
  primary: {
    backgroundColor: Theme.colors.primary,
  },
  quiet: {
    borderColor: Theme.colors.border,
  },
  buttonText: {
    fontFamily: Theme.fonts.label,
    fontSize: 14,
    color: Theme.colors.primary,
  },
  primaryText: {
    color: Theme.colors.onPrimary,
  },
  quietText: {
    color: Theme.colors.onSurfaceVariant,
  },
  saving: {
    ...StyleSheet.absoluteFillObject,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
