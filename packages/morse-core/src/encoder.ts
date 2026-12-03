import {
  DASH_UNITS,
  DOT_UNITS,
  LETTER_GAP_UNITS,
  MORSE_TABLE,
  SYMBOL_GAP_UNITS,
  WORD_GAP_UNITS,
} from './morseTable.js';

let nextTokenId = 1;

/** 一个摩斯码组：char 为原始字符，code 为点划串，单词间隔用 "/" 表示 */
export interface MorseToken {
  readonly id: number;
  readonly char: string;
  readonly code: string;
  readonly isWordGap: boolean;
}

/** 播放时间线上的一段：亮/灭 + 持续单位数 + 对应码组索引 */
export interface MorsePulse {
  readonly on: boolean;
  readonly units: number;
  readonly tokenIndex: number;
  readonly isLoopGap: boolean;
}

/** 编码结果 */
export interface MorseEncodeResult {
  readonly normalized: string;
  readonly tokens: readonly MorseToken[];
  readonly pulses: readonly MorsePulse[];
  readonly codeTokenCount: number;
  readonly totalUnits: number;
  readonly unsupportedCount: number;
  readonly morseString: string;
}

/** 转大写、合并连续空白（含全角空格与不换行空格）、去掉首尾空白 */
export function normalizeText(input: string): string {
  const upper = input.toUpperCase();
  let result = '';
  let lastWasSpace = true;

  for (let i = 0; i < upper.length; i++) {
    const ch = upper.charAt(i);
    if (
      ch === ' ' ||
      ch === '\n' ||
      ch === '\r' ||
      ch === '\t' ||
      ch === '\u3000' ||
      ch === '\u00A0'
    ) {
      if (!lastWasSpace && result.length > 0) {
        result += ' ';
        lastWasSpace = true;
      }
      continue;
    }
    result += ch;
    lastWasSpace = false;
  }

  if (result.endsWith(' ')) {
    result = result.slice(0, -1);
  }
  return result;
}

/**
 * 将文本编码为摩斯码组、可读电码字符串与 ITU 标准亮灭时间线。
 * 不支持的字符（如中文或 Emoji 代理对）会被忽略并计入 unsupportedCount。
 */
export function encodeMorse(input: string): MorseEncodeResult {
  const normalized = normalizeText(input);
  if (normalized.length === 0) {
    return {
      normalized,
      tokens: [],
      pulses: [],
      codeTokenCount: 0,
      totalUnits: 0,
      unsupportedCount: 0,
      morseString: '',
    };
  }

  let unsupportedCount = 0;
  const wordGroups: MorseToken[][] = [];
  const words = normalized.split(' ');

  // 1. 按单词生成字母码组，忽略不支持的字符
  for (let wordIndex = 0; wordIndex < words.length; wordIndex++) {
    const word = words[wordIndex];
    const group: MorseToken[] = [];

    for (let i = 0; i < word.length; i++) {
      const codeUnit = word.charCodeAt(i);
      const isSurrogatePair =
        codeUnit >= 0xd800 &&
        codeUnit <= 0xdbff &&
        i + 1 < word.length &&
        word.charCodeAt(i + 1) >= 0xdc00 &&
        word.charCodeAt(i + 1) <= 0xdfff;

      if (isSurrogatePair) {
        unsupportedCount++;
        i++;
        continue;
      }

      const char = word.charAt(i);
      const code = MORSE_TABLE.get(char);
      if (code === undefined) {
        unsupportedCount++;
        continue;
      }

      group.push({
        id: nextTokenId++,
        char,
        code,
        isWordGap: false,
      });
    }

    if (group.length > 0) {
      wordGroups.push(group);
    }
  }

  // 2. 用 "/" 连接各单词码组
  const tokens: MorseToken[] = [];
  let codeTokenCount = 0;
  const morseParts: string[] = [];

  for (let wordIndex = 0; wordIndex < wordGroups.length; wordIndex++) {
    if (wordIndex > 0) {
      tokens.push({
        id: nextTokenId++,
        char: '/',
        code: '',
        isWordGap: true,
      });
      morseParts.push('/');
    }
    const group = wordGroups[wordIndex];
    for (let i = 0; i < group.length; i++) {
      const token = group[i];
      tokens.push(token);
      codeTokenCount++;
      morseParts.push(token.code);
    }
  }

  // 3. 生成严格符合 ITU 时序的亮灭时间线
  const pulses: MorsePulse[] = [];
  for (let tokenIndex = 0; tokenIndex < tokens.length; tokenIndex++) {
    const token = tokens[tokenIndex];
    if (token.isWordGap) {
      continue;
    }

    for (let symbolIndex = 0; symbolIndex < token.code.length; symbolIndex++) {
      const symbol = token.code.charAt(symbolIndex);
      const units = symbol === '-' ? DASH_UNITS : DOT_UNITS;
      pulses.push({
        on: true,
        units,
        tokenIndex,
        isLoopGap: false,
      });

      if (symbolIndex < token.code.length - 1) {
        pulses.push({
          on: false,
          units: SYMBOL_GAP_UNITS,
          tokenIndex,
          isLoopGap: false,
        });
      }
    }

    const nextIndex = tokenIndex + 1;
    if (nextIndex < tokens.length) {
      if (tokens[nextIndex].isWordGap) {
        if (nextIndex + 1 < tokens.length) {
          pulses.push({
            on: false,
            units: WORD_GAP_UNITS,
            tokenIndex: nextIndex,
            isLoopGap: false,
          });
        }
      } else {
        pulses.push({
          on: false,
          units: LETTER_GAP_UNITS,
          tokenIndex,
          isLoopGap: false,
        });
      }
    }
  }

  let totalUnits = 0;
  for (let i = 0; i < pulses.length; i++) {
    totalUnits += pulses[i].units;
  }

  return {
    normalized,
    tokens,
    pulses,
    codeTokenCount,
    totalUnits,
    unsupportedCount,
    morseString: morseParts.join(' '),
  };
}

/** 格式化显示点划串，例如 "..." -> "• • •" 或 ". . ." */
export function formatSpacedMorse(code: string, pretty = false): string {
  if (code.length === 0) {
    return '';
  }
  const parts: string[] = [];
  for (let i = 0; i < code.length; i++) {
    const ch = code.charAt(i);
    if (pretty) {
      parts.push(ch === '-' ? '−' : '•');
    } else {
      parts.push(ch);
    }
  }
  return parts.join(' ');
}

/** 估算发送总时长（毫秒） */
export function estimateDurationMs(totalUnits: number, unitMs: number): number {
  if (totalUnits <= 0 || unitMs <= 0) {
    return 0;
  }
  return totalUnits * Math.round(unitMs);
}

/** 将毫秒数格式化为中文易读时长 */
export function formatDuration(ms: number): string {
  if (ms <= 0) {
    return '0 秒';
  }
  const seconds = ms / 1000;
  if (seconds < 10) {
    return `${seconds.toFixed(1)} 秒`;
  }
  if (seconds < 60) {
    return `${Math.round(seconds)} 秒`;
  }
  const mins = Math.floor(seconds / 60);
  const remSeconds = Math.round(seconds % 60);
  return remSeconds > 0 ? `${mins} 分 ${remSeconds} 秒` : `${mins} 分钟`;
}
