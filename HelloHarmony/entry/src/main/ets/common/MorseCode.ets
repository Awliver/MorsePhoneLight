/**
 * 国际摩斯电码（ITU-R M.1677-1）编码工具。
 * 与 packages/morse-core 保持一致的编码规则与标准时序：
 *
 * 时序标准（以 1 个「点」为 1 单位）：
 *   点        = 1 单位亮
 *   划        = 3 单位亮
 *   码元间隔  = 1 单位灭
 *   字母间隔  = 3 单位灭
 *   单词间隔  = 7 单位灭
 *   循环间隔  = 7 单位灭
 */

export const DOT_UNITS: number = 1;
export const DASH_UNITS: number = 3;
export const SYMBOL_GAP_UNITS: number = 1;
export const LETTER_GAP_UNITS: number = 3;
export const WORD_GAP_UNITS: number = 7;
export const LOOP_GAP_UNITS: number = 7;

export const MIN_UNIT_MS: number = 60;
export const MAX_UNIT_MS: number = 300;
export const DEFAULT_UNIT_MS: number = 120;
export const MAX_INPUT_LENGTH: number = 120;

export const PRESET_MESSAGES: string[] = ['SOS', 'HELLO', 'HELP', 'I LOVE YOU'];

/** 全局自增 id，保证每次重新编码后 ForEach 的 key 仍然唯一 */
let nextTokenId: number = 1;

/** 一个摩斯码组：char 为原始字符，code 为点划串，单词间隔用 "/" 表示 */
export class MorseToken {
  public id: number;
  public char: string;
  public code: string;
  public isWordGap: boolean;

  constructor(char: string, code: string, isWordGap: boolean) {
    this.id = nextTokenId++;
    this.char = char;
    this.code = code;
    this.isWordGap = isWordGap;
  }
}

/** 播放时间线上的一段：亮/灭 + 持续的单位数 */
export class MorsePulse {
  public on: boolean;
  public units: number;
  public tokenIndex: number;
  public isLoopGap: boolean;

  constructor(on: boolean, units: number, tokenIndex: number, isLoopGap: boolean = false) {
    this.on = on;
    this.units = units;
    this.tokenIndex = tokenIndex;
    this.isLoopGap = isLoopGap;
  }
}

/** 编码结果 */
export class MorseResult {
  public normalized: string = '';
  public tokens: MorseToken[] = [];
  public pulses: MorsePulse[] = [];
  public codeTokenCount: number = 0;
  public totalUnits: number = 0;
  public unsupportedCount: number = 0;
  public morseString: string = '';
}

function createTable(): Map<string, string> {
  const table: Map<string, string> = new Map<string, string>();
  // 字母
  table.set('A', '.-');
  table.set('B', '-...');
  table.set('C', '-.-.');
  table.set('D', '-..');
  table.set('E', '.');
  table.set('F', '..-.');
  table.set('G', '--.');
  table.set('H', '....');
  table.set('I', '..');
  table.set('J', '.---');
  table.set('K', '-.-');
  table.set('L', '.-..');
  table.set('M', '--');
  table.set('N', '-.');
  table.set('O', '---');
  table.set('P', '.--.');
  table.set('Q', '--.-');
  table.set('R', '.-.');
  table.set('S', '...');
  table.set('T', '-');
  table.set('U', '..-');
  table.set('V', '...-');
  table.set('W', '.--');
  table.set('X', '-..-');
  table.set('Y', '-.--');
  table.set('Z', '--..');
  // 数字
  table.set('0', '-----');
  table.set('1', '.----');
  table.set('2', '..---');
  table.set('3', '...--');
  table.set('4', '....-');
  table.set('5', '.....');
  table.set('6', '-....');
  table.set('7', '--...');
  table.set('8', '---..');
  table.set('9', '----.');
  // 常用标点
  table.set('.', '.-.-.-');
  table.set(',', '--..--');
  table.set('?', '..--..');
  table.set('\'', '.----.');
  table.set('!', '-.-.--');
  table.set('/', '-..-.');
  table.set('(', '-.--.');
  table.set(')', '-.--.-');
  table.set('&', '.-...');
  table.set(':', '---...');
  table.set(';', '-.-.-.');
  table.set('=', '-...-');
  table.set('+', '.-.-.');
  table.set('-', '-....-');
  table.set('_', '..--.-');
  table.set('"', '.-..-.');
  table.set('$', '...-..-');
  table.set('@', '.--.-.');
  return table;
}

const MORSE_TABLE: Map<string, string> = createTable();

/** 转大写、合并连续空白、去掉首尾空白 */
export function normalizeText(input: string): string {
  const upper: string = input.toUpperCase();
  let result: string = '';
  let lastWasSpace: boolean = true;

  for (let i = 0; i < upper.length; i++) {
    const ch: string = upper.charAt(i);
    if (ch === ' ' || ch === '\n' || ch === '\r' || ch === '\t' || ch === '\u3000' || ch === '\u00A0') {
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
    result = result.substring(0, result.length - 1);
  }
  return result;
}

/** 将单位时长（ms）转换为 PARIS 标准 WPM */
export function unitMsToWpm(unitMs: number): number {
  const safeMs: number = Math.max(MIN_UNIT_MS, Math.min(MAX_UNIT_MS, Math.round(unitMs)));
  return Math.round(1200 / safeMs);
}

/** 格式化点划串用于灯圈副标题展示 */
export function formatSpacedMorse(code: string): string {
  let spaced: string = '';
  for (let i = 0; i < code.length; i++) {
    if (i > 0) {
      spaced += ' ';
    }
    spaced += code.charAt(i) === '-' ? '−' : '•';
  }
  return spaced;
}

/** 格式化预计播放时长 */
export function formatDuration(ms: number): string {
  if (ms <= 0) {
    return '0 秒';
  }
  const seconds: number = ms / 1000;
  if (seconds < 10) {
    return `${seconds.toFixed(1)} 秒`;
  }
  if (seconds < 60) {
    return `${Math.round(seconds)} 秒`;
  }
  const mins: number = Math.floor(seconds / 60);
  const remSeconds: number = Math.round(seconds % 60);
  return remSeconds > 0 ? `${mins} 分 ${remSeconds} 秒` : `${mins} 分钟`;
}

/**
 * 将文本编码为摩斯码组与播放时间线。
 * 不支持的字符（如中文或 Emoji 代理对）会被忽略，并计入 unsupportedCount。
 */
export function encodeMorse(input: string): MorseResult {
  const result: MorseResult = new MorseResult();
  result.normalized = normalizeText(input);

  if (result.normalized.length === 0) {
    return result;
  }

  // 第一步：按单词生成「字母码组」，忽略不支持的字符
  const wordGroups: MorseToken[][] = [];
  const words: string[] = result.normalized.split(' ');

  for (let wordIndex = 0; wordIndex < words.length; wordIndex++) {
    const word: string = words[wordIndex];
    const group: MorseToken[] = [];

    for (let i = 0; i < word.length; i++) {
      const codeUnit: number = word.charCodeAt(i);
      const isSurrogatePair: boolean =
        codeUnit >= 0xD800 && codeUnit <= 0xDBFF &&
        i + 1 < word.length &&
        word.charCodeAt(i + 1) >= 0xDC00 && word.charCodeAt(i + 1) <= 0xDFFF;
      if (isSurrogatePair) {
        result.unsupportedCount++;
        i++;
        continue;
      }
      const char: string = word.charAt(i);
      const code: string | undefined = MORSE_TABLE.get(char);
      if (code === undefined) {
        result.unsupportedCount++;
        continue;
      }
      group.push(new MorseToken(char, code, false));
    }

    if (group.length > 0) {
      wordGroups.push(group);
    }
  }

  // 第二步：把单词用 "/" 码组连接起来
  const morseParts: string[] = [];
  for (let wordIndex = 0; wordIndex < wordGroups.length; wordIndex++) {
    if (wordIndex > 0) {
      result.tokens.push(new MorseToken('/', '', true));
      morseParts.push('/');
    }
    const group: MorseToken[] = wordGroups[wordIndex];
    for (let i = 0; i < group.length; i++) {
      result.tokens.push(group[i]);
      result.codeTokenCount++;
      morseParts.push(group[i].code);
    }
  }
  result.morseString = morseParts.join(' ');

  // 第三步：生成亮灭时间线
  for (let tokenIndex = 0; tokenIndex < result.tokens.length; tokenIndex++) {
    const token: MorseToken = result.tokens[tokenIndex];
    if (token.isWordGap) {
      continue;
    }

    for (let symbolIndex = 0; symbolIndex < token.code.length; symbolIndex++) {
      const symbol: string = token.code.charAt(symbolIndex);
      const units: number = symbol === '-' ? DASH_UNITS : DOT_UNITS;
      result.pulses.push(new MorsePulse(true, units, tokenIndex, false));
      if (symbolIndex < token.code.length - 1) {
        result.pulses.push(new MorsePulse(false, SYMBOL_GAP_UNITS, tokenIndex, false));
      }
    }

    // 判断下一个码组：紧接着的字母间隔 3 单位，遇到 "/" 则单词间隔 7 单位并绑定到 "/" 码组
    const nextIndex: number = tokenIndex + 1;
    if (nextIndex < result.tokens.length) {
      if (result.tokens[nextIndex].isWordGap) {
        if (nextIndex + 1 < result.tokens.length) {
          result.pulses.push(new MorsePulse(false, WORD_GAP_UNITS, nextIndex, false));
        }
      } else {
        result.pulses.push(new MorsePulse(false, LETTER_GAP_UNITS, tokenIndex, false));
      }
    }
  }

  let totalUnits: number = 0;
  for (let i = 0; i < result.pulses.length; i++) {
    totalUnits += result.pulses[i].units;
  }
  result.totalUnits = totalUnits;

  return result;
}
