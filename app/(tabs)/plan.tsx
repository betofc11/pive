import React, { useState, useEffect } from 'react';
import { StyleSheet, Text, View, ScrollView, Pressable, ActivityIndicator } from 'react-native';
import { Alert } from '../../src/lib/alert';
import * as DocumentPicker from 'expo-document-picker';
import * as ImagePicker from 'expo-image-picker';
import { Upload, Camera, Image as ImageIcon, ChevronDown, ChevronUp, Plus, CheckCircle2, AlertCircle } from 'lucide-react-native';
import { analyzeNutritionPlan, calculateMacrosFromIngredients, LimitReachedError } from '../../src/services/geminiService';
import { limitReachedMessage } from '../../src/lib/limits';
import { useAuth } from '../../src/hooks/useAuth';
import { doc, setDoc } from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../../src/firebase';
import { formatNum, getLocalDateString, readUriAsBase64 } from '../../src/lib/utils';
import { Meal, NutritionalPlan, PlanMealOption } from '../../src/types';
import { mealMacrosFromIngredients } from '../../functions/src/shared/ingredients';
import { roundMacros } from '../../functions/src/shared/macros';
import { SavedMealsSection } from '../../src/components/SavedMealsSection';
import { FoodDialog } from '../../src/components/FoodDialog';
import { Theme } from '../../src/theme';
import { useHeaderScroll } from './_layout';
import { saveMealToHealthKit } from '../../src/services/healthKitService';
import { addMealToDailyLog } from '../../src/services/dailyLogService';
import { clearDayStructure } from '../../src/services/profileService';
import { applyPlanRestrictions } from '../../src/services/memoryService';
import { useDailyLog } from '../../src/hooks/useDailyLog';
import { slotSourceFromReason, suggestSlotForNewMeal } from '../../src/lib/mealSlots';
import { categorySlot } from '../../functions/src/shared/meals/plan';
import type { PlannedSlot } from '../../functions/src/shared/meals/slots';

export default function PlanScreen() {
  const { user, profile } = useAuth();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { setScrolled, setGlobalLoading, setGlobalLoadingMessage, selectedDate } = useHeaderScroll();

  // Reset scroll status when navigating away
  useEffect(() => {
    return () => setScrolled(false);
  }, [setScrolled]);
  const [expandedMeal, setExpandedMeal] = useState<string | null>(null);
  const [expandedOptions, setExpandedOptions] = useState<Record<string, boolean>>({});
  const [isSummaryExpanded, setIsSummaryExpanded] = useState(false);
  const [loggingMeal, setLoggingMeal] = useState<string | null>(null);
  const [editingMeal, setEditingMeal] = useState<any | null>(null);
  const [isFoodDialogOpen, setIsFoodDialogOpen] = useState(false);
  // The day's meals, to suggest the slot of a saved meal
  const dayLog = useDailyLog(user?.uid, selectedDate);

  const currentPlan = profile?.nutritionalPlan;

  const pickDocument = async () => {
    try {
      const res = await DocumentPicker.getDocumentAsync({
        type: ['application/pdf', 'text/plain', 'image/*'],
        copyToCacheDirectory: true,
      });

      if (!res.canceled && res.assets && res.assets.length > 0) {
        const asset = res.assets[0];
        let mimeType = asset.mimeType;
        if (!mimeType || mimeType === 'application/octet-stream') {
          const extension = asset.name ? asset.name.split('.').pop()?.toLowerCase() : '';
          if (extension === 'pdf') {
            mimeType = 'application/pdf';
          } else if (extension === 'txt') {
            mimeType = 'text/plain';
          } else if (['jpg', 'jpeg', 'png', 'webp'].includes(extension || '')) {
            mimeType = `image/${extension === 'jpg' ? 'jpeg' : extension}`;
          }
        }
        handleUpload(asset.uri, mimeType || 'application/octet-stream');
      }
    } catch (err) {
      console.error('Error picking document', err);
      setError('No se pudo seleccionar el archivo.');
    }
  };

  const pickImage = async () => {
    try {
      const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!permission.granted) {
        Alert.alert('Permiso Denegado', 'Se necesita acceso a la galería.');
        return;
      }

      const res = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        quality: 0.8,
      });

      if (!res.canceled && res.assets && res.assets.length > 0) {
        handleUpload(res.assets[0].uri, res.assets[0].mimeType || 'image/jpeg');
      }
    } catch (err) {
      console.error('Error picking image', err);
      setError('No se pudo seleccionar la imagen.');
    }
  };

  const takePhoto = async () => {
    try {
      const permission = await ImagePicker.requestCameraPermissionsAsync();
      if (!permission.granted) {
        Alert.alert('Permiso Denegado', 'Se necesita acceso a la cámara.');
        return;
      }

      const res = await ImagePicker.launchCameraAsync({
        quality: 0.8,
      });

      if (!res.canceled && res.assets && res.assets.length > 0) {
        handleUpload(res.assets[0].uri, res.assets[0].mimeType || 'image/jpeg');
      }
    } catch (err) {
      console.error('Error taking photo', err);
      setError('No se pudo tomar la foto.');
    }
  };

  const handleUpload = async (uri: string, mimeType: string) => {
    if (!user) return;
    setLoading(true);
    setGlobalLoading(true);
    setGlobalLoadingMessage('Analizando plan nutricional con Pive AI...');
    setError(null);

    try {
      const base64Data = await readUriAsBase64(uri);

      const analysis = await analyzeNutritionPlan({
        base64Data,
        mimeType,
      });

      if (analysis.protein && analysis.carbs && analysis.fats) {
        const { protein, carbs, fats } = analysis;
        // A plan without a calorie goal gets it from its macros
        const calories = analysis.calories || Math.round(protein * 4 + carbs * 4 + fats * 9);
        const nutritionalPlan: NutritionalPlan = {
          name: analysis.name || 'Plan Extraído',
          calories,
          protein,
          carbs,
          fats,
          advice: analysis.advice || '',
          meals: analysis.meals || [],
          exchanges: analysis.exchanges || [],
          restrictions: analysis.restrictions || [],
          extractedAt: Date.now()
        };
        if (analysis.equivalences?.length) nutritionalPlan.equivalences = analysis.equivalences;

        await setDoc(doc(db, 'users', user.uid), {
          macroGoals: { protein, carbs, fats, calories },
          nutritionalPlan
        }, { merge: true });

        // The plan's restrictions replace the old plan's in Pive's memory. Not critical: the plan is already saved
        applyPlanRestrictions(user.uid, nutritionalPlan.restrictions ?? []).catch((err) =>
          console.warn('[Memory] Could not save the plan restrictions:', err),
        );

        if (profile?.dayStructure) {
          // The customized slots win over the plan's: ask whether to keep them
          const uid = user.uid;
          Alert.alert(
            '¡Plan Extraído!',
            'Tu plan se guardó. Tienes tus tiempos de comida personalizados: ¿quieres usar los tiempos de tu nuevo plan?',
            [
              { text: 'Mantener los míos', style: 'cancel' },
              {
                text: 'Usar los del plan',
                onPress: () => {
                  clearDayStructure(uid).catch(err => handleFirestoreError(err, OperationType.UPDATE, `users/${uid}`));
                },
              },
            ]
          );
        } else {
          Alert.alert('¡Plan Extraído!', 'Tu plan nutricional ha sido analizado y guardado con éxito.');
        }
      } else {
        throw new Error('El análisis no devolvió datos estructurados de macros.');
      }
    } catch (err: any) {
      if (err instanceof LimitReachedError) {
        const message = limitReachedMessage(err, getLocalDateString());
        setError(message);
        Alert.alert('Límite de análisis', message);
      } else {
        console.error('Error analyzing document:', err);
        setError('Error al analizar el archivo. Intenta con otra imagen o PDF.');
        Alert.alert('Análisis fallido', 'No pudimos estructurar el plan. Intenta de nuevo.');
      }
    } finally {
      setLoading(false);
      setGlobalLoading(false);
    }
  };

  // `planSlot`: the slot of the plan category; null for a saved meal, which gets the suggestion by time and size
  const handleRegisterMeal = async (categoryType: string, option: PlanMealOption, planSlot: PlannedSlot | null) => {
    if (!user) return;
    const mealKey = `${categoryType}-${option.title}`;
    setLoggingMeal(mealKey);
    try {
      // Plans and saved meals carry their macros since phase 0; the AI is only for older ones
      let macros = option.macros ?? mealMacrosFromIngredients(option.ingredients ?? []);
      if (!macros) {
        macros = roundMacros(await calculateMacrosFromIngredients(option.ingredients ?? []));
      }

      const suggestion = suggestSlotForNewMeal({
        isToday: selectedDate === getLocalDateString(),
        calories: macros?.calories ?? null,
        dayMeals: dayLog?.meals,
        profile,
        planSlot,
      });

      const newMeal: Meal = {
        id: Date.now().toString(),
        name: option.title,
        time: new Date().toISOString(),
        macros: {
          protein: macros?.protein || 0,
          carbs: macros?.carbs || 0,
          fats: macros?.fats || 0,
          calories: macros?.calories || 0
        },
        slot: suggestion.slot,
        slotSource: slotSourceFromReason(suggestion.reason),
      };

      await addMealToDailyLog(user.uid, selectedDate, newMeal);

      // Sync to HealthKit
      saveMealToHealthKit(newMeal.name, newMeal.macros).catch(err => {
        console.warn('[HealthKit] Error syncing meal from plan.tsx:', err);
      });

      setLoggingMeal(`${mealKey}-success`);
      setTimeout(() => setLoggingMeal(null), 2000);
    } catch (err: any) {
      console.error("Error registering meal:", err);
      setError("Hubo un error al registrar la comida. Por favor, intenta de nuevo.");
      setLoggingMeal(null);
      if (err?.message?.includes('Missing or insufficient permissions') || err?.message?.includes('permission-denied')) {
        handleFirestoreError(err, OperationType.WRITE, `users/${user.uid}/dailyLogs`);
      }
    }
  };

  const toggleOption = (optionKey: string) => {
    setExpandedOptions(prev => ({
      ...prev,
      [optionKey]: !prev[optionKey]
    }));
  };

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
        <View style={{ flex: 1, marginRight: 16 }}>
          <Text style={styles.title}>Tu <Text style={styles.highlightText}>Plan</Text></Text>
          <Text style={styles.subtitle}>Nutrición estructurada con Pive AI.</Text>
        </View>
        
        {currentPlan && (
          <Pressable style={styles.reUploadBtn} onPress={pickDocument}>
            {loading ? <ActivityIndicator size="small" color={Theme.colors.primary} /> : <Upload size={20} color={Theme.colors.primary} />}
          </Pressable>
        )}
      </View>

      {error && (
        <View style={styles.errorBox}>
          <AlertCircle size={20} color={Theme.colors.error} />
          <Text style={styles.errorText}>{error}</Text>
        </View>
      )}



      {!currentPlan && !loading && (
        <View style={styles.onboardingCard}>
          <View style={styles.uploadOptions}>
            <Pressable style={styles.uploadOption} onPress={pickDocument}>
              <Upload size={32} color={Theme.colors.primary} />
              <Text style={styles.optionTitle}>Subir Plan Nutricional</Text>
              <Text style={styles.optionSubtitle}>PDF o Documento de texto</Text>
            </Pressable>

            <View style={styles.row}>
              <Pressable style={[styles.uploadOption, styles.halfOption]} onPress={pickImage}>
                <ImageIcon size={24} color={Theme.colors.primary} />
                <Text style={styles.optionTitleSmall}>Galería</Text>
              </Pressable>

              <Pressable style={[styles.uploadOption, styles.halfOption]} onPress={takePhoto}>
                <Camera size={24} color={Theme.colors.primary} />
                <Text style={styles.optionTitleSmall}>Cámara</Text>
              </Pressable>
            </View>
          </View>
          
          <View style={styles.instructionsSection}>
            <Text style={styles.instructionsTitle}>¿Cómo funciona?</Text>
            <View style={styles.instructionStep}>
              <View style={styles.stepNum}><Text style={styles.stepNumText}>1</Text></View>
              <Text style={styles.stepText}>Sube la foto o el PDF del plan que te dio tu nutriólogo.</Text>
            </View>
            <View style={styles.instructionStep}>
              <View style={styles.stepNum}><Text style={styles.stepNumText}>2</Text></View>
              <Text style={styles.stepText}>Pive extraerá automáticamente los macronutrientes y las comidas.</Text>
            </View>
            <View style={styles.instructionStep}>
              <View style={styles.stepNum}><Text style={styles.stepNumText}>3</Text></View>
              <Text style={styles.stepText}>Tus metas diarias se configurarán y podrás registrar comidas con un solo toque.</Text>
            </View>
          </View>
        </View>
      )}

      {currentPlan && (
        <View style={styles.planContent}>
          {/* Plan Summary Card */}
          <View style={styles.summaryCard}>
            <Pressable
              onPress={() => setIsSummaryExpanded(!isSummaryExpanded)}
              style={styles.summaryHeaderPressable}
            >
              <View style={styles.summaryTitleRow}>
                <CheckCircle2 size={18} color={Theme.colors.primary} />
                <Text style={styles.summaryTitle}>Plan actual</Text>
                {!isSummaryExpanded && (
                  <Text style={styles.summaryHeaderCalories}>
                    • {formatNum(currentPlan.calories)} kcal
                  </Text>
                )}
              </View>
              {isSummaryExpanded ? (
                <ChevronUp size={20} color={Theme.colors.primary} />
              ) : (
                <ChevronDown size={20} color={Theme.colors.onSurfaceVariant} />
              )}
            </Pressable>

            {isSummaryExpanded && (
              <View style={styles.summaryDetailsExpanded}>
                <View style={styles.summaryDateRow}>
                  <Text style={styles.summaryDateLabel}>Extraído el:</Text>
                  <Text style={styles.summaryDate}>
                    {new Date(currentPlan.extractedAt).toLocaleDateString('es-ES', { day: 'numeric', month: 'short' })}
                  </Text>
                </View>

                <View style={styles.summaryStatsRow}>
                  <View style={styles.summaryStatItem}>
                    <Text style={styles.statLabel}>Calorías</Text>
                    <Text style={styles.statValue}>{formatNum(currentPlan.calories)} kcal</Text>
                  </View>
                  
                  <View style={styles.summaryMacrosGrid}>
                    <View style={[styles.macroItem, { borderBottomColor: Theme.colors.tertiary }]}>
                      <Text style={styles.macroLabel}>Prot</Text>
                      <Text style={styles.macroValue}>{formatNum(currentPlan.protein)}g</Text>
                    </View>
                    <View style={[styles.macroItem, { borderBottomColor: Theme.colors.secondary }]}>
                      <Text style={styles.macroLabel}>Carb</Text>
                      <Text style={styles.macroValue}>{formatNum(currentPlan.carbs)}g</Text>
                    </View>
                    <View style={[styles.macroItem, { borderBottomColor: Theme.colors.primary }]}>
                      <Text style={styles.macroLabel}>Grasa</Text>
                      <Text style={styles.macroValue}>{formatNum(currentPlan.fats)}g</Text>
                    </View>
                  </View>
                </View>

                {currentPlan.advice ? (
                  <View style={styles.summaryAdvice}>
                    <Text style={styles.adviceText}>{`"${currentPlan.advice}"`}</Text>
                  </View>
                ) : null}

                {currentPlan.exchanges && currentPlan.exchanges.length > 0 ? (
                  <View style={styles.exchangesSection}>
                    <Text style={styles.exchangesTitle}>PORCIONES DE INTERCAMBIO DIARIAS</Text>
                    <View style={styles.exchangesGrid}>
                      {currentPlan.exchanges.map((ex: any, i: number) => (
                        <View key={i} style={styles.exchangeItem}>
                          <Text style={styles.exchangeQty}>{ex.qty}</Text>
                          <Text style={styles.exchangeName}>{ex.name}</Text>
                        </View>
                      ))}
                    </View>
                  </View>
                ) : null}
              </View>
            )}
          </View>

          {/* Meals Categories Accordion */}
          {currentPlan.meals && currentPlan.meals.length > 0 && (
            <View style={styles.mealCategoriesSection}>
              <Text style={styles.sectionHeading}>Opciones de Comida</Text>
              {currentPlan.meals.map((category: any, idx: number) => {
                const isCatExpanded = expandedMeal === category.type;
                return (
                  <View key={idx} style={styles.categoryCard}>
                    <Pressable
                      onPress={() => setExpandedMeal(isCatExpanded ? null : category.type)}
                      style={styles.categoryHeader}
                    >
                      <Text style={styles.categoryTitle}>{category.type}</Text>
                      {isCatExpanded ? <ChevronUp size={20} color={Theme.colors.primary} /> : <ChevronDown size={20} color={Theme.colors.onSurfaceVariant} />}
                    </Pressable>

                    {isCatExpanded && (
                      <View style={styles.categoryOptionsList}>
                        {category.options.map((option: any, optIdx: number) => {
                          const optionKey = `${category.type}-${optIdx}`;
                          const isOptExpanded = expandedOptions[optionKey];
                          const isLogging = loggingMeal === `${category.type}-${option.title}`;
                          const isSuccess = loggingMeal === `${category.type}-${option.title}-success`;

                          return (
                            <View key={optIdx} style={styles.optionCard}>
                              <View style={styles.optionHeader}>
                                <Pressable
                                  onPress={() => toggleOption(optionKey)}
                                  style={styles.optionHeaderLeft}
                                >
                                  <View style={styles.optionNum}>
                                    <Text style={styles.optionNumText}>{optIdx + 1}</Text>
                                  </View>
                                  <Text style={styles.optionTitleText} numberOfLines={2}>
                                    {option.title}
                                  </Text>
                                  {isOptExpanded ? <ChevronUp size={16} color={Theme.colors.onSurfaceVariant} /> : <ChevronDown size={16} color={Theme.colors.onSurfaceVariant} />}
                                </Pressable>

                                <Pressable
                                  onPress={() => handleRegisterMeal(category.type, option, categorySlot(category))}
                                  disabled={isLogging || isSuccess}
                                  style={[
                                    styles.optionAddBtn,
                                    isSuccess ? styles.optionAddBtnSuccess : null
                                  ]}
                                >
                                  {isLogging ? (
                                    <ActivityIndicator size="small" color={Theme.colors.primary} />
                                  ) : isSuccess ? (
                                    <CheckCircle2 size={14} color="#22c55e" />
                                  ) : (
                                    <Plus size={14} color={Theme.colors.primary} />
                                  )}
                                  <Text style={[styles.optionAddBtnText, isSuccess ? styles.optionAddBtnTextSuccess : null]}>
                                    {isLogging ? '...' : isSuccess ? 'Añadido' : 'Log'}
                                  </Text>
                                </Pressable>
                              </View>

                              {isOptExpanded && (
                                <View style={styles.optionDetails}>
                                  <View style={styles.ingredientsBox}>
                                    {option.ingredients.map((ing: any, ingIdx: number) => (
                                      <View key={ingIdx} style={styles.ingredientRow}>
                                        <Text style={styles.ingName}>{ing.name}</Text>
                                        <Text style={styles.ingQty}>{ing.quantity} {ing.unit}</Text>
                                      </View>
                                    ))}
                                  </View>
                                </View>
                              )}
                            </View>
                          );
                        })}
                      </View>
                    )}
                  </View>
                );
              })}
            </View>
          )}
        </View>
      )}

      {/* Saved Meals Frequent List */}
      <SavedMealsSection 
        onRegister={(option) => handleRegisterMeal('Comida Guardada', option, null)}
        onEdit={(meal) => {
          setEditingMeal(meal);
          setIsFoodDialogOpen(true);
        }}
      />

      <FoodDialog 
        isOpen={isFoodDialogOpen}
        onClose={() => {
          setIsFoodDialogOpen(false);
          setEditingMeal(null);
        }}
        initialData={editingMeal}
      />
    </ScrollView>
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
    paddingBottom: 100, // tab bar buffer spacing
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
  loadingBox: {
    backgroundColor: Theme.colors.surfaceContainer,
    borderRadius: 24,
    borderWidth: 1,
    borderColor: Theme.colors.border,
    paddingVertical: 48,
    alignItems: 'center',
    gap: 16,
  },
  loadingText: {
    fontFamily: Theme.fonts.bodyBold,
    fontSize: 15,
    color: Theme.colors.onSurfaceVariant,
  },
  onboardingCard: {
    gap: 24,
  },
  uploadOptions: {
    gap: 10,
  },
  uploadOption: {
    backgroundColor: Theme.colors.surfaceContainerHigh,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: Theme.colors.border,
    paddingVertical: 24,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  row: {
    flexDirection: 'row',
    gap: 10,
  },
  halfOption: {
    flex: 1,
    paddingVertical: 18,
  },
  optionTitle: {
    fontFamily: Theme.fonts.label,
    fontSize: 16,
    color: Theme.colors.onSurface,
  },
  optionTitleSmall: {
    fontFamily: Theme.fonts.label,
    fontSize: 14,
    color: Theme.colors.onSurface,
  },
  optionSubtitle: {
    fontFamily: Theme.fonts.body,
    fontSize: 12,
    color: Theme.colors.onSurfaceVariant,
  },
  instructionsSection: {
    backgroundColor: Theme.colors.surfaceContainer,
    borderRadius: 24,
    borderWidth: 1,
    borderColor: Theme.colors.border,
    padding: 20,
    gap: 16,
  },
  instructionsTitle: {
    fontFamily: Theme.fonts.headline,
    fontSize: 16,
    color: Theme.colors.onSurface,
  },
  instructionStep: {
    flexDirection: 'row',
    gap: 12,
    alignItems: 'center',
  },
  stepNum: {
    width: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: Theme.colors.primary + '1a',
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepNumText: {
    fontFamily: Theme.fonts.label,
    fontSize: 11,
    color: Theme.colors.primary,
  },
  stepText: {
    flex: 1,
    fontFamily: Theme.fonts.body,
    fontSize: 13,
    color: Theme.colors.onSurfaceVariant,
    lineHeight: 18,
  },
  planContent: {
    gap: 20,
  },
  summaryCard: {
    backgroundColor: Theme.colors.surfaceContainer,
    borderRadius: 24,
    borderWidth: 1,
    borderColor: Theme.colors.primary + '33', // 20% primary
    padding: 18,
  },
  summaryHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  summaryHeaderPressable: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  summaryHeaderCalories: {
    fontFamily: Theme.fonts.bodyBold,
    fontSize: 13,
    color: Theme.colors.onSurfaceVariant,
    marginLeft: 6,
  },
  summaryDetailsExpanded: {
    gap: 16,
    marginTop: 16,
  },
  summaryDateRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 4,
  },
  summaryDateLabel: {
    fontFamily: Theme.fonts.label,
    fontSize: 12,
    color: Theme.colors.onSurfaceVariant,
  },
  summaryTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  summaryTitle: {
    fontFamily: Theme.fonts.headline,
    fontSize: 16,
    color: Theme.colors.primary,
  },
  summaryDate: {
    fontFamily: Theme.fonts.label,
    fontSize: 10,
    color: Theme.colors.onSurfaceVariant,
    textTransform: 'uppercase',
  },
  summaryStatsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  summaryStatItem: {
    width: '35%',
    backgroundColor: Theme.colors.surfaceContainerHigh,
    borderRadius: 14,
    padding: 12,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: Theme.colors.border,
  },
  statLabel: {
    fontFamily: Theme.fonts.label,
    fontSize: 9,
    textTransform: 'uppercase',
    color: Theme.colors.onSurfaceVariant,
  },
  statValue: {
    fontFamily: Theme.fonts.headline,
    fontSize: 16,
    color: Theme.colors.primary,
    marginTop: 2,
  },
  summaryMacrosGrid: {
    flex: 1,
    flexDirection: 'row',
    gap: 6,
  },
  macroItem: {
    flex: 1,
    backgroundColor: Theme.colors.surfaceContainerHigh,
    borderRadius: 10,
    paddingVertical: 8,
    alignItems: 'center',
    borderBottomWidth: 2,
  },
  macroLabel: {
    fontFamily: Theme.fonts.label,
    fontSize: 9,
    textTransform: 'uppercase',
    color: Theme.colors.onSurfaceVariant,
  },
  macroValue: {
    fontFamily: Theme.fonts.bodyBold,
    fontSize: 13,
    color: Theme.colors.onSurface,
    marginTop: 2,
  },
  summaryAdvice: {
    backgroundColor: Theme.colors.surfaceContainerHigh,
    borderRadius: 12,
    padding: 12,
  },
  adviceText: {
    fontFamily: Theme.fonts.body,
    fontSize: 12,
    fontStyle: 'italic',
    color: Theme.colors.onSurfaceVariant,
    lineHeight: 18,
  },
  exchangesSection: {
    marginTop: 8,
    borderTopWidth: 1,
    borderTopColor: Theme.colors.border,
    paddingTop: 12,
  },
  exchangesTitle: {
    fontFamily: Theme.fonts.label,
    fontSize: 10,
    color: Theme.colors.onSurfaceVariant,
    marginBottom: 8,
    letterSpacing: 0.5,
  },
  exchangesGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  exchangeItem: {
    backgroundColor: Theme.colors.surfaceContainerHigh,
    borderRadius: 8,
    paddingHorizontal: 8,
    paddingVertical: 5,
    borderWidth: 1,
    borderColor: Theme.colors.border,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  exchangeQty: {
    fontFamily: Theme.fonts.bodyBold,
    fontSize: 12,
    color: Theme.colors.primary,
  },
  exchangeName: {
    fontFamily: Theme.fonts.body,
    fontSize: 11,
    color: Theme.colors.onSurface,
  },
  mealCategoriesSection: {
    gap: 12,
  },
  sectionHeading: {
    fontFamily: Theme.fonts.headline,
    fontSize: 20,
    color: Theme.colors.onSurface,
  },
  categoryCard: {
    backgroundColor: Theme.colors.surfaceContainer,
    borderRadius: 24,
    borderWidth: 1,
    borderColor: Theme.colors.border,
    overflow: 'hidden',
  },
  categoryHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 20,
    paddingVertical: 16,
  },
  categoryTitle: {
    fontFamily: Theme.fonts.bodyBold,
    fontSize: 16,
    color: Theme.colors.onSurface,
  },
  categoryOptionsList: {
    paddingHorizontal: 12,
    paddingBottom: 12,
    gap: 8,
  },
  optionCard: {
    backgroundColor: Theme.colors.surfaceContainerHigh,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: Theme.colors.border,
    overflow: 'hidden',
  },
  optionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: 10,
    gap: 8,
  },
  optionHeaderLeft: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  optionNum: {
    width: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: Theme.colors.primary + '1a',
    alignItems: 'center',
    justifyContent: 'center',
  },
  optionNumText: {
    fontFamily: Theme.fonts.label,
    fontSize: 11,
    color: Theme.colors.primary,
  },
  optionTitleText: {
    flex: 1,
    fontFamily: Theme.fonts.bodyBold,
    fontSize: 13,
    color: Theme.colors.onSurface,
  },
  optionAddBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: Theme.colors.primary + '1a',
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 14,
  },
  optionAddBtnSuccess: {
    backgroundColor: 'rgba(34, 197, 94, 0.1)',
  },
  optionAddBtnText: {
    fontFamily: Theme.fonts.bodyBold,
    fontSize: 11,
    color: Theme.colors.primary,
  },
  optionAddBtnTextSuccess: {
    color: '#22c55e',
  },
  optionDetails: {
    paddingHorizontal: 16,
    paddingBottom: 14,
  },
  ingredientsBox: {
    backgroundColor: Theme.colors.surfaceContainerLow,
    borderRadius: 12,
    padding: 12,
    gap: 6,
  },
  ingredientRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  ingName: {
    fontFamily: Theme.fonts.body,
    fontSize: 12,
    color: Theme.colors.onSurfaceVariant,
  },
  ingQty: {
    fontFamily: Theme.fonts.bodyBold,
    fontSize: 10,
    color: Theme.colors.primary,
    backgroundColor: Theme.colors.primary + '1a',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4,
  },
});
