import AsyncStorage from '@react-native-async-storage/async-storage';

export type StepPhotosPreference = 'show' | 'hide';

const PREF_KEY = 'mealie_go.step_photos';

export async function getStepPhotosPreference(): Promise<StepPhotosPreference> {
  const v = await AsyncStorage.getItem(PREF_KEY);
  return v === 'hide' ? 'hide' : 'show';
}

export async function setStepPhotosPreference(pref: StepPhotosPreference): Promise<void> {
  await AsyncStorage.setItem(PREF_KEY, pref);
}
