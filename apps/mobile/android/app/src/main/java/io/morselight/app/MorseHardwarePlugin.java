package io.morselight.app;

import android.app.Activity;
import android.content.Context;
import android.content.pm.PackageManager;
import android.hardware.camera2.CameraAccessException;
import android.hardware.camera2.CameraCharacteristics;
import android.hardware.camera2.CameraManager;
import android.os.Build;
import android.os.VibrationEffect;
import android.os.Vibrator;
import android.os.VibratorManager;
import android.view.WindowManager;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * 原生 Android 硬件控制插件：
 * - 手电筒：基于 Camera2 CameraManager.setTorchMode（Android 6.0+ 无需申请 CAMERA 权限）
 * - 屏幕常亮：WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON
 * - 震动反馈：兼容 Android 6–15（Vibrator / VibratorManager）
 * - 生命周期保护：切后台或销毁时自动熄灭手电筒并取消常亮与震动
 */
@CapacitorPlugin(name = "MorseHardware")
public class MorseHardwarePlugin extends Plugin {

    private final Object torchLock = new Object();
    private CameraManager cameraManager;
    private String torchCameraId;
    private boolean torchCurrentlyOn = false;

    @Override
    public void load() {
        super.load();
        Context context = getContext();
        if (context != null) {
            cameraManager = (CameraManager) context.getSystemService(Context.CAMERA_SERVICE);
            resolveTorchCameraId();
        }
    }

    @PluginMethod
    public void isTorchSupported(PluginCall call) {
        synchronized (torchLock) {
            if (torchCameraId == null) {
                resolveTorchCameraId();
            }
            JSObject result = new JSObject();
            result.put("supported", torchCameraId != null);
            call.resolve(result);
        }
    }

    @PluginMethod
    public void setTorch(PluginCall call) {
        boolean on = Boolean.TRUE.equals(call.getBoolean("on", false));
        JSObject result = new JSObject();

        synchronized (torchLock) {
            if (torchCameraId == null) {
                resolveTorchCameraId();
            }
            if (cameraManager == null || torchCameraId == null) {
                result.put("ok", false);
                result.put("error", "当前设备未检测到可用闪光灯");
                call.resolve(result);
                return;
            }
            try {
                cameraManager.setTorchMode(torchCameraId, on);
                torchCurrentlyOn = on;
                result.put("ok", true);
            } catch (CameraAccessException e) {
                torchCurrentlyOn = false;
                result.put("ok", false);
                result.put("error", describeCameraError(e.getReason()));
            } catch (SecurityException | IllegalArgumentException e) {
                torchCurrentlyOn = false;
                result.put("ok", false);
                result.put("error", "无法访问闪光灯硬件");
            }
        }
        call.resolve(result);
    }

    @PluginMethod
    public void setKeepScreenOn(PluginCall call) {
        boolean enabled = Boolean.TRUE.equals(call.getBoolean("enabled", false));
        applyKeepScreenOn(enabled);
        call.resolve();
    }

    @PluginMethod
    public void vibrate(PluginCall call) {
        int durationMs = call.getInt("durationMs", 80);
        int safeDuration = Math.max(20, Math.min(durationMs, 5000));
        Vibrator vibrator = resolveVibrator();
        if (vibrator != null && vibrator.hasVibrator()) {
            try {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                    vibrator.vibrate(
                        VibrationEffect.createOneShot(safeDuration, VibrationEffect.DEFAULT_AMPLITUDE)
                    );
                } else {
                    vibrateLegacy(vibrator, safeDuration);
                }
            } catch (RuntimeException ignored) {
                // 忽略部分厂商 ROM 省电模式下的震动拒绝
            }
        }
        call.resolve();
    }

    @PluginMethod
    public void cancelVibrate(PluginCall call) {
        cancelVibratorSafely();
        call.resolve();
    }

    @Override
    protected void handleOnPause() {
        super.handleOnPause();
        forceSafeShutdown();
    }

    @Override
    protected void handleOnDestroy() {
        forceSafeShutdown();
        super.handleOnDestroy();
    }

    private void forceSafeShutdown() {
        synchronized (torchLock) {
            if (torchCurrentlyOn && cameraManager != null && torchCameraId != null) {
                try {
                    cameraManager.setTorchMode(torchCameraId, false);
                } catch (CameraAccessException | SecurityException | IllegalArgumentException ignored) {
                    // 后台清理时忽略硬件异常
                }
            }
            torchCurrentlyOn = false;
        }
        cancelVibratorSafely();
        applyKeepScreenOn(false);
    }

    private void applyKeepScreenOn(boolean enabled) {
        Activity activity = getActivity();
        if (activity == null) {
            return;
        }
        activity.runOnUiThread(() -> {
            if (activity.isFinishing() || activity.isDestroyed()) {
                return;
            }
            if (enabled) {
                activity.getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
            } else {
                activity.getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
            }
        });
    }

    private void resolveTorchCameraId() {
        Context context = getContext();
        if (context == null || cameraManager == null) {
            torchCameraId = null;
            return;
        }
        PackageManager pm = context.getPackageManager();
        if (pm == null || !pm.hasSystemFeature(PackageManager.FEATURE_CAMERA_FLASH)) {
            torchCameraId = null;
            return;
        }

        String fallbackCameraId = null;
        try {
            for (String cameraId : cameraManager.getCameraIdList()) {
                CameraCharacteristics chars = cameraManager.getCameraCharacteristics(cameraId);
                Boolean hasFlash = chars.get(CameraCharacteristics.FLASH_INFO_AVAILABLE);
                if (!Boolean.TRUE.equals(hasFlash)) {
                    continue;
                }
                Integer facing = chars.get(CameraCharacteristics.LENS_FACING);
                if (facing != null && facing == CameraCharacteristics.LENS_FACING_BACK) {
                    torchCameraId = cameraId;
                    return;
                }
                if (fallbackCameraId == null) {
                    fallbackCameraId = cameraId;
                }
            }
        } catch (CameraAccessException | IllegalArgumentException e) {
            torchCameraId = null;
            return;
        }
        torchCameraId = fallbackCameraId;
    }

    private Vibrator resolveVibrator() {
        Context context = getContext();
        if (context == null) {
            return null;
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            VibratorManager vm =
                (VibratorManager) context.getSystemService(Context.VIBRATOR_MANAGER_SERVICE);
            return vm != null ? vm.getDefaultVibrator() : null;
        }
        return getLegacyVibrator(context);
    }

    @SuppressWarnings("deprecation")
    private Vibrator getLegacyVibrator(Context context) {
        return (Vibrator) context.getSystemService(Context.VIBRATOR_SERVICE);
    }

    @SuppressWarnings("deprecation")
    private void vibrateLegacy(Vibrator vibrator, int durationMs) {
        vibrator.vibrate(durationMs);
    }

    private void cancelVibratorSafely() {
        Vibrator vibrator = resolveVibrator();
        if (vibrator != null) {
            try {
                vibrator.cancel();
            } catch (RuntimeException ignored) {
                // 忽略异常
            }
        }
    }

    private String describeCameraError(int reason) {
        switch (reason) {
            case CameraAccessException.CAMERA_IN_USE:
            case CameraAccessException.MAX_CAMERAS_IN_USE:
                return "手电筒不可用，请关闭正在占用相机的应用";
            case CameraAccessException.CAMERA_DISABLED:
                return "系统策略已禁用闪光灯";
            case CameraAccessException.CAMERA_DISCONNECTED:
                return "闪光灯设备已断开连接";
            default:
                return "无法控制手电筒（错误码 " + reason + "）";
        }
    }
}
