import type { RecipeFood, ShoppingListItem } from '../types';

// Lines such as "2 tablespoons butter" are plain text with no food, so Mealie gives them no category.
// This finds the category of the food the line ends in. It only affects how the list is shown;
// nothing is written to the server.

/** The words that name the thing: no brackets, nothing after a comma or "or", no amounts. */
function headPhrase(note: string): string {
  return ' ' + note.toLowerCase()
    .replace(/\([^)]*\)/g, ' ')
    .split(/,|;| or | - /)[0]
    .replace(/[^\p{L}\p{M}\s'-]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function forms(food: RecipeFood): string[] {
  const names = [food.name, food.pluralName, ...(food.aliases ?? []).map(a => a.name)]
    .filter((n): n is string => !!n && n.trim().length > 1)
    .map(n => n.trim().toLowerCase());
  return names.flatMap(n => [n, `${n}s`, `${n}es`]);
}

/** Food name (any form) to category id, for the foods that have one. */
export function buildFoodIndex(foods: RecipeFood[]): Map<string, string> {
  const index = new Map<string, string>();
  for (const food of foods) {
    if (!food.labelId) continue;
    for (const form of forms(food)) if (!index.has(form)) index.set(form, food.labelId);
  }
  return index;
}

/**
 * The category for a text-only line, or undefined. The food has to be what the line ends with
 * ("tart apples" is apples, "lime juice" is not limes), and the longest such name wins.
 */
export function categoryFromText(note: string, index: Map<string, string>): string | undefined {
  const words = headPhrase(note).trim().split(' ');
  for (let start = 0; start < words.length; start++) {
    const found = index.get(words.slice(start).join(' '));
    if (found) return found;
  }
  return undefined;
}

/** Each item with the category it should be listed under. */
export function withCategories(items: ShoppingListItem[], index: Map<string, string>): ShoppingListItem[] {
  return items.map(item => {
    if (item.labelId) return item;
    const labelId = item.food?.labelId
      ?? (item.food ? undefined : categoryFromText(item.note || item.display || '', index));
    return labelId ? { ...item, labelId } : item;
  });
}
