// An on/off setting the person picks in Settings. Each one is described once
// (see DICTATION_CORRECTION, DICTATION_PREVIEW) and every layer reads that
// description: the stored row and the card's switch.
// Free of server imports, so the settings cards can use it.

export type BooleanSetting = {
  /** Its row in app_settings. */
  key: string;
  default: boolean;
};
