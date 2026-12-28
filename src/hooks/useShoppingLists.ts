import { useCallback, useEffect, useState } from 'react';
import { api } from '../lib/mealieApi';
import { baseServings, getPlannedServings, plannedFor } from '../lib/planServings';
import { planMerge } from '../lib/shoppingMerge';
import { applyItemChanges } from '../lib/shoppingItems';
import type { ShoppingLabel, ShoppingList, ShoppingListItem, ShoppingListWithItems } from '../types';

export function useShoppingLists() {
  const [lists, setLists] = useState<ShoppingList[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await api.getShoppingLists();
      setLists(data.items);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to load shopping lists');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { refresh(); }, [refresh]);

  const createList = useCallback(async (name: string) => {
    const list = await api.createShoppingList(name);
    setLists(prev => [...prev, list]);
  }, []);

  const deleteList = useCallback(async (id: string) => {
    await api.deleteShoppingList(id);
    setLists(prev => prev.filter(l => l.id !== id));
  }, []);

  return { lists, loading, error, refresh, createList, deleteList };
}

export function useShoppingListDetail(listId: string) {
  const [list, setList] = useState<ShoppingListWithItems | null>(null);
  const [labels, setLabels] = useState<ShoppingLabel[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [data, labelData] = await Promise.all([
        api.getShoppingList(listId),
        api.getShoppingLabels().catch(() => ({ items: [] })),
      ]);
      setList(data);
      setLabels(labelData.items);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to load list');
    } finally {
      setLoading(false);
    }
  }, [listId]);

  useEffect(() => { refresh(); }, [refresh]);

  // Re-reads with no spinner, for coming back to a list that was left open: recipes may
  // have been added to it from another tab. A failure keeps what's shown.
  const reload = useCallback(async () => {
    try {
      setList(await api.getShoppingList(listId));
    } catch { /* pull to refresh reports errors */ }
  }, [listId]);

  // Mealie answers with what it changed (created / updated / deleted items), not with the item. Adding
  // text that is already on the list makes Mealie merge it into that line and report it as updated, so
  // apply all three kinds rather than assuming one new item.
  const addItem = useCallback(async (note: string, quantity?: number, labelId?: string) => {
    const changes = await api.addShoppingItem(listId, note, quantity, labelId);
    setList(prev => prev ? { ...prev, listItems: applyItemChanges(prev.listItems, changes) } : prev);
  }, [listId]);

  const toggleItem = useCallback(async (item: ShoppingListItem) => {
    const changes = await api.updateShoppingItem(item.id, { ...item, checked: !item.checked });
    // If the reply doesn't say the item was updated, show the change we asked for.
    const reported = changes.updatedItems.some(i => i.id === item.id);
    const effective = reported ? changes : { ...changes, updatedItems: [...changes.updatedItems, { ...item, checked: !item.checked }] };
    setList(prev => prev ? { ...prev, listItems: applyItemChanges(prev.listItems, effective) } : prev);
  }, []);

  // `labelId` null removes the item's own category; undefined leaves it alone.
  const editItem = useCallback(async (item: ShoppingListItem, quantity: number, labelId?: string | null) => {
    const edit = labelId === undefined
      ? { quantity }
      : { quantity, labelId: labelId as string | undefined, label: undefined };
    const changes = await api.updateShoppingItem(item.id, { ...item, ...edit });
    const reported = changes.updatedItems.some(i => i.id === item.id);
    const effective = reported ? changes : { ...changes, updatedItems: [...changes.updatedItems, { ...item, ...edit }] };
    setList(prev => prev ? { ...prev, listItems: applyItemChanges(prev.listItems, effective) } : prev);
  }, []);

  const deleteItem = useCallback(async (itemId: string) => {
    await api.deleteShoppingItem(itemId);
    setList(prev => prev
      ? { ...prev, listItems: prev.listItems.filter(i => i.id !== itemId) }
      : prev
    );
  }, []);

  // Mealie's own meal-plan endpoint takes an arbitrary start/end date range
  // (no "one week at a time" restriction server-side) -- this fetches one or
  // more such ranges in parallel, unions the distinct recipes across all of
  // them, and adds each exactly once via the same bulk add-recipe endpoint
  // used elsewhere, so a recipe planned in two selected weeks isn't added twice.
  const addFromMealPlanWeeks = useCallback(async (weeks: { start: string; end: string }[]) => {
    if (weeks.length === 0) return 0;
    const mealPlans = await Promise.all(weeks.map(w => api.getMealPlans(w.start, w.end)));
    const recipeIds = [...new Set(
      mealPlans
        .flatMap(mp => mp.items)
        .filter(e => e.recipeId)
        .map(e => e.recipeId as string)
    )];
    if (recipeIds.length === 0) return 0;
    // Servings chosen on the meal plan scale what goes on the list; planned twice, the larger wins.
    const planned = await getPlannedServings();
    const scales: Record<string, number> = {};
    for (const entry of mealPlans.flatMap(mp => mp.items)) {
      const servings = plannedFor(planned, entry);
      if (!entry.recipeId || !servings) continue;
      scales[entry.recipeId] = Math.max(scales[entry.recipeId] ?? 0, servings / baseServings(entry.recipe));
    }
    await api.addRecipesToShoppingList(listId, recipeIds, scales);
    await refresh();
    return recipeIds.length;
  }, [listId, refresh]);

  const addRecipes = useCallback(async (recipeIds: string[]) => {
    if (recipeIds.length === 0) return;
    await api.addRecipesToShoppingList(listId, recipeIds);
    await refresh();
  }, [listId, refresh]);

  const removeRecipe = useCallback(async (recipeId: string, decrementQuantity?: number) => {
    await api.removeRecipeFromShoppingList(listId, recipeId, decrementQuantity);
    await refresh();
  }, [listId, refresh]);

  // Merges true duplicates (same food and unit, or identical text-only lines; see
  // planMerge) by summing quantities onto one "keeper" and removing the rest, NOT by
  // just deleting the extras, which would silently throw away however much of that
  // item the deleted duplicates represented.
  const mergeDuplicates = useCallback(async () => {
    if (!list) return;
    const { removedIds, quantityUpdates } = planMerge(list.listItems);
    if (removedIds.length === 0) return 0;

    const keeperResults = new Map<string, ShoppingListItem>();
    const keeperUpdates = quantityUpdates.map(({ id, quantity }) => {
      const keeper = list.listItems.find(i => i.id === id)!;
      const updated = { ...keeper, quantity };
      keeperResults.set(id, updated);
      return api.updateShoppingItem(id, updated);
    });
    // Updates first, then deletes: if an update fails nothing has been deleted yet, so no
    // quantity is lost. Either way the list is re-read, so it shows what the server holds
    // (including the recomputed `display` text).
    try {
      await Promise.all(keeperUpdates);
      await Promise.all(removedIds.map(id => api.deleteShoppingItem(id)));
    } catch (e) {
      await refresh();
      throw e;
    }
    setList(prev => prev
      ? {
          ...prev,
          listItems: prev.listItems
            .filter(i => !removedIds.includes(i.id))
            .map(i => keeperResults.get(i.id) ?? i),
        }
      : prev
    );
    await refresh();
    return removedIds.length;
  }, [list, refresh]);

  const duplicateCount = list ? planMerge(list.listItems).removedIds.length : 0;

  return {
    list, labels, loading, error, refresh, reload,
    addItem, toggleItem, editItem, deleteItem,
    addFromMealPlanWeeks, addRecipes, removeRecipe, mergeDuplicates, duplicateCount,
  };
}
