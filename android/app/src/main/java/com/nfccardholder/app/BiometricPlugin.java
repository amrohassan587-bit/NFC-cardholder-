package com.nfccardholder.app;

import android.app.KeyguardManager;
import android.content.Context;
import android.content.pm.PackageManager;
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
import java.util.concurrent.atomic.AtomicBoolean;

/**
 * Biometric / device-credential bridge.
 *
 * The prompt is biometric-first: it asks for a fingerprint or face and only
 * offers the device PIN as an explicit fallback, because a prompt that starts
 * with the credential page makes a face or fingerprint unlock feel impossible.
 * BIOMETRIC_WEAK accepts fingerprints (strong) and face unlock (weak) alike.
 * DEVICE_CREDENTIAL as an authenticator is only supported on Android 11+.
 */
@CapacitorPlugin(name = "Biometric")
public class BiometricPlugin extends Plugin {
    private static final String TAG = "BiometricPlugin";

    private static final boolean IS_R_OR_ABOVE = Build.VERSION.SDK_INT >= Build.VERSION_CODES.R;

    private static final int BIOMETRIC_ONLY = BiometricManager.Authenticators.BIOMETRIC_WEAK;
    private static final int CREDENTIAL_ONLY = IS_R_OR_ABOVE
            ? BiometricManager.Authenticators.DEVICE_CREDENTIAL
            : (BiometricManager.Authenticators.BIOMETRIC_WEAK
                    | BiometricManager.Authenticators.DEVICE_CREDENTIAL);

    private int canAuthenticate(int authenticators) {
        try {
            return BiometricManager.from(getContext()).canAuthenticate(authenticators);
        } catch (Exception e) {
            Log.e(TAG, "canAuthenticate error", e);
            return BiometricManager.BIOMETRIC_ERROR_UNSUPPORTED;
        }
    }

    private boolean biometricEnrolled() {
        // Either class counts: BIOMETRIC_WEAK covers face unlock on phones where
        // the face is not Class 3, and STRONG covers it where it is.
        return canAuthenticate(BiometricManager.Authenticators.BIOMETRIC_WEAK)
                        == BiometricManager.BIOMETRIC_SUCCESS
                || canAuthenticate(BiometricManager.Authenticators.BIOMETRIC_STRONG)
                        == BiometricManager.BIOMETRIC_SUCCESS;
    }

    private boolean deviceCredentialSet() {
        try {
            KeyguardManager km = (KeyguardManager) getContext().getSystemService(Context.KEYGUARD_SERVICE);
            return km != null && km.isDeviceSecure();
        } catch (Exception e) {
            return false;
        }
    }

    private boolean deviceCredentialAllowed() {
        if (!IS_R_OR_ABOVE) return false;
        return canAuthenticate(BiometricManager.Authenticators.DEVICE_CREDENTIAL)
                == BiometricManager.BIOMETRIC_SUCCESS;
    }

    private boolean hasSystemFeature(String feature) {
        try {
            return getContext().getPackageManager().hasSystemFeature(feature);
        } catch (Exception e) {
            return false;
        }
    }

    /**
     * What this phone can actually do, so the UI can label the button "Use Face
     * ID", "Use fingerprint" or "Enter PIN" instead of guessing.
     */
    @PluginMethod
    public void getMethods(PluginCall call) {
        JSObject ret = new JSObject();
        boolean biometric = biometricEnrolled();
        boolean fingerprint = hasSystemFeature(PackageManager.FEATURE_FINGERPRINT);
        boolean face = hasSystemFeature(PackageManager.FEATURE_FACE);
        boolean credential = deviceCredentialSet();
        boolean strong = canAuthenticate(BiometricManager.Authenticators.BIOMETRIC_STRONG)
                == BiometricManager.BIOMETRIC_SUCCESS;

        ret.put("available", biometric || credential);
        ret.put("biometric", biometric);
        ret.put("fingerprint", fingerprint);
        ret.put("face", face);
        ret.put("deviceCredential", credential);
        ret.put("strong", strong);
        Log.d(TAG, "getMethods -> biometric=" + biometric + " fingerprint=" + fingerprint
                + " face=" + face + " credential=" + credential);
        call.resolve(ret);
    }

    @PluginMethod
    public void isAvailable(PluginCall call) {
        JSObject ret = new JSObject();
        boolean available = biometricEnrolled() || deviceCredentialSet();
        Log.d(TAG, "isAvailable -> " + available);
        ret.put("available", available);
        call.resolve(ret);
    }

    @PluginMethod
    public void authenticate(PluginCall call) {
        final String reason = call.getString("reason", "Confirm your identity");
        final String mode = call.getString("mode", "auto");
        final boolean fallbackToCredential = call.getBoolean("fallbackToCredential", Boolean.TRUE);
        final FragmentActivity activity = (FragmentActivity) getActivity();
        if (activity == null) {
            Log.e(TAG, "authenticate: activity is null");
            resolve(call, false);
            return;
        }

        final boolean biometricOk = biometricEnrolled();
        final boolean credentialOk = deviceCredentialSet() && deviceCredentialAllowed();
        Log.d(TAG, "authenticate requested: mode=" + mode + " biometric=" + biometricOk + " credential=" + credentialOk);

        activity.runOnUiThread(() -> {
            if ("credential".equals(mode)) {
                if (!credentialOk) {
                    resolve(call, false);
                    return;
                }
                showPrompt(activity, call, reason, CREDENTIAL_ONLY, false, null);
                return;
            }
            if (biometricOk) {
                boolean allowPinFallback = fallbackToCredential && credentialOk;
                // Always try the fingerprint/face prompt first, even when the phone
                // reports a PIN: a credential page must never be the first screen.
                showPrompt(activity, call, reason, BIOMETRIC_ONLY, allowPinFallback,
                        allowPinFallback ? () -> showCredentialFallback(activity, call) : null);
                return;
            }
            if (credentialOk) {
                showPrompt(activity, call, reason, CREDENTIAL_ONLY, false, null);
                return;
            }
            resolve(call, false);
        });
    }

    private void showCredentialFallback(FragmentActivity activity, PluginCall call) {
        showPrompt(activity, call, "Enter your device PIN", CREDENTIAL_ONLY, false, null);
    }

    /**
     * Shows one prompt. {@code fallback} runs when the user explicitly asks for
     * the PIN instead (negative button / dismiss), so biometrics stay the
     * default path and the password page is never the first thing seen.
     */
    private void showPrompt(FragmentActivity activity, PluginCall call, String reason,
                            int authenticators, boolean showNegativeButton, Runnable fallback) {
        final Executor executor = ContextCompat.getMainExecutor(activity);
        final AtomicBoolean settled = new AtomicBoolean(false);

        BiometricPrompt prompt = new BiometricPrompt(activity, executor,
                new BiometricPrompt.AuthenticationCallback() {
                    @Override
                    public void onAuthenticationSucceeded(BiometricPrompt.AuthenticationResult result) {
                        Log.d(TAG, "onAuthenticationSucceeded");
                        if (settled.compareAndSet(false, true)) resolve(call, true);
                    }

                    @Override
                    public void onAuthenticationError(int errorCode, CharSequence errString) {
                        Log.w(TAG, "onAuthenticationError code=" + errorCode + " msg=" + errString);
                        if (!settled.compareAndSet(false, true)) return;
                        boolean wantsPin = errorCode == BiometricPrompt.ERROR_NEGATIVE_BUTTON
                                || errorCode == BiometricPrompt.ERROR_NO_BIOMETRICS
                                || errorCode == BiometricPrompt.ERROR_HW_NOT_PRESENT
                                || errorCode == BiometricPrompt.ERROR_HW_UNAVAILABLE;
                        // Only an explicit "Use PIN" (or a phone that turns out to have
                        // no usable biometric) may open the credential page.
                        if (fallback != null && wantsPin) {
                            fallback.run();
                            return;
                        }
                        resolve(call, false);
                    }

                    @Override
                    public void onAuthenticationFailed() {
                        Log.d(TAG, "onAuthenticationFailed (retry allowed)");
                        // keep prompt open; do nothing
                    }
                });

        BiometricPrompt.PromptInfo.Builder infoBuilder = new BiometricPrompt.PromptInfo.Builder()
                .setTitle(reason)
                .setAllowedAuthenticators(authenticators);
        if (authenticators == CREDENTIAL_ONLY) {
            infoBuilder.setSubtitle(IS_R_OR_ABOVE ? "Confirm with your PIN, pattern or password" : "Confirm your identity");
        } else {
            infoBuilder.setSubtitle("Use your fingerprint or face");
            if (showNegativeButton) infoBuilder.setNegativeButtonText("Use PIN");
        }

        try {
            prompt.authenticate(infoBuilder.build());
        } catch (Exception e) {
            Log.e(TAG, "authenticate failed to show prompt", e);
            resolve(call, false);
        }
    }

    private void resolve(PluginCall call, boolean success) {
        JSObject ret = new JSObject();
        ret.put("success", success);
        call.resolve(ret);
    }
}
