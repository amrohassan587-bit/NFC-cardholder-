package com.nfccardholder.app;

import android.app.KeyguardManager;
import android.content.Context;
import android.content.SharedPreferences;
import android.os.Build;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.Base64;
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

import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import java.security.KeyStore;
import java.security.SecureRandom;

import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;

/**
 * Encrypted storage for card numbers and CVVs.
 *
 * The AES key is generated inside the Android Keystore and never leaves it. The
 * key is created with {@code setUserAuthenticationRequired(true)}, so the phone
 * refuses to encrypt or decrypt with it until the user has just confirmed their
 * identity (fingerprint, face or, on devices without biometrics, the device
 * PIN). Ciphertext is kept in private SharedPreferences; the plaintext only
 * ever exists in the app's memory.
 *
 * The authentication window is short (30 s) so a reveal or a save is always a
 * fresh confirmation rather than a one-off unlock for the whole session.
 */
@CapacitorPlugin(name = "SecureVault")
public class SecureVaultPlugin extends Plugin {
    private static final String TAG = "SecureVaultPlugin";

    private static final String KEY_ALIAS = "nfc_cardholder_card_vault_v1";
    private static final String ANDROID_KEYSTORE = "AndroidKeyStore";
    private static final String PREFS_NAME = "nfc_cardholder_vault";
    private static final String PREF_PAYLOAD = "payload";
    private static final String TRANSFORMATION = "AES/GCM/NoPadding";
    private static final int GCM_TAG_BITS = 128;
    private static final int AUTH_WINDOW_SECONDS = 30;

    private SharedPreferences prefs() {
        return getContext().getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
    }

    private boolean hasPayload() {
        String value = prefs().getString(PREF_PAYLOAD, null);
        return value != null && !value.isEmpty();
    }

    /** Creates (or loads) the Keystore key. The key material never leaves the phone. */
    private SecretKey ensureKey() throws Exception {
        KeyStore keyStore = KeyStore.getInstance(ANDROID_KEYSTORE);
        keyStore.load(null);
        if (keyStore.containsAlias(KEY_ALIAS)) {
            KeyStore.Entry entry = keyStore.getEntry(KEY_ALIAS, null);
            if (entry instanceof KeyStore.SecretKeyEntry) {
                return ((KeyStore.SecretKeyEntry) entry).getSecretKey();
            }
            keyStore.deleteEntry(KEY_ALIAS);
        }

        KeyGenerator generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, ANDROID_KEYSTORE);
        KeyGenParameterSpec.Builder spec = new KeyGenParameterSpec.Builder(
                KEY_ALIAS,
                KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT)
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                .setKeySize(256)
                .setRandomizedEncryptionRequired(true);

        boolean authBound = false;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            try {
                spec.setUserAuthenticationRequired(true);
                spec.setUserAuthenticationParameters(
                        AUTH_WINDOW_SECONDS,
                        KeyProperties.AUTH_BIOMETRIC_STRONG | KeyProperties.AUTH_DEVICE_CREDENTIAL);
                authBound = true;
            } catch (Exception e) {
                Log.w(TAG, "Keystore rejected the combined authenticator spec, retrying biometric-only", e);
            }
        }
        if (!authBound && Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            // Time-based key: usable for a short window after a successful prompt.
            spec.setUserAuthenticationRequired(true);
            spec.setUserAuthenticationValidityDurationSeconds(AUTH_WINDOW_SECONDS);
            authBound = true;
        }
        if (!authBound) {
            Log.w(TAG, "API " + Build.VERSION.SDK_INT + ": Keystore key cannot be auth-bound");
        }
        generator.init(spec.build());
        Log.d(TAG, "ensureKey: created Keystore key (authBound=" + authBound + ")");
        return generator.generateKey();
    }

    private boolean deviceSecure() {
        try {
            KeyguardManager km = (KeyguardManager) getContext().getSystemService(Context.KEYGUARD_SERVICE);
            return km != null && km.isDeviceSecure();
        } catch (Exception e) {
            return false;
        }
    }

    private int canAuthenticate(int authenticators) {
        try {
            return BiometricManager.from(getContext()).canAuthenticate(authenticators);
        } catch (Exception e) {
            return BiometricManager.BIOMETRIC_ERROR_UNSUPPORTED;
        }
    }

    private boolean biometricReady() {
        return canAuthenticate(BiometricManager.Authenticators.BIOMETRIC_STRONG)
                == BiometricManager.BIOMETRIC_SUCCESS;
    }

    @PluginMethod
    public void status(PluginCall call) {
        JSObject ret = new JSObject();
        ret.put("available", Build.VERSION.SDK_INT >= Build.VERSION_CODES.M);
        ret.put("hasData", hasPayload());
        ret.put("biometric", biometricReady());
        ret.put("deviceCredential", deviceSecure());
        Log.d(TAG, "status -> hasData=" + hasPayload() + " biometric=" + biometricReady());
        call.resolve(ret);
    }

    /** Encrypts {"version":1,"cards":{...}} with the Keystore key and stores it. */
    @PluginMethod
    public void save(final PluginCall call) {
        final String value = call.getString("value", null);
        final String reason = call.getString("reason", "Save your card details securely");
        final boolean merge = call.getBoolean("merge", Boolean.FALSE);
        if (value == null) {
            fail(call, "BAD_INPUT");
            return;
        }
        final FragmentActivity activity = (FragmentActivity) getActivity();
        if (activity == null) {
            fail(call, "NO_ACTIVITY");
            return;
        }
        activity.runOnUiThread(() -> authenticate(activity, reason, call, () -> {
            SecretKey key = ensureKey();
            String toStore = merge ? mergePayload(key, value) : value;
            byte[] payload = encrypt(key, toStore);
            prefs().edit()
                    .putString(PREF_PAYLOAD, Base64.encodeToString(payload, Base64.NO_WRAP))
                    .apply();
            Log.d(TAG, "save: encrypted " + payload.length + " bytes (merged=" + merge + ")");
            JSObject ret = new JSObject();
            ret.put("ok", true);
            call.resolve(ret);
        }));
    }

    /** Prompts once, then decrypts and returns the vault contents. */
    @PluginMethod
    public void load(final PluginCall call) {
        final String reason = call.getString("reason", "Unlock your card details");
        if (!hasPayload()) {
            JSObject ret = new JSObject();
            ret.put("ok", true);
            ret.put("value", "");
            ret.put("empty", true);
            call.resolve(ret);
            return;
        }
        final FragmentActivity activity = (FragmentActivity) getActivity();
        if (activity == null) {
            fail(call, "NO_ACTIVITY");
            return;
        }
        activity.runOnUiThread(() -> authenticate(activity, reason, call, () -> {
            String stored = prefs().getString(PREF_PAYLOAD, null);
            if (stored == null) {
                JSObject ret = new JSObject();
                ret.put("ok", true);
                ret.put("value", "");
                ret.put("empty", true);
                call.resolve(ret);
                return;
            }
            SecretKey key = ensureKey();
            String plain = decrypt(key, Base64.decode(stored, Base64.NO_WRAP));
            JSObject ret = new JSObject();
            ret.put("ok", true);
            ret.put("value", plain);
            ret.put("empty", false);
            Log.d(TAG, "load: decrypted " + plain.length() + " chars");
            call.resolve(ret);
        }));
    }

    @PluginMethod
    public void clear(PluginCall call) {
        try {
            prefs().edit().remove(PREF_PAYLOAD).apply();
            KeyStore keyStore = KeyStore.getInstance(ANDROID_KEYSTORE);
            keyStore.load(null);
            if (keyStore.containsAlias(KEY_ALIAS)) keyStore.deleteEntry(KEY_ALIAS);
            Log.d(TAG, "clear: removed ciphertext and Keystore key");
        } catch (Exception e) {
            Log.w(TAG, "clear failed", e);
        }
        JSObject ret = new JSObject();
        ret.put("ok", true);
        call.resolve(ret);
    }

    // -----------------------------------------------------------------------
    // Authentication + crypto
    // -----------------------------------------------------------------------

    private interface VaultAction {
        void run() throws Exception;
    }

    private interface CredentialAction {
        void run(String reason);
    }

    /**
     * Shows the biometric prompt and runs {@code action} only on success. On
     * Android 10 and older there is no combined biometric + PIN prompt, so the
     * negative button asks for the device PIN explicitly instead.
     */
    private void authenticate(FragmentActivity activity, String reason, PluginCall call, VaultAction action) {
        boolean isR = Build.VERSION.SDK_INT >= Build.VERSION_CODES.R;
        boolean biometric = biometricReady();
        boolean credential = deviceSecure();

        if (!biometric && !credential) {
            fail(call, "NO_AUTHENTICATION");
            return;
        }

        if (!biometric && credential) {
            showCredentialPrompt(activity, reason, call, action);
            return;
        }

        int authenticators = isR
                ? (BiometricManager.Authenticators.BIOMETRIC_STRONG
                        | BiometricManager.Authenticators.DEVICE_CREDENTIAL)
                : BiometricManager.Authenticators.BIOMETRIC_WEAK;

        BiometricPrompt prompt = new BiometricPrompt(activity, ContextCompat.getMainExecutor(activity),
                new BiometricPrompt.AuthenticationCallback() {
                    @Override
                    public void onAuthenticationSucceeded(BiometricPrompt.AuthenticationResult result) {
                        try {
                            action.run();
                        } catch (Exception e) {
                            Log.e(TAG, "vault action failed after authentication", e);
                            fail(call, "CIPHER_FAILED");
                        }
                    }

                    @Override
                    public void onAuthenticationError(int errorCode, CharSequence errString) {
                        Log.w(TAG, "auth error code=" + errorCode + " msg=" + errString);
                        boolean wantsPin = errorCode == BiometricPrompt.ERROR_NEGATIVE_BUTTON
                                || errorCode == BiometricPrompt.ERROR_USER_CANCELED;
                        if (wantsPin && credential && !isR) {
                            showCredentialPrompt(activity, reason, call, action);
                            return;
                        }
                        if (errorCode == BiometricPrompt.ERROR_NEGATIVE_BUTTON
                                || errorCode == BiometricPrompt.ERROR_USER_CANCELED
                                || errorCode == BiometricPrompt.ERROR_CANCELED) {
                            fail(call, "CANCELLED");
                            return;
                        }
                        fail(call, "AUTH_ERROR_" + errorCode);
                    }

                    @Override
                    public void onAuthenticationFailed() {
                        // Wrong finger/face: leave the prompt up for another try.
                    }
                });

        BiometricPrompt.PromptInfo.Builder info = new BiometricPrompt.PromptInfo.Builder()
                .setTitle(reason)
                .setSubtitle("Your card details are encrypted on this phone")
                .setAllowedAuthenticators(authenticators);
        if (!isR) info.setNegativeButtonText("Use PIN");

        try {
            prompt.authenticate(info.build());
        } catch (Exception e) {
            Log.e(TAG, "could not show biometric prompt", e);
            fail(call, "PROMPT_FAILED");
        }
    }

    /** PIN-only path for phones without an enrolled fingerprint or face. */
    private void showCredentialPrompt(FragmentActivity activity, String reason, PluginCall call, VaultAction action) {
        BiometricPrompt prompt = new BiometricPrompt(activity, ContextCompat.getMainExecutor(activity),
                new BiometricPrompt.AuthenticationCallback() {
                    @Override
                    public void onAuthenticationSucceeded(BiometricPrompt.AuthenticationResult result) {
                        try {
                            action.run();
                        } catch (Exception e) {
                            Log.e(TAG, "vault action failed after credential authentication", e);
                            fail(call, "CIPHER_FAILED");
                        }
                    }

                    @Override
                    public void onAuthenticationError(int errorCode, CharSequence errString) {
                        Log.w(TAG, "credential auth error code=" + errorCode + " msg=" + errString);
                        fail(call, "CANCELLED");
                    }
                });

        try {
            BiometricPrompt.PromptInfo.Builder info = new BiometricPrompt.PromptInfo.Builder()
                    .setTitle(reason)
                    .setSubtitle("Confirm with your PIN, pattern or password");
            // Device-credential-only prompts are the API 23-29 fallback.
            info.setDeviceCredentialAllowed(true);
            prompt.authenticate(info.build());
        } catch (Exception e) {
            Log.e(TAG, "could not show device-credential prompt", e);
            fail(call, "PROMPT_FAILED");
        }
    }

    /**
     * Overlays the incoming card entries on top of the stored ones, so saving one
     * new card never drops the details of cards that are currently locked.
     */
    private String mergePayload(SecretKey key, String incoming) throws Exception {
        String stored = prefs().getString(PREF_PAYLOAD, null);
        if (stored == null) return incoming;
        try {
            org.json.JSONObject existing = new org.json.JSONObject(
                    decrypt(key, Base64.decode(stored, Base64.NO_WRAP)));
            org.json.JSONObject next = new org.json.JSONObject(incoming);
            org.json.JSONObject existingCards = existing.optJSONObject("cards");
            org.json.JSONObject nextCards = next.optJSONObject("cards");
            if (existingCards == null || nextCards == null) return incoming;
            java.util.Iterator<String> keys = existingCards.keys();
            while (keys.hasNext()) {
                String id = keys.next();
                if (!nextCards.has(id)) nextCards.put(id, existingCards.get(id));
            }
            next.put("cards", nextCards);
            return next.toString();
        } catch (Exception e) {
            Log.w(TAG, "mergePayload: could not read the stored vault, replacing it", e);
            return incoming;
        }
    }

    private byte[] encrypt(SecretKey key, String plaintext) throws Exception {
        Cipher cipher = Cipher.getInstance(TRANSFORMATION);
        cipher.init(Cipher.ENCRYPT_MODE, key);
        byte[] iv = cipher.getIV();
        byte[] ciphertext = cipher.doFinal(plaintext.getBytes(StandardCharsets.UTF_8));
        ByteBuffer buffer = ByteBuffer.allocate(1 + iv.length + ciphertext.length);
        buffer.put((byte) iv.length);
        buffer.put(iv);
        buffer.put(ciphertext);
        return buffer.array();
    }

    private String decrypt(SecretKey key, byte[] payload) throws Exception {
        ByteBuffer buffer = ByteBuffer.wrap(payload);
        int ivLength = buffer.get() & 0xFF;
        if (ivLength <= 0 || ivLength > 32 || buffer.remaining() <= ivLength) {
            throw new IllegalArgumentException("Vault payload is corrupt");
        }
        byte[] iv = new byte[ivLength];
        buffer.get(iv);
        byte[] ciphertext = new byte[buffer.remaining()];
        buffer.get(ciphertext);
        Cipher cipher = Cipher.getInstance(TRANSFORMATION);
        cipher.init(Cipher.DECRYPT_MODE, key, new GCMParameterSpec(GCM_TAG_BITS, iv));
        return new String(cipher.doFinal(ciphertext), StandardCharsets.UTF_8);
    }

    private void fail(PluginCall call, String error) {
        JSObject ret = new JSObject();
        ret.put("ok", false);
        ret.put("error", error);
        call.resolve(ret);
    }
}
