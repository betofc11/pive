import React, { useState, useEffect, useMemo } from 'react';
import { StyleSheet, Text, View, ScrollView, Pressable, ActivityIndicator } from 'react-native';
import { Alert } from '../../src/lib/alert';
import * as Haptics from 'expo-haptics';
import { router, useLocalSearchParams } from 'expo-router';
import { Upload, AlertCircle, Sparkles, Footprints } from 'lucide-react-native';
import { analyzeWorkoutPlan, LimitReachedError } from '../../src/services/geminiService';
import { limitReachedMessage } from '../../src/lib/limits';
import { finishWorkoutSession, saveWorkoutPlan, setBlockDone, startWorkoutSession, toggleExerciseDone } from '../../src/services/workoutService';
import { useAuth } from '../../src/hooks/useAuth';
import { usePersonalRecords } from '../../src/hooks/usePersonalRecords';
import { useWorkoutFiles } from '../../src/hooks/useWorkoutFiles';
import { handleFirestoreError, OperationType } from '../../src/firebase';
import { Theme } from '../../src/theme';
import { useHeaderScroll } from './_layout';
import { WorkoutDayV2 } from '../../src/types';
import type { RunResult } from '../../functions/src/shared/workouts/types';
import { normalizeActiveSession, normalizeWorkoutDays, sessionHasProgress } from '../../functions/src/shared/workouts/types';
import { getLocalDateString, readUriAsBase64 } from '../../src/lib/utils';
import { ActiveWorkout, ActiveWorkoutSkeleton } from '../../src/components/coach/ActiveWorkout';
import { WorkoutPlanUpload } from '../../src/components/coach/WorkoutPlanUpload';
import { WorkoutPlanDays } from '../../src/components/coach/WorkoutPlanDays';
import { RoutineGenerator } from '../../src/components/coach/RoutineGenerator';
import { ManualRunDialog } from '../../src/components/coach/ManualRunDialog';
import { DEFAULT_ROUTINE_FORM, ROUTINE_PARAM_KEYS, routineFormFromParams, type RoutineForm } from '../../src/lib/routineForm';

export default function CoachScreen() {
  const { user, profile, loading: authLoading } = useAuth();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // The generator's form when it's open (prefilled from the chat later), null when closed
  const [generatorForm, setGeneratorForm] = useState<RoutineForm | null>(null);
  const [manualRunOpen, setManualRunOpen] = useState(false);
  const { setScrolled, setGlobalLoading, setGlobalLoadingMessage } = useHeaderScroll();

  // Personal records (PRs) in real time, shown on each exercise of the active workout
  const personalRecords = usePersonalRecords(user?.uid);
  const { files, pickDocument, pickImages, takePhoto, removeFile, clearFiles } = useWorkoutFiles(setError);

  // The chat's "Abrir el generador" lands here with the suggested form in the params (routineSuggestionParams)
  const params = useLocalSearchParams<Record<string, string>>();
  useEffect(() => {
    if (!params.generate) return;
    setGeneratorForm(routineFormFromParams(params));
    router.setParams(Object.fromEntries(ROUTINE_PARAM_KEYS.map((key) => [key, undefined])));
  }, [params]);

  // Reset scroll status when navigating away
  useEffect(() => {
    return () => setScrolled(false);
  }, [setScrolled]);

  const currentPlan = profile?.workoutPlan;
  // Plans and sessions saved before phase 4 have `exercises`: the adapters read them as one strength block
  const planDays = useMemo(() => normalizeWorkoutDays(currentPlan?.days), [currentPlan?.days]);
  const storedSession = profile?.activeWorkoutSession;
  const activeSession = useMemo(() => (storedSession ? normalizeActiveSession(storedSession) : null), [storedSession]);

  const handleUploadAll = async () => {
    if (!user || files.length === 0) return;
    setLoading(true);
    setGlobalLoading(true);
    setGlobalLoadingMessage('Analizando rutina con Pive AI...');
    setError(null);

    try {
      const filesBase64 = await Promise.all(
        files.map(async (file) => {
          const base64Data = await readUriAsBase64(file.uri);
          return {
            base64Data,
            mimeType: file.mimeType
          };
        })
      );

      const analysis = await analyzeWorkoutPlan({
        files: filesBase64
      });

      if (analysis && analysis.days) {
        await saveWorkoutPlan(user.uid, analysis);
        clearFiles();
        Alert.alert('¡Rutina Extraída!', 'Tu rutina de entrenamiento ha sido analizada y guardada con éxito.');
      } else {
        throw new Error('El análisis no devolvió datos estructurados de rutinas.');
      }
    } catch (err: any) {
      if (err instanceof LimitReachedError) {
        const message = limitReachedMessage(err, getLocalDateString());
        setError(message);
        Alert.alert('Límite de análisis', message);
      } else {
        console.error('Error analyzing workout document:', err);
        setError('Error al analizar los archivos. Intenta de nuevo.');
        Alert.alert('Análisis fallido', 'No pudimos estructurar la rutina. Intenta de nuevo.');
      }
    } finally {
      setLoading(false);
      setGlobalLoading(false);
    }
  };

  const handleStartWorkout = async (day: WorkoutDayV2) => {
    if (!user) return;
    try {
      await startWorkoutSession(user.uid, day);
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    } catch (err) {
      console.error('Error starting workout:', err);
      handleFirestoreError(err, OperationType.UPDATE, `users/${user.uid}/activeWorkoutSession`);
    }
  };

  const handleToggleExercise = async (blockIndex: number, exerciseIndex: number) => {
    if (!user || !activeSession) return;
    try {
      await toggleExerciseDone(user.uid, activeSession, blockIndex, exerciseIndex);
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    } catch (err) {
      console.error('Error toggling exercise:', err);
    }
  };

  // Errors go back to the card, which shows them
  const handleSetBlockDone = async (blockIndex: number, done: boolean, result?: RunResult) => {
    if (!user || !activeSession) return;
    await setBlockDone(user.uid, activeSession, blockIndex, done, result);
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
  };

  const handleFinishWorkout = () => {
    if (!user || !activeSession) return;
    // A session with nothing checked off isn't saved to the history (e.g. one started by mistake)
    const anyDone = sessionHasProgress(activeSession);
    Alert.alert(
      'Terminar Entrenamiento',
      anyDone
        ? '¿Estás seguro de que deseas finalizar la rutina de hoy?'
        : 'No marcaste nada, así que no se guardará en tu historial. ¿Terminar de todos modos?',
      [
        { text: 'Cancelar', style: 'cancel' },
        {
          text: 'Terminar',
          style: 'destructive',
          onPress: async () => {
            try {
              const saved = await finishWorkoutSession(user.uid, activeSession);
              if (saved) {
                Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
                Alert.alert('¡Excelente Trabajo!', 'Tu entrenamiento ha sido guardado. ¡Sigue así!');
              }
            } catch (err) {
              console.error('Error finishing workout session:', err);
              Alert.alert('No se pudo terminar', 'Tu entrenamiento sigue activo. Intenta de nuevo.');
            }
          }
        }
      ]
    );
  };

  // 0. SKELETON LOADING VIEW (While fetching user profile/active session from Firestore)
  if (authLoading) {
    return <ActiveWorkoutSkeleton />;
  }

  // 1. ACTIVE WORKOUT VIEW
  if (activeSession) {
    return (
      <ActiveWorkout
        session={activeSession}
        personalRecords={personalRecords}
        userId={user?.uid}
        onToggleExercise={handleToggleExercise}
        onSetBlockDone={handleSetBlockDone}
        onFinish={handleFinishWorkout}
      />
    );
  }

  // 2. DASHBOARD / ACCORDION / ONBOARDING VIEW
  return (
    <View style={styles.container}>
      <ScrollView
        style={styles.container}
        contentContainerStyle={styles.contentContainer}
        showsVerticalScrollIndicator={false}
        onScroll={(e) => {
          const offsetY = e.nativeEvent.contentOffset.y;
          setScrolled(offsetY > 10);
        }}
        scrollEventThrottle={16}
      >
        <View style={styles.header}>
          <View style={styles.headerText}>
            <Text style={styles.title}>Tus <Text style={styles.highlightText}>Rutinas</Text></Text>
            <Text style={styles.subtitle}>Estructura tu entrenamiento con Pive AI.</Text>
          </View>

          {currentPlan && !generatorForm && (
            <View style={styles.headerButtons}>
              <Pressable
                style={styles.reUploadBtn}
                onPress={() => setGeneratorForm(DEFAULT_ROUTINE_FORM)}
                accessibilityRole="button"
                accessibilityLabel="Generar rutina con Pive"
              >
                <Sparkles size={20} color={Theme.colors.primary} />
              </Pressable>
              <Pressable style={styles.reUploadBtn} onPress={pickDocument} accessibilityRole="button" accessibilityLabel="Subir otra rutina">
                {loading ? <ActivityIndicator size="small" color={Theme.colors.primary} /> : <Upload size={20} color={Theme.colors.primary} />}
              </Pressable>
            </View>
          )}
        </View>

        {error && (
          <View style={styles.errorBox}>
            <AlertCircle size={20} color={Theme.colors.error} />
            <Text style={styles.errorText}>{error}</Text>
          </View>
        )}

        {generatorForm && user && (
          <RoutineGenerator
            uid={user.uid}
            initialForm={generatorForm}
            hasPlan={!!currentPlan}
            onClose={() => setGeneratorForm(null)}
            onSaved={() => setGeneratorForm(null)}
          />
        )}

        {/* No plan yet: generate one, or upload the one you have */}
        {!currentPlan && !generatorForm && files.length === 0 && !loading && (
          <Pressable
            style={styles.generateCard}
            onPress={() => setGeneratorForm(DEFAULT_ROUTINE_FORM)}
            accessibilityRole="button"
            accessibilityLabel="Generar rutina con Pive"
          >
            <Sparkles size={24} color={Theme.colors.primary} />
            <View style={styles.generateCardText}>
              <Text style={styles.generateTitle}>Generar rutina</Text>
              <Text style={styles.generateSubtitle}>Fuerza, carrera y movilidad, según tu objetivo y tu tiempo</Text>
            </View>
          </Pressable>
        )}

        {/* Upload files setup (If no plan exists, or showing files selected) */}
        {!generatorForm && (!currentPlan || files.length > 0) && !loading && (
          <WorkoutPlanUpload
            files={files}
            loading={loading}
            showInstructions={!currentPlan && files.length === 0}
            onPickDocument={pickDocument}
            onPickImages={pickImages}
            onTakePhoto={takePhoto}
            onRemoveFile={removeFile}
            onSubmit={handleUploadAll}
          />
        )}

        {currentPlan && files.length === 0 && !generatorForm && (
          <WorkoutPlanDays plan={currentPlan} days={planDays} onStartWorkout={handleStartWorkout} />
        )}

        {!generatorForm && files.length === 0 && !loading && (
          <Pressable
            style={styles.manualRunBtn}
            onPress={() => setManualRunOpen(true)}
            accessibilityRole="button"
            accessibilityLabel="Registrar actividad suelta"
          >
            <Footprints size={18} color={Theme.colors.secondary} />
            <Text style={styles.manualRunText}>Registrar actividad suelta</Text>
          </Pressable>
        )}
      </ScrollView>

      {user && <ManualRunDialog uid={user.uid} isOpen={manualRunOpen} onClose={() => setManualRunOpen(false)} />}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: Theme.colors.background,
  },
  contentContainer: {
    paddingHorizontal: 24,
    paddingTop: 16,
    paddingBottom: 100, // tab bar buffer
    gap: 24,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  title: {
    fontFamily: Theme.fonts.headline,
    fontSize: 28,
    color: Theme.colors.onSurface,
  },
  highlightText: {
    color: Theme.colors.primary,
  },
  subtitle: {
    fontFamily: Theme.fonts.bodyBold,
    fontSize: 14,
    color: Theme.colors.onSurfaceVariant,
    marginTop: 4,
  },
  manualRunBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    minHeight: 48,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: Theme.colors.secondary + '55',
    backgroundColor: Theme.colors.surfaceContainer,
  },
  manualRunText: {
    fontFamily: Theme.fonts.bodyBold,
    fontSize: 14,
    color: Theme.colors.secondary,
  },
  headerText: {
    flex: 1,
    marginRight: 12,
  },
  headerButtons: {
    flexDirection: 'row',
    gap: 8,
  },
  generateCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 16,
    backgroundColor: Theme.colors.surfaceContainer,
    borderRadius: 24,
    borderWidth: 1,
    borderColor: Theme.colors.primary + '33',
    padding: 20,
    minHeight: 44,
  },
  generateCardText: {
    flex: 1,
    gap: 4,
  },
  generateTitle: {
    fontFamily: Theme.fonts.headline,
    fontSize: 16,
    color: Theme.colors.onSurface,
  },
  generateSubtitle: {
    fontFamily: Theme.fonts.body,
    fontSize: 13,
    color: Theme.colors.onSurfaceVariant,
  },
  reUploadBtn: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: Theme.colors.surfaceContainerHigh,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: Theme.colors.border,
  },
  errorBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: Theme.colors.errorContainer,
    borderRadius: 16,
    padding: 16,
  },
  errorText: {
    fontFamily: Theme.fonts.body,
    fontSize: 14,
    color: Theme.colors.onError,
    flex: 1,
  },
});
