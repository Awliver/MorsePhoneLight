import { abilityAccessCtrl, bundleManager, common, PermissionRequestResult, Permissions } from '@kit.AbilityKit';
import { BusinessError } from '@kit.BasicServicesKit';
import { camera } from '@kit.CameraKit';
import { hilog } from '@kit.PerformanceAnalysisKit';

const DOMAIN: number = 0x0000;
const TAG: string = 'MorseTorch';

const CAMERA_PERMISSION: Permissions = 'ohos.permission.CAMERA';
const CAMERA_PERMISSIONS: Array<Permissions> = [CAMERA_PERMISSION];
const ERR_ALL_PERMISSIONS_GRANTED: number = 12100011;
const ERR_PERMISSION_NOT_REVOKED: number = 12100012;

/**
 * 手电筒控制封装。
 * 底层使用 Camera Kit 的 CameraManager，仅切换 TorchMode，不打开相机会话。
 */
export class TorchController {
  private cameraManager: camera.CameraManager | undefined = undefined;
  private supported: boolean = false;
  private initialized: boolean = false;
  private lastErrorCode: number = 0;

  /** 初始化并检测设备是否带手电筒，不需要相机权限 */
  public init(context: common.UIAbilityContext): boolean {
    try {
      this.cameraManager = camera.getCameraManager(context);
      const isSupported: boolean = this.cameraManager.isTorchSupported() === true;
      const isOnModeSupported: boolean = isSupported &&
        this.cameraManager.isTorchModeSupported(camera.TorchMode.ON) === true;
      this.supported = isOnModeSupported;
      this.initialized = true;
      hilog.info(DOMAIN, TAG, 'torch supported: %{public}s', this.supported ? 'true' : 'false');
    } catch (error) {
      const err = error as BusinessError;
      this.cameraManager = undefined;
      this.supported = false;
      this.initialized = false;
      hilog.error(DOMAIN, TAG, 'init failed, code=%{public}d, msg=%{public}s', err.code, err.message);
    }
    return this.supported;
  }

  public isSupported(): boolean {
    return this.initialized && this.supported;
  }

  /** 同步检查当前应用是否已具备相机权限 */
  public hasCameraPermission(): boolean {
    try {
      const bundleInfo: bundleManager.BundleInfo = bundleManager.getBundleInfoForSelfSync(
        bundleManager.BundleFlag.GET_BUNDLE_INFO_WITH_APPLICATION
      );
      const tokenId: number = bundleInfo.appInfo.accessTokenId;
      if (tokenId === 0) {
        return false;
      }
      const atManager: abilityAccessCtrl.AtManager = abilityAccessCtrl.createAtManager();
      const status: abilityAccessCtrl.GrantStatus =
        atManager.checkAccessTokenSync(tokenId, CAMERA_PERMISSION);
      return status === abilityAccessCtrl.GrantStatus.PERMISSION_GRANTED;
    } catch (error) {
      const err = error as BusinessError;
      hilog.error(DOMAIN, TAG, 'check permission failed, code=%{public}d, msg=%{public}s', err.code, err.message);
      return false;
    }
  }

  /**
   * 统一权限申请入口：
   * 1. 先同步校验是否已授权；
   * 2. preferSetting 为 true 时拉起权限设置半模态，并妥善处理 12100011/12100012；
   * 3. 常规弹窗若被系统静默拦截（dialogShownResults 为 false），自动转拉起权限设置半模态。
   */
  public async requestCameraPermission(
    context: common.UIAbilityContext,
    preferSetting: boolean
  ): Promise<boolean> {
    if (this.hasCameraPermission()) {
      return true;
    }
    if (preferSetting) {
      return await this.ensurePermissionOnSetting(context, true);
    }
    return await this.ensurePermission(context, true);
  }

  /** 动态申请相机权限；若之前已被永久拒绝导致未弹窗，则按需自动转入设置半模态 */
  public async ensurePermission(
    context: common.UIAbilityContext,
    allowSettingFallback: boolean = true
  ): Promise<boolean> {
    if (this.hasCameraPermission()) {
      return true;
    }
    try {
      const atManager: abilityAccessCtrl.AtManager = abilityAccessCtrl.createAtManager();
      const result: PermissionRequestResult =
        await atManager.requestPermissionsFromUser(context, CAMERA_PERMISSIONS);
      const granted: boolean = result.authResults.length > 0 &&
        result.authResults[0] === abilityAccessCtrl.GrantStatus.PERMISSION_GRANTED;
      hilog.info(DOMAIN, TAG, 'camera permission granted: %{public}s', granted ? 'true' : 'false');
      if (granted) {
        return true;
      }
      const dialogSuppressed: boolean = result.dialogShownResults !== undefined &&
        result.dialogShownResults.length > 0 &&
        result.dialogShownResults[0] === false;
      if (dialogSuppressed && allowSettingFallback) {
        return await this.ensurePermissionOnSetting(context, false);
      }
      return false;
    } catch (error) {
      const err = error as BusinessError;
      hilog.error(DOMAIN, TAG, 'request permission failed, code=%{public}d, msg=%{public}s', err.code, err.message);
      return this.hasCameraPermission();
    }
  }

  /** 用户首次拒绝后，通过权限设置弹窗再次申请，并兼容 12100011/12100012 */
  public async ensurePermissionOnSetting(
    context: common.UIAbilityContext,
    allowUserFallback: boolean = true
  ): Promise<boolean> {
    if (this.hasCameraPermission()) {
      return true;
    }
    try {
      const atManager: abilityAccessCtrl.AtManager = abilityAccessCtrl.createAtManager();
      const results: Array<abilityAccessCtrl.GrantStatus> =
        await atManager.requestPermissionOnSetting(context, CAMERA_PERMISSIONS);
      const granted: boolean = results.length > 0 &&
        results[0] === abilityAccessCtrl.GrantStatus.PERMISSION_GRANTED;
      hilog.info(DOMAIN, TAG, 'camera permission from setting: %{public}s', granted ? 'true' : 'false');
      return granted;
    } catch (error) {
      const err = error as BusinessError;
      hilog.error(DOMAIN, TAG, 'request permission on setting failed, code=%{public}d', err.code);
      if (err.code === ERR_ALL_PERMISSIONS_GRANTED) {
        return true;
      }
      if (err.code === ERR_PERMISSION_NOT_REVOKED && allowUserFallback) {
        return await this.ensurePermission(context, false);
      }
      return this.hasCameraPermission();
    }
  }

  /**
   * 开/关手电筒。
   * 设备不支持时静默忽略并返回 true（页面会退化为屏幕灯光演示）；
   * 调用失败返回 false，错误码可通过 getLastErrorCode() 获取。
   */
  public setTorch(on: boolean): boolean {
    if (!this.initialized || !this.supported || this.cameraManager === undefined) {
      return true;
    }
    const mode: camera.TorchMode = on ? camera.TorchMode.ON : camera.TorchMode.OFF;
    try {
      this.cameraManager.setTorchMode(mode);
      this.lastErrorCode = 0;
      return true;
    } catch (error) {
      const err = error as BusinessError;
      this.lastErrorCode = err.code;
      hilog.error(DOMAIN, TAG, 'setTorchMode failed, code=%{public}d', err.code);
      return false;
    }
  }

  public getLastErrorCode(): number {
    return this.lastErrorCode;
  }

  /** 退出页面/停止播放时使用，不会向外抛异常 */
  public forceOff(): void {
    this.setTorch(false);
  }
}
