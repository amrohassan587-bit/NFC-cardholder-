package com.nfccardholder.app;

import android.content.Context;
import android.os.Build;
import android.util.Log;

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

    // BIOMETRIC_WEAK is a superset of BIOMETRIC_STRONG (fingerprint qualifies), so a
    // single BIOMETRIC_WEAK value accepts both fingerprint and face. Device credential
    // (PIN/pattern/password) as an authenticator is only supported on Android 11+ (R),
    // so on older releases we fall back to biometrics only and provide a Cancel button.
    private static final boolean IS_R_OR_ABOVE =
            Build.VERSION.SDK_INT >= Build.VERSION_CODES.R;
    private static final int AUTHENTICATORS = IS_R_OR_ABOVE
            ? BiometricManager.Authenticators.BIOMETRIC_WEAK
                    | BiometricManager.Authenticators.DEVICE_CREDENTIAL
            : BiometricManager.Authenticators.BIOMETRIC_WEAK;

    @PluginMethod
    public void isAvailable(PluginCall call) {
        JSObject ret = new JSObject();
        boolean available = false;
        int result = -1;
        try {
            FragmentActivity activity = (FragmentActivity) getActivity();
            BiometricManager bm = BiometricManager.from(activity);
            result = bm.canAuthenticate(AUTHENTICATORS);
            available = (result == BiometricManager.BIOMETRIC_SUCCESS);
        } catch (Exception e) {
            Log.e(TAG, "isAvailable error", e);
        }
        Log.d(TAG, "isAvailable -> " + available + " (result=" + result + ")");
        ret.put("available", available);
        call.resolve(ret);
    }

    @PluginMethod
    public void authenticate(PluginCall call) {
        final String reason = call.getString("reason", "Confirm your identity");
        final FragmentActivity activity = (FragmentActivity) getActivity();
        if (activity == null) {
            Log.e(TAG, "authenticate: activity is null");
            JSObject ret = new JSObject();
            ret.put("success", false);
            call.resolve(ret);
            return;
        }
        final Executor executor = ContextCompat.getMainExecutor(activity);

        Log.d(TAG, "authenticate requested: " + reason);

        activity.runOnUiThread(() -> {
            BiometricPrompt prompt = new BiometricPrompt(activity, executor,
                    new BiometricPrompt.AuthenticationCallback() {
                        @Override
                        public void onAuthenticationSucceeded(BiometricPrompt.AuthenticationResult result) {
                            Log.d(TAG, "onAuthenticationSucceeded");
                            JSObject ret = new JSObject();
                            ret.put("success", true);
                            call.resolve(ret);
                        }

                        @Override
                        public void onAuthenticationError(int errorCode, CharSequence errString) {
                            Log.w(TAG, "onAuthenticationError code=" + errorCode + " msg=" + errString);
                            JSObject ret = new JSObject();
                            ret.put("success", false);
                            call.resolve(ret);
                        }

                        @Override
                        public void onAuthenticationFailed() {
                            Log.d(TAG, "onAuthenticationFailed (retry allowed)");
                            // keep prompt open; do nothing
                        }
                    });

            BiometricPrompt.PromptInfo.Builder infoBuilder = new BiometricPrompt.PromptInfo.Builder()
                    .setTitle(reason)
                    .setSubtitle(IS_R_OR_ABOVE
                            ? "Use your fingerprint, face, or device PIN"
                            : "Use your fingerprint or face")
                    .setAllowedAuthenticators(AUTHENTICATORS);
            if (!IS_R_OR_ABOVE) {
                infoBuilder.setNegativeButtonText("Cancel");
            }
            BiometricPrompt.PromptInfo info = infoBuilder.build();

            prompt.authenticate(info);
        });
    }
}