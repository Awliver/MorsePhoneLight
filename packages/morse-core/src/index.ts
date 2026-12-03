export {
  clampUnitMs,
  DASH_UNITS,
  DEFAULT_UNIT_MS,
  DOT_UNITS,
  LETTER_GAP_UNITS,
  LOOP_GAP_UNITS,
  MAX_INPUT_LENGTH,
  MAX_UNIT_MS,
  MIN_UNIT_MS,
  MORSE_TABLE,
  PRESET_MESSAGES,
  SYMBOL_GAP_UNITS,
  unitMsToWpm,
  WORD_GAP_UNITS,
} from './morseTable.js';

export {
  encodeMorse,
  estimateDurationMs,
  formatDuration,
  formatSpacedMorse,
  normalizeText,
  type MorseEncodeResult,
  type MorsePulse,
  type MorseToken,
} from './encoder.js';

export {
  createDefaultClockAdapter,
  MorsePlayer,
  type ClockAdapter,
  type PlaybackListeners,
  type PlaybackStartOptions,
  type PlaybackState,
  type SignalSink,
} from './scheduler.js';
