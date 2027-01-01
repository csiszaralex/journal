/**
 * Dictation: the mic and the audio upload inside a journal text field,
 * their states and the messages they show. The network failure message is
 * not here; it is `common.networkError`.
 */
export const dictation = {
  start: 'Dictate',
  stop: 'Stop',
  transcribing: 'Transcribing…',
  retry: 'Retry',
  dismiss: 'Discard the recording',
  nothingHeard: "I didn't hear anything.",
  permissionDenied: "The microphone is blocked. You can allow it in the browser's settings.",
  noMicrophone: 'No microphone found.',
  micBusy: "The microphone can't be used right now. Another app may be using it.",
  startFailed: 'The recording could not start.',
  truncated: 'The text did not fit in the field.',
  signInAgain: 'Your session has expired. Sign in again.',
  uncorrected: 'Not corrected.',
  upload: 'Upload an audio file',
  uploadTooLong: (minutes: number) => `Audio files up to ${minutes} minutes long can be uploaded.`,
  uploadTooLarge: (megabytes: number) => `Audio files up to ${megabytes} MB can be uploaded.`,
  uploadBadType: (extensions: string) => `This file type can't be uploaded. Accepted: ${extensions}.`,
};

export type Dictation = typeof dictation;
