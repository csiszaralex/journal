/**
 * The recordings page: the kept audio of dictated and uploaded recordings,
 * grouped by journal day, each with its player, transcripts and buttons.
 *
 * Borrowed from elsewhere rather than repeated here: the main field's name is
 * `entry.form.textLabel(false)`, the busy label of "Transcribe again" is
 * `dictation.transcribing`, a failed transcription's message comes from
 * `errors.api` (transcribeFailureMessage), and delete is `common.delete`.
 */
export const recordings = {
  /** The page heading; `settings.cards.recordings` is the card that opens it. */
  title: 'Recordings',
  /** The line under the heading, with RECORDING_RETENTION_DAYS. */
  retention: (days: number) => `Recordings and their audio are deleted ${days} days after they were made.`,
  empty: 'No recordings yet.',
  /** Where the audio came from, a short word beside the field. */
  sources: {
    dictation: 'Dictation',
    upload: 'Upload',
  },
  /** Shown instead of the player when the audio file is gone. */
  audioMissing: 'The audio file is missing.',
  /** The first transcription, made when the recording was kept. */
  transcript: 'Transcript',
  /** The latest "Transcribe again", shown beside the first one. */
  retranscript: 'New transcript',
  noTranscript: 'Not transcribed.',
  retranscribe: 'Transcribe again',
  deleteTitle: 'Delete this recording?',
  deleteDescription: 'The audio and its transcripts are deleted. The text already in your journal stays.',
};

export type Recordings = typeof recordings;
