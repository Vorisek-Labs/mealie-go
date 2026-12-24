import AsyncStorage from '@react-native-async-storage/async-storage';

// Whether a collapsible part of a recipe starts shown or hidden.
export type ShowHidePreference = 'show' | 'hide';

const STEP_PHOTOS_KEY = 'mealie_go.step_photos';
const ATTACHMENTS_KEY = 'mealie_go.attachments';

async function getPreference(key: string, fallback: ShowHidePreference): Promise<ShowHidePreference> {
  const v = await AsyncStorage.getItem(key);
  return v === 'show' || v === 'hide' ? v : fallback;
}

export const getStepPhotosPreference = () => getPreference(STEP_PHOTOS_KEY, 'show');
export const setStepPhotosPreference = (pref: ShowHidePreference) => AsyncStorage.setItem(STEP_PHOTOS_KEY, pref);

export const getAttachmentsPreference = () => getPreference(ATTACHMENTS_KEY, 'hide');
export const setAttachmentsPreference = (pref: ShowHidePreference) => AsyncStorage.setItem(ATTACHMENTS_KEY, pref);
