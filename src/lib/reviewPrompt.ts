import { Linking } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as StoreReview from 'expo-store-review';

const COUNT_KEY = 'mealie_go.review_count';
const ASKED_KEY = 'mealie_go.review_asked';
const THRESHOLD = 3;
const PACKAGE = 'com.voriseklabs.mealiego';

/**
 * Call after the app has just been useful (cooked through a recipe, added one to a
 * shopping list). The third time, Google's own rating dialog is requested, once ever.
 * Play decides whether it actually appears, and it does nothing on sideloaded APKs.
 * Never ask "do you like the app?" first: Play forbids filtering who gets asked.
 */
export async function maybeRequestReview(): Promise<void> {
  try {
    if (await AsyncStorage.getItem(ASKED_KEY)) return;
    const count = (parseInt((await AsyncStorage.getItem(COUNT_KEY)) ?? '0', 10) || 0) + 1;
    await AsyncStorage.setItem(COUNT_KEY, String(count));
    if (count < THRESHOLD || !(await StoreReview.isAvailableAsync())) return;
    await AsyncStorage.setItem(ASKED_KEY, 'true');
    // Let the closing modal or alert finish animating first.
    setTimeout(() => { StoreReview.requestReview().catch(() => {}); }, 800);
  } catch {
    // Rating bookkeeping must never affect the app.
  }
}

/** The Settings row: opens the store page, in the Play app when there is one. */
export function openStoreListing(): void {
  Linking.openURL(`market://details?id=${PACKAGE}`)
    .catch(() => Linking.openURL(`https://play.google.com/store/apps/details?id=${PACKAGE}`))
    .catch(() => {});
}
