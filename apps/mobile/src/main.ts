import { App } from '@capacitor/app';
import { Capacitor } from '@capacitor/core';
import {
  clampUnitMs,
  encodeMorse,
  estimateDurationMs,
  formatDuration,
  formatSpacedMorse,
  MAX_INPUT_LENGTH,
  MAX_UNIT_MS,
  MIN_UNIT_MS,
  MorsePlayer,
  PRESET_MESSAGES,
  unitMsToWpm,
  type MorseEncodeResult,
  type MorsePulse,
  type PlaybackState,
} from '@morse-light/core';
import { AudioBeeper } from './platform/AudioBeeper';
import { HardwareBridge, type HardwareCapabilities } from './platform/HardwareBridge';
import { loadPreferences, savePreferences, type UserPreferences } from './storage/preferences';
import './styles/main.css';

class MorseLightApp {
  private readonly root: HTMLElement;
  private readonly hardware = new HardwareBridge();
  private readonly beeper = new AudioBeeper();
  private readonly player: MorsePlayer;

  private prefs: UserPreferences = loadPreferences();
  private capabilities: HardwareCapabilities = this.hardware.getCapabilities();
  private inputText = 'SOS';
  private encoded: MorseEncodeResult = encodeMorse('SOS');
  private playback: PlaybackState;
  private toastTimer: number | null = null;

  // DOM refs
  private modePillEl!: HTMLDivElement;
  private modeTextEl!: HTMLSpanElement;
  private lampOrbEl!: HTMLDivElement;
  private lampCharEl!: HTMLDivElement;
  private lampCodeEl!: HTMLDivElement;
  private lampStatusEl!: HTMLParagraphElement;
  private charCountEl!: HTMLSpanElement;
  private clearBtnEl!: HTMLButtonElement;
  private inputEl!: HTMLTextAreaElement;
  private presetRowEl!: HTMLDivElement;
  private morseMetaEl!: HTMLSpanElement;
  private copyBtnEl!: HTMLButtonElement;
  private tokenGridEl!: HTMLDivElement;
  private unsupportedEl!: HTMLParagraphElement;
  private speedValueEl!: HTMLSpanElement;
  private speedSliderEl!: HTMLInputElement;
  private loopToggleEl!: HTMLButtonElement;
  private soundToggleEl!: HTMLButtonElement;
  private vibrateToggleEl!: HTMLButtonElement;
  private torchToggleEl!: HTMLButtonElement;
  private primaryBtnEl!: HTMLButtonElement;
  private actionHintEl!: HTMLParagraphElement;
  private footnoteModeEl!: HTMLParagraphElement;
  private toastEl!: HTMLDivElement;

  constructor(root: HTMLElement) {
    this.root = root;

    this.player = new MorsePlayer(
      {
        onSignal: (on: boolean, _pulse: MorsePulse, durationMs: number) => {
          if (this.shouldUseTorch()) {
            this.hardware.setTorch(on, (errMsg) => {
              if (this.player.isPlaying()) {
                this.player.stop(false);
                this.showToast(errMsg || '手电筒不可用，请检查是否被相机应用占用');
              }
            });
          }
          if (this.prefs.soundEnabled) {
            this.beeper.setTone(on);
          } else {
            this.beeper.stop();
          }
          if (this.prefs.vibrateEnabled) {
            if (on) {
              this.hardware.vibrate(durationMs);
            } else {
              this.hardware.cancelVibrate();
            }
          }
          return true;
        },
        onForceOff: () => {
          this.hardware.forceTorchOff();
          this.beeper.stop();
          this.hardware.cancelVibrate();
          void this.hardware.setKeepScreenOn(false);
        },
      },
      {
        onStateChange: (state) => {
          this.playback = state;
          this.renderPlaybackState();
        },
        onComplete: () => {
          this.showToast('发送完成');
        },
        onStop: (byUser) => {
          if (byUser) {
            this.showToast('已停止发送');
          }
        },
        onSignalError: () => {
          this.showToast('无法控制手电筒，请稍后重试');
        },
      }
    );

    this.playback = this.player.getState();
    this.mount();
    this.bindEvents();
    this.renderAll();
    void this.initHardware();
  }

  private async initHardware(): Promise<void> {
    this.capabilities = await this.hardware.init();
    this.renderAll();
  }

  private shouldUseTorch(): boolean {
    return this.capabilities.torchSupported && this.prefs.useTorch;
  }

  private mount(): void {
    this.root.innerHTML = `
      <header class="header">
        <div>
          <h1 class="brand-title">摩斯手电筒</h1>
          <p class="brand-sub">TEXT &nbsp;→&nbsp; MORSE &nbsp;→&nbsp; LIGHT</p>
        </div>
        <div class="mode-pill" id="modePill">
          <span class="mode-dot"></span>
          <span id="modeText">屏幕演示</span>
        </div>
      </header>

      <main class="content-scroll">
        <section class="card lamp-card" aria-live="polite">
          <div class="lamp-orb" id="lampOrb">
            <div class="lamp-char" id="lampChar">MORSE</div>
            <div class="lamp-code" id="lampCode">READY</div>
          </div>
          <p class="lamp-status" id="lampStatus"></p>
        </section>

        <section class="card">
          <div class="card-header">
            <span class="card-title">输入文字</span>
            <div class="input-actions">
              <button type="button" class="text-btn" id="clearBtn">清空</button>
              <span class="card-meta" id="charCount">0/${MAX_INPUT_LENGTH}</span>
            </div>
          </div>
          <textarea
            id="morseInput"
            class="morse-input"
            maxlength="${MAX_INPUT_LENGTH}"
            placeholder="输入英文、数字或常用标点，例如 SOS"
            autocomplete="off"
            autocorrect="off"
            spellcheck="false"
          ></textarea>
          <div class="preset-row" id="presetRow"></div>
        </section>

        <section class="card">
          <div class="card-header">
            <span class="card-title">摩斯电码</span>
            <div class="input-actions">
              <button type="button" class="text-btn" id="copyBtn">复制电码</button>
              <span class="card-meta" id="morseMeta">待编码</span>
            </div>
          </div>
          <div class="token-grid" id="tokenGrid"></div>
          <p class="unsupported-note" id="unsupportedNote" hidden></p>
        </section>

        <section class="card">
          <div class="card-header">
            <span class="card-title">发送速度与输出</span>
            <span class="card-meta-accent" id="speedValue"></span>
          </div>
          <div class="slider-row">
            <span class="slider-label">快</span>
            <input
              id="speedSlider"
              class="speed-slider"
              type="range"
              min="${MIN_UNIT_MS}"
              max="${MAX_UNIT_MS}"
              step="10"
            />
            <span class="slider-label">慢</span>
          </div>
          <p class="speed-hint">点 = 1 单位，划 = 3 单位；数值越小，发送越快</p>

          <div class="toggle-grid">
            <button type="button" class="toggle-chip" id="loopToggle">
              <span>循环发送</span>
              <span class="toggle-badge">关</span>
            </button>
            <button type="button" class="toggle-chip" id="soundToggle">
              <span>声音提示</span>
              <span class="toggle-badge">开</span>
            </button>
            <button type="button" class="toggle-chip" id="vibrateToggle">
              <span>震动反馈</span>
              <span class="toggle-badge">关</span>
            </button>
            <button type="button" class="toggle-chip" id="torchToggle">
              <span>手电筒</span>
              <span class="toggle-badge">不可用</span>
            </button>
          </div>
        </section>

        <footer class="footnote">
          <p>国际摩斯电码 · 字母间隔 3 单位 · 单词间隔 7 单位</p>
          <p id="footnoteMode"></p>
        </footer>
      </main>

      <div class="action-bar">
        <button type="button" class="primary-btn" id="primaryBtn">开始发送</button>
        <p class="action-hint" id="actionHint"></p>
      </div>

      <div class="toast" id="toast" role="status" aria-live="polite"></div>
    `;

    this.modePillEl = this.query('#modePill');
    this.modeTextEl = this.query('#modeText');
    this.lampOrbEl = this.query('#lampOrb');
    this.lampCharEl = this.query('#lampChar');
    this.lampCodeEl = this.query('#lampCode');
    this.lampStatusEl = this.query('#lampStatus');
    this.charCountEl = this.query('#charCount');
    this.clearBtnEl = this.query('#clearBtn');
    this.inputEl = this.query('#morseInput');
    this.presetRowEl = this.query('#presetRow');
    this.morseMetaEl = this.query('#morseMeta');
    this.copyBtnEl = this.query('#copyBtn');
    this.tokenGridEl = this.query('#tokenGrid');
    this.unsupportedEl = this.query('#unsupportedNote');
    this.speedValueEl = this.query('#speedValue');
    this.speedSliderEl = this.query('#speedSlider');
    this.loopToggleEl = this.query('#loopToggle');
    this.soundToggleEl = this.query('#soundToggle');
    this.vibrateToggleEl = this.query('#vibrateToggle');
    this.torchToggleEl = this.query('#torchToggle');
    this.primaryBtnEl = this.query('#primaryBtn');
    this.actionHintEl = this.query('#actionHint');
    this.footnoteModeEl = this.query('#footnoteMode');
    this.toastEl = this.query('#toast');

    this.inputEl.value = this.inputText;
    this.speedSliderEl.value = String(this.prefs.unitMs);

    // 创建预设按钮
    for (const preset of PRESET_MESSAGES) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'preset-chip';
      btn.dataset.preset = preset;
      btn.textContent = preset;
      btn.addEventListener('click', () => {
        if (this.playback.isPlaying) {
          return;
        }
        this.inputText = preset;
        this.inputEl.value = preset;
        this.refreshMorse();
      });
      this.presetRowEl.appendChild(btn);
    }
  }

  private bindEvents(): void {
    this.inputEl.addEventListener('input', () => {
      if (this.playback.isPlaying) {
        return;
      }
      this.inputText = this.inputEl.value.slice(0, MAX_INPUT_LENGTH);
      this.refreshMorse();
    });

    this.clearBtnEl.addEventListener('click', () => {
      if (this.playback.isPlaying || this.inputText.length === 0) {
        return;
      }
      this.inputText = '';
      this.inputEl.value = '';
      this.refreshMorse();
    });

    this.copyBtnEl.addEventListener('click', () => {
      if (!this.encoded.morseString) {
        this.showToast('当前没有可复制的摩斯电码');
        return;
      }
      void this.copyText(this.encoded.morseString);
    });

    this.speedSliderEl.addEventListener('input', () => {
      if (this.playback.isPlaying) {
        return;
      }
      this.prefs.unitMs = clampUnitMs(Number(this.speedSliderEl.value));
      savePreferences(this.prefs);
      this.renderSpeedAndToggles();
      this.renderLampStatus();
    });

    this.loopToggleEl.addEventListener('click', () => {
      this.prefs.loop = !this.prefs.loop;
      this.player.setLoop(this.prefs.loop);
      savePreferences(this.prefs);
      this.renderSpeedAndToggles();
      this.renderLampStatus();
    });

    this.soundToggleEl.addEventListener('click', () => {
      this.prefs.soundEnabled = !this.prefs.soundEnabled;
      if (this.prefs.soundEnabled) {
        this.beeper.unlock();
      } else {
        this.beeper.stop();
      }
      savePreferences(this.prefs);
      this.renderSpeedAndToggles();
    });

    this.vibrateToggleEl.addEventListener('click', () => {
      if (!this.capabilities.vibrateSupported) {
        this.showToast('当前设备不支持震动反馈');
        return;
      }
      this.prefs.vibrateEnabled = !this.prefs.vibrateEnabled;
      if (!this.prefs.vibrateEnabled) {
        this.hardware.cancelVibrate();
      }
      savePreferences(this.prefs);
      this.renderSpeedAndToggles();
    });

    this.torchToggleEl.addEventListener('click', () => {
      if (!this.capabilities.torchSupported) {
        this.showToast('当前设备未检测到可用闪光灯，将使用屏幕灯圈演示');
        return;
      }
      this.prefs.useTorch = !this.prefs.useTorch;
      if (!this.prefs.useTorch) {
        this.hardware.forceTorchOff();
      }
      savePreferences(this.prefs);
      this.renderAll();
    });

    this.primaryBtnEl.addEventListener('click', () => {
      this.handlePrimaryAction();
    });

    // 切后台或隐藏页面时立即停止播放并关闭手电筒
    document.addEventListener('visibilitychange', () => {
      if (document.hidden && this.player.isPlaying()) {
        this.player.stop(false);
      }
    });

    window.addEventListener('pagehide', () => {
      if (this.player.isPlaying()) {
        this.player.stop(false);
      }
    });

    if (Capacitor.isNativePlatform()) {
      void App.addListener('appStateChange', ({ isActive }) => {
        if (!isActive && this.player.isPlaying()) {
          this.player.stop(false);
        }
      });
    }
  }

  private handlePrimaryAction(): void {
    if (this.player.isPlaying()) {
      this.player.stop(true);
      return;
    }
    if (this.encoded.pulses.length === 0) {
      this.showToast('请先输入可编码的英文、数字或标点');
      return;
    }

    if (this.prefs.soundEnabled) {
      this.beeper.unlock();
    }
    void this.hardware.setKeepScreenOn(true);
    this.player.start({
      pulses: this.encoded.pulses,
      unitMs: this.prefs.unitMs,
      loop: this.prefs.loop,
    });
  }

  private refreshMorse(): void {
    this.encoded = encodeMorse(this.inputText);
    this.renderInputAndTokens();
    this.renderLampStatus();
  }

  private renderAll(): void {
    this.renderHeaderAndMode();
    this.renderInputAndTokens();
    this.renderSpeedAndToggles();
    this.renderPlaybackState();
  }

  private renderHeaderAndMode(): void {
    const torchActive = this.shouldUseTorch();
    this.modePillEl.classList.toggle('is-torch', torchActive);
    this.modeTextEl.textContent = torchActive ? '手电筒' : '屏幕演示';

    if (torchActive) {
      this.footnoteModeEl.textContent = '发送时请将手机背面朝向接收者';
    } else if (this.capabilities.torchSupported) {
      this.footnoteModeEl.textContent = '已手动关闭闪光灯，当前为屏幕灯圈模式';
    } else {
      this.footnoteModeEl.textContent = '当前为屏幕灯圈演示模式（安装 Android 客户端可控制闪光灯）';
    }
  }

  private renderInputAndTokens(): void {
    this.charCountEl.textContent = `${this.inputText.length}/${MAX_INPUT_LENGTH}`;
    this.clearBtnEl.disabled = this.playback.isPlaying || this.inputText.length === 0;
    this.copyBtnEl.disabled = this.encoded.morseString.length === 0;
    this.morseMetaEl.textContent =
      this.encoded.pulses.length > 0 ? `${this.encoded.codeTokenCount} 个码组` : '待编码';

    const presetButtons = this.presetRowEl.querySelectorAll<HTMLButtonElement>('.preset-chip');
    presetButtons.forEach((btn) => {
      btn.classList.toggle('is-selected', btn.dataset.preset === this.inputText.trim().toUpperCase());
      btn.disabled = this.playback.isPlaying;
    });

    this.tokenGridEl.innerHTML = '';
    if (this.encoded.tokens.length === 0) {
      const empty = document.createElement('p');
      empty.className = 'token-empty';
      empty.textContent = '输入文字后，这里会显示对应的点划码组';
      this.tokenGridEl.appendChild(empty);
    } else {
      this.encoded.tokens.forEach((token, idx) => {
        if (token.isWordGap) {
          const gap = document.createElement('span');
          gap.className = 'token-gap';
          gap.dataset.index = String(idx);
          gap.textContent = '/';
          this.tokenGridEl.appendChild(gap);
        } else {
          const item = document.createElement('div');
          item.className = 'token-item';
          item.dataset.index = String(idx);

          const ch = document.createElement('span');
          ch.className = 'token-char';
          ch.textContent = token.char;

          const code = document.createElement('span');
          code.className = 'token-code';
          code.textContent = token.code;

          item.appendChild(ch);
          item.appendChild(code);
          this.tokenGridEl.appendChild(item);
        }
      });
    }

    if (this.encoded.unsupportedCount > 0) {
      this.unsupportedEl.hidden = false;
      this.unsupportedEl.textContent = `已忽略 ${this.encoded.unsupportedCount} 个不支持的字符；目前支持英文、数字和常用标点`;
    } else {
      this.unsupportedEl.hidden = true;
    }

    this.highlightActiveToken();
  }

  private renderSpeedAndToggles(): void {
    const wpm = unitMsToWpm(this.prefs.unitMs);
    this.speedValueEl.textContent = `${this.prefs.unitMs} ms / 单位 · ~${wpm} WPM`;
    this.speedSliderEl.disabled = this.playback.isPlaying;

    this.applyToggleVisual(this.loopToggleEl, this.prefs.loop, this.prefs.loop ? '开' : '关');
    this.applyToggleVisual(
      this.soundToggleEl,
      this.prefs.soundEnabled,
      this.prefs.soundEnabled ? '开' : '关'
    );
    this.applyToggleVisual(
      this.vibrateToggleEl,
      this.prefs.vibrateEnabled && this.capabilities.vibrateSupported,
      this.capabilities.vibrateSupported ? (this.prefs.vibrateEnabled ? '开' : '关') : '不支持',
      !this.capabilities.vibrateSupported
    );
    this.applyToggleVisual(
      this.torchToggleEl,
      this.shouldUseTorch(),
      this.capabilities.torchSupported ? (this.prefs.useTorch ? '开' : '关') : '不可用',
      !this.capabilities.torchSupported
    );
  }

  private applyToggleVisual(
    el: HTMLButtonElement,
    isOn: boolean,
    badgeText: string,
    disabled = false
  ): void {
    el.classList.toggle('is-on', isOn);
    el.disabled = disabled;
    const badge = el.querySelector('.toggle-badge');
    if (badge) {
      badge.textContent = badgeText;
    }
  }

  private renderPlaybackState(): void {
    const { isPlaying, lightOn, activeTokenIndex, isLoopGap } = this.playback;

    this.lampOrbEl.classList.toggle('is-on', lightOn);

    let charText = 'MORSE';
    let codeText = 'READY';
    if (isPlaying) {
      if (isLoopGap) {
        charText = '↻';
        codeText = 'NEXT CYCLE';
      } else if (activeTokenIndex >= 0 && activeTokenIndex < this.encoded.tokens.length) {
        const token = this.encoded.tokens[activeTokenIndex];
        charText = token.isWordGap ? '/' : token.char;
        codeText =
          token.isWordGap || token.code.length === 0
            ? 'WORD GAP'
            : formatSpacedMorse(token.code, true);
      } else {
        charText = 'MORSE';
        codeText = 'SENDING';
      }
    }

    this.lampCharEl.textContent = charText;
    this.lampCharEl.classList.toggle('is-single', charText.length === 1);
    this.lampCodeEl.textContent = codeText;

    this.inputEl.disabled = isPlaying;
    this.clearBtnEl.disabled = isPlaying || this.inputText.length === 0;
    this.speedSliderEl.disabled = isPlaying;
    this.presetRowEl.querySelectorAll<HTMLButtonElement>('.preset-chip').forEach((btn) => {
      btn.disabled = isPlaying;
    });

    this.primaryBtnEl.classList.toggle('is-playing', isPlaying);
    if (isPlaying) {
      this.primaryBtnEl.textContent = '停止发送';
      this.actionHintEl.textContent = this.shouldUseTorch()
        ? '再点一次立即停止，手电筒会自动关闭'
        : '再点一次立即停止演示';
    } else if (this.shouldUseTorch()) {
      this.primaryBtnEl.textContent = this.prefs.loop ? '循环发送' : '开始发送';
      this.actionHintEl.textContent = '发送期间自动保持屏幕常亮，切后台自动熄灯';
    } else {
      this.primaryBtnEl.textContent = this.prefs.loop ? '循环演示' : '屏幕演示';
      this.actionHintEl.textContent = this.capabilities.torchSupported
        ? '当前仅启用屏幕/声音输出，可在上方重新打开手电筒'
        : '当前设备无硬件闪光灯，将使用屏幕灯圈演示节奏';
    }

    this.renderLampStatus();
    this.highlightActiveToken();
  }

  private renderLampStatus(): void {
    if (this.playback.isPlaying) {
      const cycleSuffix = this.prefs.loop ? ` · 第 ${this.playback.cycleCount} 轮` : '';
      this.lampStatusEl.textContent = `正在发送 · ${this.prefs.unitMs} ms / 单位${cycleSuffix}`;
      return;
    }
    if (this.encoded.pulses.length === 0) {
      this.lampStatusEl.textContent = '输入文字后点击开始发送';
      return;
    }
    const duration = formatDuration(estimateDurationMs(this.encoded.totalUnits, this.prefs.unitMs));
    const loopHint = this.prefs.loop ? ' · 循环模式' : '';
    this.lampStatusEl.textContent = `预计 ${duration} · ${this.encoded.codeTokenCount} 个码组${loopHint}`;
  }

  private highlightActiveToken(): void {
    const activeIdx = this.playback.isPlaying ? this.playback.activeTokenIndex : -1;
    const nodes = this.tokenGridEl.querySelectorAll<HTMLElement>('[data-index]');
    nodes.forEach((node) => {
      node.classList.toggle('is-active', Number(node.dataset.index) === activeIdx);
    });
  }

  private async copyText(text: string): Promise<void> {
    try {
      if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
        await navigator.clipboard.writeText(text);
        this.showToast('已复制摩斯电码');
        return;
      }
    } catch {
      // 回退到临时输入框复制
    }
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    try {
      document.execCommand('copy');
      this.showToast('已复制摩斯电码');
    } catch {
      this.showToast('复制失败，请手动选择');
    } finally {
      document.body.removeChild(ta);
    }
  }

  private showToast(message: string): void {
    this.toastEl.textContent = message;
    this.toastEl.classList.add('is-visible');
    if (this.toastTimer !== null) {
      window.clearTimeout(this.toastTimer);
    }
    this.toastTimer = window.setTimeout(() => {
      this.toastEl.classList.remove('is-visible');
      this.toastTimer = null;
    }, 2200);
  }

  private query<T extends HTMLElement>(selector: string): T {
    const el = this.root.querySelector<T>(selector);
    if (!el) {
      throw new Error(`Missing required element: ${selector}`);
    }
    return el;
  }
}

const appRoot = document.getElementById('app');
if (appRoot) {
  new MorseLightApp(appRoot);
}
