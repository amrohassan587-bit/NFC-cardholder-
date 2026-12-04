package com.nfccardholder.app;

import android.os.Bundle;
import android.view.WindowManager;

import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        // Card numbers, CVVs and backups must not leak through screenshots, the
        // recent-apps thumbnail or screen recording.
        getWindow().setFlags(WindowManager.LayoutParams.FLAG_SECURE, WindowManager.LayoutParams.FLAG_SECURE);
        registerPlugin(NfcPlugin.class);
        registerPlugin(BiometricPlugin.class);
        registerPlugin(SecureVaultPlugin.class);
        registerPlugin(CardScanPlugin.class);
        registerPlugin(CardReaderPlugin.class);
        registerPlugin(BackupPlugin.class);
        registerPlugin(NotificationPlugin.class);
        registerPlugin(HceDemoPlugin.class);
        super.onCreate(savedInstanceState);
    }
}
