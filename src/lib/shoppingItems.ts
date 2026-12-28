import type { ShoppingListItem } from '../types';
import { scaleFreeformIngredientText } from './unitConversion';

/** The text to show for an item: Mealie's own `display`, else the typed note, else the food name; empty text counts as missing. */
export function itemLabel(item: ShoppingListItem): string | undefined {
  return item.display?.trim() || item.note?.trim() || item.food?.name || undefined;
}

/**
 * How many times over a text-only recipe line is wanted. Mealie scales only parsed quantities, so
 * "2 tbsp butter" added at double stays as typed; its recipe references still say by how much.
 * 1 for anything else.
 */
export function textScale(item: ShoppingListItem): number {
  if (item.food || item.quantity) return 1;
  const total = (item.recipeReferences ?? []).reduce((sum, r) => sum + (r.recipeScale ?? 0), 0);
  return total > 0 ? total : 1;
}

/** `itemLabel`, with a text-only recipe line's amount multiplied. Nothing is written to the server. */
export function shownLabel(item: ShoppingListItem): string | undefined {
  const label = itemLabel(item);
  const scale = textScale(item);
  return label && scale !== 1 ? scaleFreeformIngredientText(label, scale, false) : label;
}

/**
 * What changed on a list after creating or updating items. Mealie 3.x answers `POST` and `PUT`
 * on /api/households/shopping/items with a wrapper (ShoppingListItemsCollectionOut) holding these
 * three arrays, NOT with the item itself; older servers answered with the item.
 */
export interface ShoppingItemChanges {
  createdItems: ShoppingListItem[];
  updatedItems: ShoppingListItem[];
  deletedItems: ShoppingListItem[];
}

const items = (v: unknown): ShoppingListItem[] =>
  Array.isArray(v) ? (v.filter(x => x && typeof x === 'object' && typeof (x as any).id === 'string') as ShoppingListItem[]) : [];

/**
 * Reads either reply shape. A plain item (older servers) counts as `created` after a POST and as
 * `updated` after a PUT, which is what `kind` says. Anything else (an empty or unexpected body)
 * means "no changes reported", so the caller falls back to what it already knows.
 */
export function normalizeItemChanges(response: unknown, kind: 'created' | 'updated'): ShoppingItemChanges {
  const none: ShoppingItemChanges = { createdItems: [], updatedItems: [], deletedItems: [] };
  if (!response || typeof response !== 'object') return none;
  const r = response as Record<string, unknown>;
  if ('createdItems' in r || 'updatedItems' in r || 'deletedItems' in r) {
    return { createdItems: items(r.createdItems), updatedItems: items(r.updatedItems), deletedItems: items(r.deletedItems) };
  }
  if (typeof r.id === 'string') {
    return kind === 'created'
      ? { ...none, createdItems: [r as unknown as ShoppingListItem] }
      : { ...none, updatedItems: [r as unknown as ShoppingListItem] };
  }
  return none;
}

/**
 * The list's items after applying `changes`: deleted ones go, updated ones replace the item with the
 * same id (Mealie merges a repeated entry into the existing line and reports it as updated), created ones
 * are appended unless already present.
 */
export function applyItemChanges(list: ShoppingListItem[], changes: ShoppingItemChanges): ShoppingListItem[] {
  const deleted = new Set(changes.deletedItems.map(i => i.id));
  const updated = new Map(changes.updatedItems.map(i => [i.id, i]));
  const next = list.filter(i => !deleted.has(i.id)).map(i => updated.get(i.id) ?? i);
  const known = new Set(next.map(i => i.id));
  for (const created of changes.createdItems) {
    if (!known.has(created.id)) {
      next.push(created);
      known.add(created.id);
    }
  }
  return next;
}

/** A quantity for display: scaling a recipe leaves float noise such as 0.49950000000000006. */
export const roundQty = (quantity: number): number => Math.round(quantity * 100) / 100;
