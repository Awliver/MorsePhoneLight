package io.morselight.app;

import android.graphics.Color;
import android.os.Bundle;
import android.view.Window;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    private static final int DARK_SURFACE_COLOR = Color.parseColor("#0B0F14");

    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(MorseHardwarePlugin.class);
        super.onCreate(savedInstanceState);
        applyDarkSystemBars();
    }

    private void applyDarkSystemBars() {
        Window window = getWindow();
        if (window == null) {
            return;
        }
        window.setStatusBarColor(DARK_SURFACE_COLOR);
        window.setNavigationBarColor(DARK_SURFACE_COLOR);
        WindowInsetsControllerCompat controller =
            WindowCompat.getInsetsController(window, window.getDecorView());
        if (controller != null) {
            controller.setAppearanceLightStatusBars(false);
            controller.setAppearanceLightNavigationBars(false);
        }
    }
}
