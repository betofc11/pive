import React, { useState, useEffect, useRef } from 'react';
import { StyleSheet, Text, View, Pressable, TextInput, ScrollView, ActivityIndicator, Image } from 'react-native';
import { Alert } from '../lib/alert';
import * as ImagePicker from 'expo-image-picker';
import { Camera, Image as ImageIcon, Plus, Trash2, Bookmark, AlertCircle, Check } from 'lucide-react-native';
import { Modal } from './Modal';
import { analyzeFood, calculateMacrosFromIngredients, LimitReachedError } from '../services/geminiService';
import { limitReachedMessage } from '../lib/limits';
import { useAuth } from '../hooks/useAuth';
import { db, handleFirestoreError, OperationType } from '../firebase';
import { doc, setDoc, collection, getDocs, query } from 'firebase/firestore';
import { formatNum, getLocalDateString, readUriAsBase64, getFormattedDateOnly } from '../lib/utils';
import { createMealThumbnail } from '../lib/thumbnail';
import { Theme } from '../theme';
import { saveMealToHealthKit } from '../services/healthKitService';
import { addMealToDailyLog } from '../services/dailyLogService';
import { useHeaderScroll } from '../../app/(tabs)/_layout';
import { useDailyLog } from '../hooks/useDailyLog';
import { SLOT_REASON_LABELS, slotSourceFromReason, suggestSlotForNewMeal } from '../lib/mealSlots';
import { SlotChips } from './SlotChips';
import { isMealSlot, type MealSlot, type SlotSource } from '../../functions/src/shared/meals/slots';
import { mealMacrosFromIngredients } from '../../functions/src/shared/ingredients';
import { type Macros, roundMacros } from '../../functions/src/shared/macros';
import {
  applyIngredientEdit,
  type EditableIngredient,
  type IngredientField,
  toEditableIngredients,
  toSavedIngredients,
} from '../lib/ingredientEdits';

const formatMacrosLine = (m: Macros) => {
  const r = roundMacros(m);
  return `${r.calories} kcal · P ${r.protein} g · C ${r.carbs} g · G ${r.fats} g`;
};

interface FoodDialogProps {
  isOpen: boolean;
  onClose: () => void;
  /** A saved meal, or a chat proposal: name, ingredients, macros, and optionally slot and saveAsFavorite */
  initialData?: any;
  /** The day to log to; the header's date by default (the chat, outside the tabs, passes its own) */
  date?: string;
  /** After the meal is logged (before onClose) */
  onSaved?: () => void;
}

export const FoodDialog: React.FC<FoodDialogProps> = ({ isOpen, onClose, initialData, date, onSaved }) => {
  const { user, profile } = useAuth();
  const { selectedDate: headerDate } = useHeaderScroll();
  const selectedDate = date ?? headerDate;
  // The day's meals, to suggest the slot: only read while the dialog is open
  const dayLog = useDailyLog(isOpen ? user?.uid : undefined, selectedDate);
  const [selectedImage, setSelectedImage] = useState<{ uri: string; mimeType: string } | null>(null);
  const [description, setDescription] = useState('');
  const [loading, setLoading] = useState(false);
  const [step, setStep] = useState<'upload' | 'edit' | 'saving'>('upload');
  
  const [foodName, setFoodName] = useState('');
  const [ingredients, setIngredients] = useState<EditableIngredient[]>([]);
  // Total of the meal as it came (AI or a saved meal), while its ingredients are untouched.
  // Old saved meals have this total but no macros per ingredient.
  const [macros, setMacros] = useState<Macros | null>(null);
  const [assumptions, setAssumptions] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  // The slot the user said in the description ("mi almuerzo"), and the chip they tapped (null: the suggestion)
  const [mentionedSlot, setMentionedSlot] = useState<MealSlot | null>(null);
  const [slotChoice, setSlotChoice] = useState<MealSlot | null>(null);
  
  const [savedMeals, setSavedMeals] = useState<any[]>([]);
  const [saveAsFavorite, setSaveAsFavorite] = useState(false);

  // The thumbnail takes a couple of seconds on big photos, so it starts as soon as the photo
  // is picked and saving just awaits it. It's optional: on failure the meal is saved without it.
  const thumbnailRef = useRef<{ uri: string; promise: Promise<string> } | null>(null);
  const getThumbnail = (uri: string) => {
    if (thumbnailRef.current?.uri !== uri) {
      thumbnailRef.current = {
        uri,
        promise: createMealThumbnail(uri).catch(err => {
          console.warn('Error creating meal thumbnail:', err);
          return '';
        }),
      };
    }
    return thumbnailRef.current.promise;
  };

  useEffect(() => {
    if (user && isOpen) {
      if (initialData) {
        setFoodName(initialData.name || '');
        setIngredients(toEditableIngredients(initialData.ingredients));
        setMacros(initialData.macros || null);
        setAssumptions([]);
        setMentionedSlot(null);
        setSlotChoice(isMealSlot(initialData.slot) ? initialData.slot : null);
        setStep('edit');
        setSelectedImage(initialData.imageUrl ? { uri: initialData.imageUrl, mimeType: 'image/jpeg' } : null);
        setDescription('');
        setSaveAsFavorite(initialData.saveAsFavorite ?? true);
      } else {
        setStep('upload');
        setFoodName('');
        setIngredients([]);
        setMacros(null);
        setAssumptions([]);
        setMentionedSlot(null);
        setSlotChoice(null);
        setSelectedImage(null);
        setDescription('');
        setSaveAsFavorite(false);
        setError(null);
      }

      const fetchSavedMeals = async () => {
        try {
          const q = query(collection(db, `users/${user.uid}/savedMeals`));
          const snap = await getDocs(q);
          setSavedMeals(snap.docs.map(d => d.data()));
        } catch (err) {
          console.error("Error fetching saved meals", err);
        }
      };
      fetchSavedMeals();
    }
  }, [user, isOpen, initialData]);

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
        const asset = res.assets[0];
        setSelectedImage({
          uri: asset.uri,
          mimeType: asset.mimeType || 'image/jpeg',
        });
        getThumbnail(asset.uri);
      }
    } catch (err) {
      console.error('Error selecting image', err);
      Alert.alert('Error', 'No se pudo seleccionar la imagen.');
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
        const asset = res.assets[0];
        setSelectedImage({
          uri: asset.uri,
          mimeType: asset.mimeType || 'image/jpeg',
        });
        getThumbnail(asset.uri);
      }
    } catch (err) {
      console.error('Error taking photo', err);
      Alert.alert('Error', 'No se pudo tomar la foto.');
    }
  };

  const canAnalyze = Boolean(selectedImage || description.trim());

  const handleAnalyze = async () => {
    if (!canAnalyze) return;
    setLoading(true);
    setError(null);
    try {
      const imageInput = selectedImage
        ? { base64Data: await readUriAsBase64(selectedImage.uri), mimeType: selectedImage.mimeType }
        : {};

      const result = await analyzeFood({ ...imageInput, text: description.trim() || undefined });

      setFoodName(result.name || 'Comida Desconocida');
      setIngredients(toEditableIngredients(result.ingredients));
      setMacros(result.macros || null);
      setAssumptions(result.assumptions || []);
      setMentionedSlot(result.mentionedSlot ?? null);
      setSlotChoice(null);
      setStep('edit');
    } catch (err) {
      if (err instanceof LimitReachedError) {
        const message = limitReachedMessage(err, getLocalDateString());
        setError(message);
        Alert.alert('Límite de análisis', `${message} Mientras tanto, puedes ingresar la comida de forma manual.`);
      } else {
        console.error("Error analyzing food:", err);
        setError("Error al analizar la comida. Intenta de nuevo.");
        Alert.alert('Error', 'La IA no pudo analizar la comida. Ingresa la comida de forma manual.');
      }
    } finally {
      setLoading(false);
    }
  };

  const handleManualEntry = () => {
    setFoodName('');
    setIngredients([]);
    setMacros(null);
    setAssumptions([]);
    setMentionedSlot(null);
    setSlotChoice(null);
    setError(null);
    setStep('edit');
  };

  const handleSelectSavedMeal = (meal: any) => {
    setFoodName(meal.name);
    setIngredients(toEditableIngredients(meal.ingredients));
    setMacros(meal.macros || null);
    setAssumptions([]);
    setMentionedSlot(null);
    setSlotChoice(null);
    setError(null);
    setStep('edit');
  };

  const handleSave = async () => {
    if (!user) return;
    setStep('saving');
    setError(null);
    try {
      let savedIngredients = toSavedIngredients(ingredients);
      // The AI is only needed when some ingredient has no macros and the original total no longer applies
      let finalMacros = mealMacrosFromIngredients(savedIngredients) ?? macros;
      if (!finalMacros) {
        const result = await calculateMacrosFromIngredients(savedIngredients);
        finalMacros = { calories: result.calories, protein: result.protein, carbs: result.carbs, fats: result.fats };
        if (result.ingredients?.length === savedIngredients.length) savedIngredients = result.ingredients;
      }
      finalMacros = roundMacros(finalMacros);

      // The chip the user tapped; otherwise the suggestion again, now that the size is known
      let slot: MealSlot;
      let slotSource: SlotSource;
      if (slotChoice) {
        slot = slotChoice;
        slotSource = slotChoice === slotSuggestion.slot ? slotSourceFromReason(slotSuggestion.reason) : 'user';
      } else {
        const final = suggestSlotForNewMeal({ ...slotInput, calories: finalMacros.calories });
        slot = final.slot;
        slotSource = slotSourceFromReason(final.reason);
      }

      if (saveAsFavorite && foodName.trim()) {
        const mealId = initialData?.id || Date.now().toString();
        await setDoc(doc(db, `users/${user.uid}/savedMeals`, mealId), {
          id: mealId,
          userId: user.uid,
          name: foodName.trim(),
          ingredients: savedIngredients,
          macros: finalMacros
        });
      }

      const imageUrl = selectedImage ? await getThumbnail(selectedImage.uri) : '';

      const newMeal = {
        id: Date.now().toString(),
        name: foodName || 'Comida',
        time: new Date().toISOString(),
        macros: finalMacros,
        imageUrl,
        slot,
        slotSource,
      };

      await addMealToDailyLog(user.uid, selectedDate, newMeal);

      // Sync to HealthKit
      saveMealToHealthKit(foodName || 'Comida', finalMacros).catch(err => {
        console.warn('[HealthKit] Error syncing meal from FoodDialog:', err);
      });

      onSaved?.();
      onClose();
      // Reset state
      setSelectedImage(null);
      setDescription('');
      setStep('upload');
      setIngredients([]);
      setMacros(null);
      setAssumptions([]);
      setMentionedSlot(null);
      setSlotChoice(null);
      setSaveAsFavorite(false);
      setError(null);
    } catch (err: any) {
      console.error("Error saving meal:", err);
      setError("Hubo un error al registrar la comida. Por favor, intenta de nuevo.");
      setStep('edit');
      if (err?.message?.includes('Missing or insufficient permissions') || err?.message?.includes('permission-denied')) {
        handleFirestoreError(err, OperationType.WRITE, `users/${user.uid}/dailyLogs`);
      }
    }
  };

  // Changing a quantity scales that ingredient's macros, without the AI. Any change makes the
  // original total stale: from then on the total is the sum of the ingredients (or the AI, on save).
  const updateIngredient = (index: number, field: IngredientField, value: string) => {
    setIngredients(ingredients.map((ingredient, i) => (i === index ? applyIngredientEdit(ingredient, field, value) : ingredient)));
    setMacros(null);
  };

  const addIngredient = () => {
    setIngredients([...ingredients, { name: '', quantity: 0, unit: 'g' }]);
    setMacros(null);
  };

  const removeIngredient = (index: number) => {
    setIngredients(ingredients.filter((_, i) => i !== index));
    setMacros(null);
  };

  const filledIngredients = ingredients.filter((ingredient) => ingredient.name.trim());
  const knownMacros = mealMacrosFromIngredients(filledIngredients) ?? macros;

  const isToday = selectedDate === getLocalDateString();
  const slotInput = { isToday, dayMeals: dayLog?.meals, profile, mentionedSlot };
  const slotSuggestion = suggestSlotForNewMeal({ ...slotInput, calories: knownMacros?.calories ?? null });
  const selectedSlot = slotChoice ?? slotSuggestion.slot;

  return (
    <Modal isOpen={isOpen} onClose={onClose} title="Registrar Comida">
      {step === 'upload' && (
        <View style={styles.container}>
          {savedMeals.length > 0 && (
            <View style={styles.savedMealsSection}>
              <Text style={styles.sectionTitle}>
                <Bookmark size={14} color={Theme.colors.primary} /> Comidas Guardadas
              </Text>
              <ScrollView 
                horizontal 
                showsHorizontalScrollIndicator={false} 
                contentContainerStyle={styles.savedMealsList}
              >
                {savedMeals.map((meal) => (
                  <Pressable
                    key={meal.id}
                    onPress={() => handleSelectSavedMeal(meal)}
                    style={styles.savedMealCard}
                  >
                    <Text style={styles.savedMealName} numberOfLines={1}>
                      {meal.name}
                    </Text>
                    <Text style={styles.savedMealCals}>
                      {formatNum(meal.macros?.calories || 0)} kcal
                    </Text>
                  </Pressable>
                ))}
              </ScrollView>
            </View>
          )}

          {selectedImage ? (
            <View style={styles.selectedFileBox}>
              <Image source={{ uri: selectedImage.uri }} style={styles.previewImage} />
              <Pressable onPress={() => setSelectedImage(null)}>
                <Text style={styles.changeFileText}>Eliminar imagen</Text>
              </Pressable>
            </View>
          ) : (
            <View style={styles.uploadOptions}>
              <Pressable style={styles.uploadOption} onPress={takePhoto}>
                <Camera size={28} color={Theme.colors.primary} />
                <Text style={styles.optionTitle}>Tomar Foto del Plato</Text>
                <Text style={styles.optionSubtitle}>Cámara</Text>
              </Pressable>

              <Pressable style={styles.uploadOption} onPress={pickImage}>
                <ImageIcon size={28} color={Theme.colors.primary} />
                <Text style={styles.optionTitle}>Seleccionar de Galería</Text>
                <Text style={styles.optionSubtitle}>Fotos</Text>
              </Pressable>
            </View>
          )}

          <View style={styles.formGroup}>
            <Text style={styles.inputLabel}>
              {selectedImage ? 'Agrega una nota (opcional)' : 'O describe lo que comiste'}
            </Text>
            <TextInput
              value={description}
              onChangeText={setDescription}
              style={[styles.formInput, styles.descriptionInput]}
              placeholder={selectedImage ? 'Ej. sin aceite, el pollo eran 200 g' : 'Ej. 2 huevos revueltos y una tostada con aguacate'}
              placeholderTextColor={Theme.colors.onSurfaceVariant}
              multiline
              maxLength={500}
            />
          </View>

          <View style={styles.footerButtons}>
            <Pressable style={styles.manualButton} onPress={handleManualEntry}>
              <Text style={styles.manualButtonText}>Entrada Manual</Text>
            </Pressable>

            <Pressable
              style={[styles.analyzeButton, (!canAnalyze || loading) ? styles.disabledButton : null]}
              disabled={!canAnalyze || loading}
              onPress={handleAnalyze}
            >
              {loading ? (
                <ActivityIndicator color={Theme.colors.onPrimary} />
              ) : (
                <Text style={styles.analyzeButtonText}>Analizar IA</Text>
              )}
            </Pressable>
          </View>
        </View>
      )}

      {step === 'edit' && (
        <View style={styles.container}>
          <Pressable style={styles.backButton} onPress={() => setStep('upload')}>
            <Text style={styles.backButtonText}>← Volver</Text>
          </Pressable>

          {error && (
            <View style={styles.errorBox}>
              <AlertCircle size={16} color={Theme.colors.error} />
              <Text style={styles.errorText}>{error}</Text>
            </View>
          )}

          <View style={styles.formGroup}>
            <Text style={styles.inputLabel}>Nombre del Plato</Text>
            <TextInput
              value={foodName}
              onChangeText={setFoodName}
              style={styles.formInput}
              placeholder="Ej. Ensalada César"
              placeholderTextColor={Theme.colors.onSurfaceVariant}
            />
          </View>

          <View style={styles.ingredientsHeader}>
            <Text style={styles.sectionTitle}>Ingredientes</Text>
            <Pressable style={styles.addButton} onPress={addIngredient}>
              <Plus size={14} color={Theme.colors.primary} />
              <Text style={styles.addButtonText}>Añadir</Text>
            </Pressable>
          </View>

          <View style={styles.ingredientsList}>
            {ingredients.map((ing, idx) => (
              <View key={idx} style={styles.ingredientItem}>
                <View style={styles.ingredientRow}>
                  <TextInput
                    value={ing.name}
                    onChangeText={(val) => updateIngredient(idx, 'name', val)}
                    placeholder="Ingrediente"
                    placeholderTextColor={Theme.colors.onSurfaceVariant}
                    style={styles.ingNameInput}
                  />
                  <TextInput
                    value={ing.quantity > 0 ? ing.quantity.toString() : ''}
                    onChangeText={(val) => updateIngredient(idx, 'quantity', val)}
                    placeholder="Cant."
                    placeholderTextColor={Theme.colors.onSurfaceVariant}
                    keyboardType="numeric"
                    style={styles.ingQtyInput}
                  />
                  <TextInput
                    value={ing.unit}
                    onChangeText={(val) => updateIngredient(idx, 'unit', val)}
                    placeholder="Unid."
                    placeholderTextColor={Theme.colors.onSurfaceVariant}
                    style={styles.ingUnitInput}
                  />
                  <Pressable
                    onPress={() => removeIngredient(idx)}
                    style={styles.deleteButton}
                    hitSlop={8}
                    accessibilityRole="button"
                    accessibilityLabel={`Quitar ${ing.name || 'ingrediente'}`}
                  >
                    <Trash2 size={16} color={Theme.colors.error} />
                  </Pressable>
                </View>
                {ing.macros && (
                  <Text style={styles.ingredientMacros}>{formatMacrosLine(ing.macros)}</Text>
                )}
              </View>
            ))}

            {ingredients.length === 0 && (
              <Text style={styles.emptyIngredients}>Añade ingredientes para calcular los macros.</Text>
            )}
          </View>

          {filledIngredients.length > 0 && (
            <View style={styles.totalBox}>
              <Text style={styles.totalLabel}>Total del plato</Text>
              <Text style={styles.totalValue}>
                {knownMacros ? formatMacrosLine(knownMacros) : 'Se calcula al guardar'}
              </Text>
            </View>
          )}

          <View style={styles.formGroup}>
            <Text style={styles.inputLabel}>¿Qué comida es?</Text>
            <SlotChips value={selectedSlot} onChange={setSlotChoice} />
            <Text style={styles.slotReason}>
              {selectedSlot === slotSuggestion.slot ? SLOT_REASON_LABELS[slotSuggestion.reason] : 'Elegido por ti'}
            </Text>
          </View>

          {assumptions.length > 0 && (
            <View style={styles.assumptionsBox}>
              <Text style={styles.assumptionsTitle}>Lo que Pive asumió</Text>
              {assumptions.map((assumption, i) => (
                <Text key={i} style={styles.assumptionText}>• {assumption}</Text>
              ))}
              <Text style={styles.assumptionsHint}>Si algo no cuadra, corrige el ingrediente o la cantidad.</Text>
            </View>
          )}

          <Pressable 
            style={styles.checkboxContainer}
            onPress={() => setSaveAsFavorite(!saveAsFavorite)}
          >
            <View style={[styles.checkbox, saveAsFavorite ? styles.checkboxChecked : null]}>
              {saveAsFavorite && <Check size={14} color={Theme.colors.onPrimary} />}
            </View>
            <Text style={styles.checkboxLabel}>Guardar en comidas frecuentes</Text>
          </Pressable>

          <View style={[styles.dateInfoBox, selectedDate !== getLocalDateString() ? styles.dateWarningBox : null]}>
            <Text style={styles.dateInfoText}>
              📅 Registrando para: <Text style={{ color: selectedDate !== getLocalDateString() ? '#fbbf24' : Theme.colors.primary, fontFamily: Theme.fonts.bodyBold }}>{getFormattedDateOnly(selectedDate)}{selectedDate !== getLocalDateString() ? ' (Día Pasado)' : ' (Hoy)'}</Text>
            </Text>
          </View>

          <Pressable
            onPress={handleSave}
            disabled={filledIngredients.length === 0 || !foodName}
            style={[styles.saveButton, (filledIngredients.length === 0 || !foodName) ? styles.disabledButton : null]}
          >
            <Text style={styles.saveButtonText}>{knownMacros ? 'Guardar' : 'Calcular Macros y Guardar'}</Text>
          </Pressable>
        </View>
      )}

      {step === 'saving' && (
        <View style={styles.savingContainer}>
          <ActivityIndicator size="large" color={Theme.colors.primary} />
          <Text style={styles.savingText}>{knownMacros ? 'Guardando...' : 'Calculando macros y guardando...'}</Text>
        </View>
      )}
    </Modal>
  );
};

const styles = StyleSheet.create({
  container: {
    gap: 16,
    paddingVertical: 4,
  },
  savedMealsSection: {
    gap: 8,
  },
  sectionTitle: {
    fontFamily: Theme.fonts.label,
    fontSize: 14,
    color: Theme.colors.onSurfaceVariant,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  savedMealsList: {
    gap: 10,
    paddingRight: 16,
  },
  savedMealCard: {
    backgroundColor: Theme.colors.surfaceContainerHigh,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: Theme.colors.border,
    padding: 12,
    width: 130,
  },
  savedMealName: {
    fontFamily: Theme.fonts.bodyBold,
    fontSize: 13,
    color: Theme.colors.onSurface,
  },
  savedMealCals: {
    fontFamily: Theme.fonts.label,
    fontSize: 11,
    color: Theme.colors.onSurfaceVariant,
    marginTop: 4,
  },
  selectedFileBox: {
    backgroundColor: Theme.colors.surfaceContainerHigh,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: Theme.colors.border,
    padding: 16,
    alignItems: 'center',
    gap: 12,
  },
  previewImage: {
    width: '100%',
    height: 180,
    borderRadius: 12,
  },
  changeFileText: {
    fontFamily: Theme.fonts.label,
    fontSize: 12,
    color: Theme.colors.error,
  },
  uploadOptions: {
    gap: 8,
  },
  uploadOption: {
    backgroundColor: Theme.colors.surfaceContainerHigh,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: Theme.colors.border,
    paddingVertical: 20,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  optionTitle: {
    fontFamily: Theme.fonts.label,
    fontSize: 15,
    color: Theme.colors.onSurface,
  },
  optionSubtitle: {
    fontFamily: Theme.fonts.body,
    fontSize: 11,
    color: Theme.colors.onSurfaceVariant,
  },
  footerButtons: {
    flexDirection: 'row',
    gap: 12,
    marginTop: 8,
  },
  manualButton: {
    flex: 1,
    backgroundColor: Theme.colors.surfaceContainerHigh,
    borderWidth: 1,
    borderColor: Theme.colors.border,
    paddingVertical: 14,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  manualButtonText: {
    fontFamily: Theme.fonts.bodyBold,
    fontSize: 14,
    color: Theme.colors.onSurface,
  },
  analyzeButton: {
    flex: 1,
    backgroundColor: Theme.colors.primary,
    paddingVertical: 14,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  analyzeButtonText: {
    fontFamily: Theme.fonts.bodyBold,
    fontSize: 14,
    color: Theme.colors.onPrimary,
  },
  disabledButton: {
    opacity: 0.5,
  },
  backButton: {
    alignSelf: 'flex-start',
    marginBottom: 4,
  },
  backButtonText: {
    fontFamily: Theme.fonts.label,
    fontSize: 13,
    color: Theme.colors.primary,
  },
  errorBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: Theme.colors.errorContainer,
    borderRadius: 10,
    padding: 12,
  },
  errorText: {
    fontFamily: Theme.fonts.body,
    fontSize: 13,
    color: Theme.colors.onError,
    flex: 1,
  },
  formGroup: {
    gap: 6,
  },
  inputLabel: {
    fontFamily: Theme.fonts.label,
    fontSize: 13,
    color: Theme.colors.onSurfaceVariant,
  },
  formInput: {
    fontFamily: Theme.fonts.body,
    fontSize: 15,
    color: Theme.colors.onSurface,
    backgroundColor: Theme.colors.surfaceContainerHigh,
    borderWidth: 1,
    borderColor: Theme.colors.border,
    borderRadius: 12,
    paddingHorizontal: 16,
    paddingVertical: 12,
  },
  descriptionInput: {
    minHeight: 72,
    textAlignVertical: 'top',
  },
  ingredientsHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 8,
  },
  addButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  addButtonText: {
    fontFamily: Theme.fonts.bodyBold,
    fontSize: 13,
    color: Theme.colors.primary,
  },
  ingredientsList: {
    gap: 8,
  },
  ingredientItem: {
    backgroundColor: Theme.colors.surfaceContainerHigh,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: Theme.colors.border,
    gap: 2,
  },
  ingredientRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  ingredientMacros: {
    fontFamily: Theme.fonts.label,
    fontSize: 11,
    color: Theme.colors.onSurfaceVariant,
    paddingBottom: 2,
  },
  totalBox: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 4,
  },
  totalLabel: {
    fontFamily: Theme.fonts.label,
    fontSize: 13,
    color: Theme.colors.onSurfaceVariant,
  },
  totalValue: {
    fontFamily: Theme.fonts.bodyBold,
    fontSize: 13,
    color: Theme.colors.primary,
    flexShrink: 1,
    textAlign: 'right',
  },
  slotReason: {
    fontFamily: Theme.fonts.body,
    fontSize: 11,
    color: Theme.colors.onSurfaceVariant,
  },
  assumptionsBox: {
    backgroundColor: Theme.colors.surfaceContainerHigh,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: Theme.colors.border,
    padding: 12,
    gap: 4,
  },
  assumptionsTitle: {
    fontFamily: Theme.fonts.label,
    fontSize: 13,
    color: Theme.colors.onSurface,
  },
  assumptionText: {
    fontFamily: Theme.fonts.body,
    fontSize: 13,
    color: Theme.colors.onSurfaceVariant,
  },
  assumptionsHint: {
    fontFamily: Theme.fonts.body,
    fontSize: 11,
    color: Theme.colors.onSurfaceVariant,
    marginTop: 4,
  },
  ingNameInput: {
    flex: 1.5,
    minWidth: 0,
    fontFamily: Theme.fonts.body,
    fontSize: 13,
    color: Theme.colors.onSurface,
    paddingVertical: 4,
  },
  ingQtyInput: {
    flex: 0.6,
    minWidth: 0,
    fontFamily: Theme.fonts.body,
    fontSize: 13,
    color: Theme.colors.onSurface,
    backgroundColor: Theme.colors.surfaceContainer,
    borderWidth: 1,
    borderColor: Theme.colors.border,
    borderRadius: 8,
    textAlign: 'center',
    paddingVertical: 4,
  },
  ingUnitInput: {
    flex: 0.6,
    minWidth: 0,
    fontFamily: Theme.fonts.body,
    fontSize: 13,
    color: Theme.colors.onSurface,
    backgroundColor: Theme.colors.surfaceContainer,
    borderWidth: 1,
    borderColor: Theme.colors.border,
    borderRadius: 8,
    textAlign: 'center',
    paddingVertical: 4,
  },
  deleteButton: {
    padding: 6,
  },
  emptyIngredients: {
    fontFamily: Theme.fonts.body,
    fontSize: 13,
    color: Theme.colors.onSurfaceVariant,
    textAlign: 'center',
    paddingVertical: 16,
  },
  checkboxContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: Theme.colors.surfaceContainerHigh,
    padding: 14,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: Theme.colors.border,
    marginTop: 8,
  },
  checkbox: {
    width: 20,
    height: 20,
    borderRadius: 6,
    borderWidth: 2,
    borderColor: Theme.colors.outlineVariant,
    alignItems: 'center',
    justifyContent: 'center',
  },
  checkboxChecked: {
    backgroundColor: Theme.colors.primary,
    borderColor: Theme.colors.primary,
  },
  checkboxLabel: {
    fontFamily: Theme.fonts.body,
    fontSize: 13,
    color: Theme.colors.onSurface,
  },
  dateInfoBox: {
    backgroundColor: Theme.colors.surfaceContainerHigh,
    borderRadius: 12,
    padding: 12,
    borderWidth: 1,
    borderColor: Theme.colors.border,
    alignItems: 'center',
    marginTop: 8,
  },
  dateWarningBox: {
    backgroundColor: 'rgba(217, 119, 6, 0.15)', // warm amber opacity
    borderColor: '#fbbf24',
  },
  dateInfoText: {
    fontFamily: Theme.fonts.body,
    fontSize: 13,
    color: Theme.colors.onSurface,
  },
  saveButton: {
    backgroundColor: Theme.colors.primary,
    paddingVertical: 14,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 12,
  },
  saveButtonText: {
    fontFamily: Theme.fonts.bodyBold,
    fontSize: 15,
    color: Theme.colors.onPrimary,
  },
  savingContainer: {
    paddingVertical: 48,
    alignItems: 'center',
    gap: 16,
  },
  savingText: {
    fontFamily: Theme.fonts.bodyBold,
    fontSize: 16,
    color: Theme.colors.onSurface,
  },
});
