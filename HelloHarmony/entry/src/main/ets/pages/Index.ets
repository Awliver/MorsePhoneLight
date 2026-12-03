import { common } from '@kit.AbilityKit';
import { BusinessError } from '@kit.BasicServicesKit';
import { window } from '@kit.ArkUI';
import { hilog } from '@kit.PerformanceAnalysisKit';
import { HapticController } from '../common/HapticController';
import {
  DEFAULT_UNIT_MS,
  encodeMorse,
  formatDuration,
  formatSpacedMorse,
  MAX_INPUT_LENGTH,
  MAX_UNIT_MS,
  MIN_UNIT_MS,
  MorsePulse,
  MorseResult,
  MorseToken,
  PRESET_MESSAGES,
  unitMsToWpm
} from '../common/MorseCode';
import { MorsePlayer, PlaybackDelegate, PlaybackState } from '../common/MorsePlayer';
import { TorchController } from '../common/TorchController';

const DOMAIN: number = 0x0000;
const TAG: string = 'MorsePage';

@Entry
@Component
struct Index {
  @State inputText: string = 'SOS';
  @State tokens: MorseToken[] = [];
  @State pulses: MorsePulse[] = [];
  @State codeTokenCount: number = 0;
  @State totalUnits: number = 0;
  @State unsupportedCount: number = 0;
  @State isPlaying: boolean = false;
  @State lightOn: boolean = false;
  @State activeToken: number = -1;
  @State cycleCount: number = 0;
  @State isLoopGap: boolean = false;
  @State unitMs: number = DEFAULT_UNIT_MS;
  @State loopEnabled: boolean = false;
  @State vibrateEnabled: boolean = false;
  @State torchSupported: boolean = false;
  @State permissionDenied: boolean = false;
  @State permissionRequesting: boolean = false;

  private torch: TorchController = new TorchController();
  private haptic: HapticController = new HapticController();
  private player: MorsePlayer | undefined = undefined;
  private keepScreenOnTask: Promise<void> = Promise.resolve();
  private pageVisible: boolean = false;
  private presets: string[] = PRESET_MESSAGES;

  aboutToAppear(): void {
    this.initPlayer();
    const context: common.UIAbilityContext | undefined = this.abilityContext();
    if (context !== undefined) {
      this.torchSupported = this.torch.init(context);
    }
    this.refreshMorse();
    this.applySystemBarStyle();
  }

  aboutToDisappear(): void {
    this.stopPlayback(false);
  }

  onPageShow(): void {
    this.pageVisible = true;
    this.syncPermissionState();
  }

  onPageHide(): void {
    this.pageVisible = false;
    this.stopPlayback(false);
  }

  // ---------------- 播放器初始化与数据逻辑 ----------------

  private initPlayer(): void {
    const delegate: PlaybackDelegate = {
      onStateChange: (state: PlaybackState): void => {
        this.isPlaying = state.isPlaying;
        this.lightOn = state.lightOn;
        this.activeToken = state.activeToken;
        this.cycleCount = state.cycleCount;
        this.isLoopGap = state.isLoopGap;
      },
      onSignal: (on: boolean, _pulse: MorsePulse, durationMs: number): boolean => {
        if (!this.torch.setTorch(on)) {
          return false;
        }
        if (this.vibrateEnabled) {
          if (on) {
            this.haptic.vibrate(durationMs);
          } else {
            this.haptic.stop();
          }
        }
        return true;
      },
      onForceOff: (): void => {
        this.torch.forceOff();
        this.haptic.stop();
        this.setKeepScreenOn(false);
      },
      onComplete: (): void => {
        this.toast('发送完成');
      },
      onStop: (announce: boolean): void => {
        if (announce) {
          this.toast('已停止发送');
        }
      },
      onSignalError: (): void => {
        const code: number = this.torch.getLastErrorCode();
        if (code === 7400102) {
          // 7400102 既可能是权限不足，也可能是相机被占用，不能据此断言“未授权”
          this.toast('手电筒不可用，请检查相机权限，或关闭占用相机的应用');
        } else {
          this.toast(`无法控制手电筒（错误码 ${code}）`);
        }
      }
    };
    this.player = new MorsePlayer(delegate);
  }

  private syncPermissionState(): void {
    if (this.torchSupported && this.permissionDenied && this.torch.hasCameraPermission()) {
      this.permissionDenied = false;
    }
  }

  private refreshMorse(): void {
    const result: MorseResult = encodeMorse(this.inputText);
    this.tokens = result.tokens;
    this.pulses = result.pulses;
    this.codeTokenCount = result.codeTokenCount;
    this.totalUnits = result.totalUnits;
    this.unsupportedCount = result.unsupportedCount;
    this.activeToken = -1;
  }

  private handleInputChange(value: string): void {
    if (this.isPlaying || value === this.inputText) {
      return;
    }
    this.inputText = value;
    this.refreshMorse();
  }

  private selectPreset(text: string): void {
    if (this.isPlaying || text === this.inputText) {
      return;
    }
    this.inputText = text;
    this.refreshMorse();
  }

  private toggleLoop(): void {
    this.loopEnabled = !this.loopEnabled;
    if (this.player !== undefined) {
      this.player.setLoop(this.loopEnabled);
    }
  }

  private toggleVibrate(): void {
    this.vibrateEnabled = !this.vibrateEnabled;
    if (!this.vibrateEnabled) {
      this.haptic.stop();
    }
  }

  private async ensureCameraPermission(): Promise<boolean> {
    if (this.torch.hasCameraPermission()) {
      this.permissionDenied = false;
      return true;
    }
    if (this.permissionRequesting) {
      return false;
    }
    const context: common.UIAbilityContext | undefined = this.abilityContext();
    if (context === undefined) {
      this.toast('操作失败，请重试');
      return false;
    }
    this.permissionRequesting = true;
    let granted: boolean = false;
    try {
      granted = await this.torch.requestCameraPermission(context, this.permissionDenied);
    } catch (error) {
      const err = error as BusinessError;
      hilog.error(DOMAIN, TAG, 'request camera permission failed, code=%{public}d', err.code);
      granted = this.torch.hasCameraPermission();
    } finally {
      this.permissionRequesting = false;
    }
    // 无论此时页面是否可见，都先同步授权结果，避免权限状态卡死
    this.permissionDenied = !granted;
    if (!this.pageVisible) {
      return false;
    }
    if (!granted) {
      this.toast('需要相机权限才能打开手电筒');
      return false;
    }
    return true;
  }

  private async handlePrimaryAction(): Promise<void> {
    if (this.isPlaying) {
      this.stopPlayback(true);
      return;
    }
    if (this.pulses.length === 0) {
      this.toast('请先输入可编码的文字');
      return;
    }
    // 相机服务可能在页面创建时尚未就绪，开始前再检测一次
    if (!this.torchSupported) {
      const context: common.UIAbilityContext | undefined = this.abilityContext();
      if (context !== undefined) {
        this.torchSupported = this.torch.init(context);
      }
    }
    if (this.torchSupported) {
      const granted: boolean = await this.ensureCameraPermission();
      if (!granted || !this.pageVisible) {
        return;
      }
    }
    this.startPlayback();
  }

  private async handlePermissionRetry(): Promise<void> {
    if (this.isPlaying) {
      return;
    }
    if (!this.torchSupported) {
      const context: common.UIAbilityContext | undefined = this.abilityContext();
      if (context !== undefined) {
        this.torchSupported = this.torch.init(context);
      }
    }
    if (!this.torchSupported) {
      this.permissionDenied = false;
      return;
    }
    const granted: boolean = await this.ensureCameraPermission();
    if (!granted || !this.pageVisible) {
      return;
    }
    if (this.pulses.length > 0) {
      this.startPlayback();
    } else {
      this.toast('已获得相机权限');
    }
  }

  /**
   * 事件回调入口：兜底处理异步操作的 Promise，
   * 避免未捕获异常导致 permissionRequesting 卡住。
   */
  private runPrimaryAction(): void {
    this.handlePrimaryAction().catch((error: BusinessError) => {
      const err = error as BusinessError;
      this.permissionRequesting = false;
      hilog.error(DOMAIN, TAG, 'primary action failed, code=%{public}d', err.code);
      this.toast('操作失败，请重试');
    });
  }

  private runPermissionRetry(): void {
    this.handlePermissionRetry().catch((error: BusinessError) => {
      const err = error as BusinessError;
      this.permissionRequesting = false;
      hilog.error(DOMAIN, TAG, 'permission retry failed, code=%{public}d', err.code);
      this.toast('操作失败，请重试');
    });
  }

  private startPlayback(): void {
    if (this.pulses.length === 0) {
      this.toast('请先输入可编码的文字');
      return;
    }
    if (this.player === undefined) {
      this.initPlayer();
    }
    this.setKeepScreenOn(true);
    if (this.player !== undefined) {
      this.player.start(this.pulses, this.unitMs, this.loopEnabled);
    }
  }

  private stopPlayback(announce: boolean): void {
    if (this.player !== undefined) {
      this.player.stop(announce);
    }
  }

  // ---------------- 辅助方法 ----------------

  private currentChar(): string {
    if (!this.isPlaying) {
      return 'MORSE';
    }
    if (this.isLoopGap) {
      return '↻';
    }
    if (this.activeToken < 0 || this.activeToken >= this.tokens.length) {
      return 'MORSE';
    }
    const token: MorseToken = this.tokens[this.activeToken];
    return token.isWordGap ? '/' : token.char;
  }

  private currentCode(): string {
    if (!this.isPlaying) {
      return 'READY';
    }
    if (this.isLoopGap) {
      return 'NEXT CYCLE';
    }
    if (this.activeToken < 0 || this.activeToken >= this.tokens.length) {
      return 'SENDING';
    }
    const token: MorseToken = this.tokens[this.activeToken];
    if (token.isWordGap || token.code.length === 0) {
      return 'WORD GAP';
    }
    return formatSpacedMorse(token.code);
  }

  private statusText(): string {
    if (this.isPlaying) {
      const cycleSuffix: string = this.loopEnabled ? ` · 第 ${this.cycleCount} 轮` : '';
      return `正在发送 · ${this.unitMs} ms / 单位${cycleSuffix}`;
    }
    if (this.permissionDenied) {
      return '相机权限未授予，无法控制手电筒';
    }
    if (!this.torchSupported) {
      return '未检测到手电筒，将用屏幕灯圈演示节奏';
    }
    if (this.pulses.length === 0) {
      return '输入文字后点击开始发送';
    }
    const loopSuffix: string = this.loopEnabled ? ' · 循环模式' : '';
    return `预计 ${formatDuration(this.totalUnits * this.unitMs)} · ${this.codeTokenCount} 个码组${loopSuffix}`;
  }

  private actionLabel(): string {
    if (this.isPlaying) {
      return '停止发送';
    }
    if (this.permissionRequesting) {
      return '请求权限中…';
    }
    if (!this.torchSupported) {
      return this.loopEnabled ? '循环演示' : '屏幕演示';
    }
    if (this.permissionDenied) {
      return '授权并发送';
    }
    return this.loopEnabled ? '循环发送' : '开始发送';
  }

  private toast(message: string): void {
    try {
      this.getUIContext().getPromptAction().showToast({ message: message });
    } catch (error) {
      const err = error as BusinessError;
      hilog.warn(DOMAIN, TAG, 'showToast failed, code=%{public}d', err.code);
    }
  }

  private abilityContext(): common.UIAbilityContext | undefined {
    try {
      const context: common.Context | undefined = this.getUIContext().getHostContext();
      if (context === undefined) {
        return undefined;
      }
      return context as common.UIAbilityContext;
    } catch (error) {
      return undefined;
    }
  }

  private setKeepScreenOn(on: boolean): void {
    let resolvedContext: common.Context | undefined = undefined;
    try {
      resolvedContext = this.getUIContext().getHostContext();
    } catch (error) {
      return;
    }
    const context: common.Context | undefined = resolvedContext;
    if (context === undefined) {
      return;
    }
    // 串行执行，确保快速开始/停止时最后一次状态生效
    this.keepScreenOnTask = this.keepScreenOnTask.then((): Promise<void> => {
      return this.applyKeepScreenOn(context, on);
    }).catch((error: BusinessError) => {
      hilog.warn(DOMAIN, TAG, 'setWindowKeepScreenOn failed, code=%{public}d', error.code);
    });
  }

  private async applyKeepScreenOn(context: common.Context, on: boolean): Promise<void> {
    try {
      const win: window.Window = await window.getLastWindow(context);
      await win.setWindowKeepScreenOn(on);
    } catch (error) {
      const err = error as BusinessError;
      hilog.warn(DOMAIN, TAG, 'applyKeepScreenOn failed, code=%{public}d', err.code);
    }
  }

  private applySystemBarStyle(): void {
    const context: common.Context | undefined = this.abilityContext();
    if (context === undefined) {
      return;
    }
    window.getLastWindow(context).then((win: window.Window) => {
      win.setWindowSystemBarProperties({
        statusBarColor: '#0B0F14',
        navigationBarColor: '#0B0F14',
        statusBarContentColor: '#FFFFFF',
        navigationBarContentColor: '#FFFFFF'
      }).catch((error: BusinessError) => {
        hilog.warn(DOMAIN, TAG, 'setWindowSystemBarProperties failed, code=%{public}d', error.code);
      });
    }).catch((error: BusinessError) => {
      hilog.warn(DOMAIN, TAG, 'getLastWindow failed, code=%{public}d', error.code);
    });
  }

  // ---------------- UI ----------------

  @Builder
  buildHeader() {
    Row() {
      Column({ space: 2 }) {
        Text('摩斯手电筒')
          .fontSize(26)
          .fontWeight(FontWeight.Bold)
          .fontColor('#F2F5F8')
        Text('TEXT  →  MORSE  →  LIGHT')
          .fontSize(10)
          .letterSpacing(1.5)
          .fontColor('#66758A')
      }
      .alignItems(HorizontalAlign.Start)

      Blank()

      Row({ space: 6 }) {
        Row()
          .width(7)
          .height(7)
          .borderRadius(3.5)
          .backgroundColor(this.torchSupported ? '#4ADE80' : '#FBBF24')
        Text(this.torchSupported ? '手电筒' : '屏幕演示')
          .fontSize(11)
          .fontColor(this.torchSupported ? '#8CE0AE' : '#F5D98B')
      }
      .padding({ left: 10, right: 10, top: 6, bottom: 6 })
      .backgroundColor('#141C27')
      .borderRadius(20)
      .border({ width: 1, color: '#223042' })
    }
    .width('100%')
    .alignItems(VerticalAlign.Center)
    .padding({ left: 20, right: 20, top: 6, bottom: 12 })
  }

  @Builder
  buildLampCard() {
    Column({ space: 14 }) {
      Stack() {
        Column()
          .width(150)
          .height(150)
          .borderRadius(75)
          .backgroundColor(this.lightOn ? '#FFE082' : '#141C27')
          .border({ width: 2, color: this.lightOn ? '#FFF4C9' : '#263547' })
          .shadow({
            radius: this.lightOn ? 46 : 0,
            color: this.lightOn ? '#B3FFD54F' : '#00000000',
            offsetX: 0,
            offsetY: 0
          })
        Column({ space: 2 }) {
          Text(this.currentChar())
            .fontSize(this.currentChar().length > 1 ? 24 : 46)
            .fontWeight(FontWeight.Bold)
            .fontColor(this.lightOn ? '#332400' : '#8492A6')
          Text(this.currentCode())
            .fontSize(10)
            .letterSpacing(1.5)
            .fontColor(this.lightOn ? '#6B5200' : '#5D6B80')
        }
      }
      .width(150)
      .height(150)

      Text(this.statusText())
        .fontSize(12)
        .fontColor('#8B98AB')
        .textAlign(TextAlign.Center)
        .width('100%')
    }
    .width('100%')
    .padding({ top: 22, bottom: 18 })
    .backgroundColor('#111923')
    .borderRadius(24)
    .border({ width: 1, color: '#1E2A39' })
  }

  @Builder
  buildPermissionBanner() {
    Row({ space: 10 }) {
      Text('!')
        .width(26)
        .height(26)
        .fontSize(15)
        .fontWeight(FontWeight.Bold)
        .fontColor('#2A1114')
        .backgroundColor('#FF9E9E')
        .borderRadius(13)
        .textAlign(TextAlign.Center)

      Column({ space: 2 }) {
        Text('未获得相机权限')
          .fontSize(13)
          .fontWeight(FontWeight.Medium)
          .fontColor('#FFD6D0')
        Text('手电筒控制需要 CAMERA 权限')
          .fontSize(11)
          .fontColor('#A8959A')
      }
      .alignItems(HorizontalAlign.Start)
      .layoutWeight(1)

      Text('重试')
        .fontSize(12)
        .fontColor('#FFB4A2')
        .padding({ left: 12, right: 12, top: 7, bottom: 7 })
        .backgroundColor('#3A2025')
        .borderRadius(14)
        .onClick(() => {
          this.runPermissionRetry();
        })
    }
    .width('100%')
    .padding(12)
    .backgroundColor('#221519')
    .borderRadius(16)
    .border({ width: 1, color: '#3B2228' })
    .alignItems(VerticalAlign.Center)
  }

  @Builder
  buildInputCard() {
    Column({ space: 12 }) {
      Row() {
        Text('输入文字')
          .fontSize(14)
          .fontWeight(FontWeight.Medium)
          .fontColor('#DCE3EC')
        Blank()
        Text(`${this.inputText.length}/${MAX_INPUT_LENGTH}`)
          .fontSize(11)
          .fontColor('#5D6B80')
      }
      .width('100%')

      TextArea({ text: this.inputText, placeholder: '输入英文、数字或常用标点，例如 SOS' })
        .width('100%')
        .height(92)
        .fontSize(16)
        .fontColor('#F2F5F8')
        .placeholderColor('#5D6B80')
        .caretColor('#FFD54F')
        .backgroundColor('#0C121A')
        .borderRadius(14)
        .padding(12)
        .maxLength(MAX_INPUT_LENGTH)
        .enabled(!this.isPlaying)
        .opacity(this.isPlaying ? 0.55 : 1)
        .onChange((value: string) => {
          this.handleInputChange(value);
        })

      Flex({ wrap: FlexWrap.Wrap }) {
        ForEach(this.presets, (preset: string) => {
          Text(preset)
            .fontSize(12)
            .fontColor('#FFD54F')
            .padding({ left: 12, right: 12, top: 6, bottom: 6 })
            .margin({ right: 8, bottom: 6 })
            .backgroundColor(this.inputText.trim().toUpperCase() === preset ? '#272212' : '#1A2432')
            .borderRadius(14)
            .border({
              width: 1,
              color: this.inputText.trim().toUpperCase() === preset ? '#8C742B' : '#28384B'
            })
            .onClick(() => {
              this.selectPreset(preset);
            })
        }, (preset: string) => preset)
      }
      .width('100%')
    }
    .width('100%')
    .padding(16)
    .backgroundColor('#111923')
    .borderRadius(20)
    .border({ width: 1, color: '#1E2A39' })
  }

  @Builder
  buildMorseCard() {
    Column({ space: 12 }) {
      Row() {
        Text('摩斯电码')
          .fontSize(14)
          .fontWeight(FontWeight.Medium)
          .fontColor('#DCE3EC')
        Blank()
        Text(this.pulses.length > 0 ? `${this.codeTokenCount} 个码组` : '待编码')
          .fontSize(11)
          .fontColor('#5D6B80')
      }
      .width('100%')

      if (this.tokens.length === 0) {
        Text('输入文字后，这里会显示对应的点划码组')
          .fontSize(13)
          .fontColor('#66758A')
          .width('100%')
      } else {
        Flex({ wrap: FlexWrap.Wrap }) {
          ForEach(this.tokens, (token: MorseToken, index: number) => {
            this.buildToken(token, index)
          }, (token: MorseToken) => token.id.toString())
        }
        .width('100%')
      }

      if (this.unsupportedCount > 0) {
        Text(`已忽略 ${this.unsupportedCount} 个不支持的字符；目前支持英文、数字和常用标点`)
          .fontSize(11)
          .fontColor('#D8B26A')
          .width('100%')
      }
    }
    .width('100%')
    .padding(16)
    .backgroundColor('#111923')
    .borderRadius(20)
    .border({ width: 1, color: '#1E2A39' })
  }

  @Builder
  buildToken(token: MorseToken, index: number) {
    if (token.isWordGap) {
      Text('/')
        .fontSize(18)
        .fontWeight(index === this.activeToken ? FontWeight.Bold : FontWeight.Normal)
        .fontColor(index === this.activeToken ? '#FFD54F' : '#4B5B70')
        .padding({ left: 6, right: 6, top: 12, bottom: 4 })
        .margin({ bottom: 6 })
    } else {
      Column({ space: 3 }) {
        Text(token.char)
          .fontSize(10)
          .fontColor(index === this.activeToken ? '#3A2C00' : '#7C8A9E')
        Text(token.code)
          .fontSize(15)
          .fontWeight(FontWeight.Medium)
          .fontColor(index === this.activeToken ? '#2B2100' : '#FFD54F')
      }
      .padding({ left: 8, right: 8, top: 6, bottom: 6 })
      .backgroundColor(index === this.activeToken ? '#FFD54F' : '#0C121A')
      .borderRadius(8)
      .margin({ right: 6, bottom: 6 })
    }
  }

  @Builder
  buildLoopChip() {
    Row() {
      Text('循环发送')
        .fontSize(12)
        .fontWeight(FontWeight.Medium)
        .fontColor(this.loopEnabled ? '#FFE082' : '#8B98AB')
      Blank()
      Text(this.loopEnabled ? '开' : '关')
        .fontSize(10)
        .fontColor(this.loopEnabled ? '#FFE082' : '#66758A')
        .padding({ left: 7, right: 7, top: 2, bottom: 2 })
        .backgroundColor(this.loopEnabled ? '#3A3116' : '#16202C')
        .borderRadius(10)
    }
    .layoutWeight(1)
    .padding({ left: 12, right: 12, top: 10, bottom: 10 })
    .backgroundColor(this.loopEnabled ? '#272212' : '#0C121A')
    .borderRadius(12)
    .border({ width: 1, color: this.loopEnabled ? '#8C742B' : '#1E2A39' })
    .onClick(() => {
      this.toggleLoop();
    })
  }

  @Builder
  buildVibrateChip() {
    Row() {
      Text('震动反馈')
        .fontSize(12)
        .fontWeight(FontWeight.Medium)
        .fontColor(this.vibrateEnabled ? '#FFE082' : '#8B98AB')
      Blank()
      Text(this.vibrateEnabled ? '开' : '关')
        .fontSize(10)
        .fontColor(this.vibrateEnabled ? '#FFE082' : '#66758A')
        .padding({ left: 7, right: 7, top: 2, bottom: 2 })
        .backgroundColor(this.vibrateEnabled ? '#3A3116' : '#16202C')
        .borderRadius(10)
    }
    .layoutWeight(1)
    .padding({ left: 12, right: 12, top: 10, bottom: 10 })
    .backgroundColor(this.vibrateEnabled ? '#272212' : '#0C121A')
    .borderRadius(12)
    .border({ width: 1, color: this.vibrateEnabled ? '#8C742B' : '#1E2A39' })
    .onClick(() => {
      this.toggleVibrate();
    })
  }

  @Builder
  buildSpeedCard() {
    Column({ space: 10 }) {
      Row() {
        Text('发送速度与输出')
          .fontSize(14)
          .fontWeight(FontWeight.Medium)
          .fontColor('#DCE3EC')
        Blank()
        Text(`${this.unitMs} ms / 单位 · ~${unitMsToWpm(this.unitMs)} WPM`)
          .fontSize(11)
          .fontColor('#FFD54F')
      }
      .width('100%')

      Row({ space: 10 }) {
        Text('快')
          .fontSize(11)
          .fontColor('#5D6B80')
        Slider({
          value: this.unitMs,
          min: MIN_UNIT_MS,
          max: MAX_UNIT_MS,
          step: 10,
          style: SliderStyle.OutSet
        })
          .layoutWeight(1)
          .selectedColor('#FFD54F')
          .trackColor('#243040')
          .blockColor('#FFE082')
          .enabled(!this.isPlaying)
          .onChange((value: number) => {
            if (this.isPlaying) {
              return;
            }
            this.unitMs = Math.round(value);
          })
        Text('慢')
          .fontSize(11)
          .fontColor('#5D6B80')
      }
      .width('100%')

      Text('点 = 1 单位，划 = 3 单位；数值越小，发送越快')
        .fontSize(11)
        .fontColor('#5D6B80')
        .width('100%')

      Row({ space: 8 }) {
        this.buildLoopChip()
        this.buildVibrateChip()
      }
      .width('100%')
    }
    .width('100%')
    .padding(16)
    .backgroundColor('#111923')
    .borderRadius(20)
    .border({ width: 1, color: '#1E2A39' })
  }

  @Builder
  buildActionRow() {
    Column({ space: 10 }) {
      Button(this.actionLabel())
        .width('100%')
        .height(54)
        .fontSize(17)
        .fontWeight(FontWeight.Bold)
        .fontColor(this.isPlaying ? '#FFB4A2' : '#181400')
        .backgroundColor(this.isPlaying ? '#2A1B1E' : '#FFD54F')
        .borderRadius(27)
        .border({ width: 1, color: this.isPlaying ? '#4A2B30' : '#FFE082' })
        .onClick(() => {
          this.runPrimaryAction();
        })

      if (this.isPlaying) {
        Text(this.torchSupported ? '再点一次立即停止，手电筒会自动关闭' : '再点一次立即停止演示')
          .fontSize(11)
          .fontColor('#66758A')
      } else if (this.permissionRequesting) {
        Text('正在请求相机权限…')
          .fontSize(11)
          .fontColor('#66758A')
      } else if (!this.torchSupported) {
        Text('当前设备未检测到可用手电筒，点击后将用屏幕灯圈演示节奏')
          .fontSize(11)
          .fontColor('#66758A')
      } else {
        Text('首次发送需要相机权限；手电筒由系统相机服务控制')
          .fontSize(11)
          .fontColor('#66758A')
      }
    }
    .width('100%')
  }

  @Builder
  buildFootnote() {
    Column({ space: 8 }) {
      Divider()
        .width('100%')
        .strokeWidth(0.5)
        .color('#1B2838')
      Text('国际摩斯电码 · 字母间隔 3 单位 · 单词间隔 7 单位')
        .fontSize(10)
        .fontColor('#4F5E72')
        .width('100%')
        .textAlign(TextAlign.Center)
      Text(this.torchSupported ? '发送时请将手机背面朝向接收者' : '当前为屏幕灯圈演示模式')
        .fontSize(10)
        .fontColor('#4F5E72')
        .width('100%')
        .textAlign(TextAlign.Center)
    }
    .width('100%')
    .padding({ top: 6, bottom: 4 })
  }

  build() {
    Column() {
      this.buildHeader()

      Scroll() {
        Column({ space: 14 }) {
          this.buildLampCard()

          if (this.permissionDenied && this.torchSupported) {
            this.buildPermissionBanner()
          }

          this.buildInputCard()
          this.buildMorseCard()
          this.buildSpeedCard()
          this.buildFootnote()
        }
        .width('100%')
        .padding({ left: 18, right: 18, bottom: 16 })
      }
      .layoutWeight(1)
      .scrollBar(BarState.Off)
      .edgeEffect(EdgeEffect.Spring)

      Column() {
        this.buildActionRow()
      }
      .width('100%')
      .padding({ left: 18, right: 18, top: 10, bottom: 14 })
      .backgroundColor('#0B0F14')
      .border({ width: { top: 0.5 }, color: '#1B2838' })
    }
    .width('100%')
    .height('100%')
    .padding({ top: 10 })
    .backgroundColor('#0B0F14')
    .expandSafeArea([SafeAreaType.SYSTEM], [SafeAreaEdge.TOP, SafeAreaEdge.BOTTOM])
  }
}
