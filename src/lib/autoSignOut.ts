import AsyncStorage from '@react-native-async-storage/async-storage';

// Optional sign-out after the app hasn't been opened for a chosen time. Off by
// default; kept on the device, across accounts.
export interface AutoSignOut {
  enabled: boolean;
  amount: number;
  unit: 'hours' | 'days';
}

// 48 hours is Mealie's own default sign-in length.
export const DEFAULT_AUTO_SIGN_OUT: AutoSignOut = { enabled: false, amount: 2, unit: 'days' };

const PREFERENCE_KEY = 'mealie_go.auto_sign_out';
const LAST_ACTIVE_KEY = 'mealie_go.last_active';
const HOUR_MS = 60 * 60 * 1000;

export async function getAutoSignOut(): Promise<AutoSignOut> {
  try {
    const saved = JSON.parse((await AsyncStorage.getItem(PREFERENCE_KEY)) ?? 'null') as AutoSignOut | null;
    return saved && saved.amount >= 1 ? saved : DEFAULT_AUTO_SIGN_OUT;
  } catch {
    return DEFAULT_AUTO_SIGN_OUT;
  }
}

export const setAutoSignOut = (pref: AutoSignOut) => AsyncStorage.setItem(PREFERENCE_KEY, JSON.stringify(pref));

export const markActive = () => AsyncStorage.setItem(LAST_ACTIVE_KEY, String(Date.now()));

/** Whether the app has gone unopened for longer than the chosen time. */
export async function awayTooLong(): Promise<boolean> {
  const pref = await getAutoSignOut();
  if (!pref.enabled) return false;
  const last = Number(await AsyncStorage.getItem(LAST_ACTIVE_KEY));
  if (!last) return false;
  return Date.now() - last >= pref.amount * (pref.unit === 'days' ? 24 : 1) * HOUR_MS;
}
