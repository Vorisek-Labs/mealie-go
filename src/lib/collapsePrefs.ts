import AsyncStorage from '@react-native-async-storage/async-storage';

// Whether a collapsible part of a recipe starts shown or hidden.
export type ShowHidePreference = 'show' | 'hide';

const STEP_PHOTOS_KEY = 'mealie_go.step_photos';
const ATTACHMENTS_KEY = 'mealie_go.attachments';

async function getPreference(key: string): Promise<ShowHidePreference> {
  const v = await AsyncStorage.getItem(key);
  return v === 'hide' ? 'hide' : 'show';
}

export const getStepPhotosPreference = () => getPreference(STEP_PHOTOS_KEY);
export const setStepPhotosPreference = (pref: ShowHidePreference) => AsyncStorage.setItem(STEP_PHOTOS_KEY, pref);

export const getAttachmentsPreference = () => getPreference(ATTACHMENTS_KEY);
export const setAttachmentsPreference = (pref: ShowHidePreference) => AsyncStorage.setItem(ATTACHMENTS_KEY, pref);
