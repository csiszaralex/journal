// A setting with a fixed list of choices the person picks in Settings. Each one
// is described once (see DICTATION_PREVIEW) and every layer reads that
// description: the stored row, the action's check and the card's choices.
// Free of server imports, so the settings cards can use it.

export type ChoiceSetting<V extends string> = {
  /** Its row in app_settings. */
  key: string;
  default: V;
  values: readonly V[];
  /** Values an earlier version stored under the same key, and what each means now. */
  legacy?: Record<string, V>;
};
