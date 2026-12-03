/**
 * 国际摩斯电码（ITU-R M.1677-1）码表与标准时序常量。
 *
 * 时序标准（以 1 个「点」为 1 单位）：
 * - 点（dit）       = 1 单位亮
 * - 划（dah）       = 3 单位亮
 * - 码元间隔        = 1 单位灭
 * - 字母间隔        = 3 单位灭
 * - 单词间隔        = 7 单位灭
 * - 循环发送轮次间隔 = 7 单位灭
 */

export const DOT_UNITS = 1;
export const DASH_UNITS = 3;
export const SYMBOL_GAP_UNITS = 1;
export const LETTER_GAP_UNITS = 3;
export const WORD_GAP_UNITS = 7;
export const LOOP_GAP_UNITS = 7;

export const MIN_UNIT_MS = 60;
export const MAX_UNIT_MS = 300;
export const DEFAULT_UNIT_MS = 120;
export const MAX_INPUT_LENGTH = 120;

export const PRESET_MESSAGES: readonly string[] = [
  'SOS',
  'HELLO',
  'HELP',
  'I LOVE YOU',
];

const MORSE_ENTRIES: ReadonlyArray<readonly [string, string]> = [
  // 字母 A-Z
  ['A', '.-'],
  ['B', '-...'],
  ['C', '-.-.'],
  ['D', '-..'],
  ['E', '.'],
  ['F', '..-.'],
  ['G', '--.'],
  ['H', '....'],
  ['I', '..'],
  ['J', '.---'],
  ['K', '-.-'],
  ['L', '.-..'],
  ['M', '--'],
  ['N', '-.'],
  ['O', '---'],
  ['P', '.--.'],
  ['Q', '--.-'],
  ['R', '.-.'],
  ['S', '...'],
  ['T', '-'],
  ['U', '..-'],
  ['V', '...-'],
  ['W', '.--'],
  ['X', '-..-'],
  ['Y', '-.--'],
  ['Z', '--..'],
  // 数字 0-9
  ['0', '-----'],
  ['1', '.----'],
  ['2', '..---'],
  ['3', '...--'],
  ['4', '....-'],
  ['5', '.....'],
  ['6', '-....'],
  ['7', '--...'],
  ['8', '---..'],
  ['9', '----.'],
  // 常用标点
  ['.', '.-.-.-'],
  [',', '--..--'],
  ['?', '..--..'],
  ["'", '.----.'],
  ['!', '-.-.--'],
  ['/', '-..-.'],
  ['(', '-.--.'],
  [')', '-.--.-'],
  ['&', '.-...'],
  [':', '---...'],
  [';', '-.-.-.'],
  ['=', '-...-'],
  ['+', '.-.-.'],
  ['-', '-....-'],
  ['_', '..--.-'],
  ['"', '.-..-.'],
  ['$', '...-..-'],
  ['@', '.--.-.'],
];

export const MORSE_TABLE: ReadonlyMap<string, string> = new Map<string, string>(MORSE_ENTRIES);

/**
 * 将单位时长（ms）转换为 PARIS 标准 WPM（每分钟词数）：WPM = 1200 / unitMs。
 */
export function unitMsToWpm(unitMs: number): number {
  const safeMs = Math.max(MIN_UNIT_MS, Math.min(MAX_UNIT_MS, Math.round(unitMs)));
  return Math.round(1200 / safeMs);
}

/**
 * 将单位时长约束在允许范围内。
 */
export function clampUnitMs(unitMs: number): number {
  if (!Number.isFinite(unitMs)) {
    return DEFAULT_UNIT_MS;
  }
  return Math.max(MIN_UNIT_MS, Math.min(MAX_UNIT_MS, Math.round(unitMs)));
}
