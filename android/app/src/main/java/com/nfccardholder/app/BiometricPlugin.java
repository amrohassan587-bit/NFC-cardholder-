package com.nfccardholder.app;

import android.content.Context;
import android.os.Handler;
import android.os.Looper;

import androidx.biometric.BiometricManager;
import androidx.biometric.BiometricPrompt;
import androidx.core.content.ContextCompat;
import androidx.fragment.app.FragmentActivity;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.util.concurrent.Executor;

@CapacitorPlugin(name = "Biometric")
public class BiometricPlugin extends Plugin {
    private static final String TAG = "BiometricPlugin";

    @PluginMethod
    public void isAvailable(PluginCall call) {
        JSObject ret = new JSObject();
        boolean available = false;
        try {
            FragmentActivity activity = (FragmentActivity) getActivity();
            BiometricManager bm = BiometricManager.from(activity);
            int result = bm.canAuthenticate(
                    BiometricManager.Authenticators.BIOMETRIC_WEAK
                            | BiometricManager.Authenticators.DEVICE_CREDENTIAL);
            available = (result == BiometricManager.BIOMETRIC_SUCCESS);
        } catch (Exception ignored) {
        }
        ret.put("available", available);
        call.resolve(ret);
    }

    @PluginMethod
    public void authenticate(PluginCall call) {
        final String reason = call.getString("reason", "Confirm your identity");
        final FragmentActivity activity = (FragmentActivity) getActivity();
        final Executor executor = ContextCompat.getMainExecutor(activity);

        activity.runOnUiThread(() -> {
            BiometricPrompt prompt = new BiometricPrompt(activity, executor,
                    new BiometricPrompt.AuthenticationCallback() {
                        @Override
                        public void onAuthenticationSucceeded(BiometricPrompt.AuthenticationResult result) {
                            JSObject ret = new JSObject();
                            ret.put("success", true);
                            call.resolve(ret);
                        }

                        @Override
                        public void onAuthenticationError(int errorCode, CharSequence errString) {
                            JSObject ret = new JSObject();
                            ret.put("success", false);
                            call.resolve(ret);
                        }

                        @Override
                        public void onAuthenticationFailed() {
                            // keep prompt open; do nothing
                        }
                    });

            BiometricPrompt.PromptInfo info = new BiometricPrompt.PromptInfo.Builder()
                    .setTitle(reason)
                    .setSubtitle("Use your fingerprint, face, or device PIN")
                    .setAllowedAuthenticators(
                            BiometricManager.Authenticators.BIOMETRIC_WEAK
                                    | BiometricManager.Authenticators.DEVICE_CREDENTIAL)
                    .build();

            prompt.authenticate(info);
        });
    }
}