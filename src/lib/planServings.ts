import AsyncStorage from '@react-native-async-storage/async-storage';
import type { MealPlanEntry, RecipeSummary } from '../types';

// Mealie's meal plan has nowhere to keep a serving count, so it is kept on this device.

export type PlannedServings = Record<string, { recipeId: string; servings: number }>;

const KEY = 'mealie_go.plan_servings';

export const baseServings = (recipe?: RecipeSummary): number =>
  recipe?.recipeServings || recipe?.recipeYieldQuantity || 1;

export async function getPlannedServings(): Promise<PlannedServings> {
  try {
    return JSON.parse((await AsyncStorage.getItem(KEY)) ?? '{}') as PlannedServings;
  } catch {
    return {};
  }
}

export async function setPlannedServings(entry: MealPlanEntry, servings: number): Promise<PlannedServings> {
  const all = await getPlannedServings();
  if (entry.recipeId) all[String(entry.id)] = { recipeId: entry.recipeId, servings };
  // Entry ids only grow, so dropping the oldest keeps this from growing for ever.
  const ids = Object.keys(all).sort((a, b) => Number(a) - Number(b));
  ids.slice(0, Math.max(0, ids.length - 500)).forEach(id => delete all[id]);
  await AsyncStorage.setItem(KEY, JSON.stringify(all));
  return all;
}

/** The servings chosen for this entry, if any. */
export function plannedFor(all: PlannedServings, entry: MealPlanEntry): number | undefined {
  const saved = all[String(entry.id)];
  return saved && saved.recipeId === entry.recipeId ? saved.servings : undefined;
}
