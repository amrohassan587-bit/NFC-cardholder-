package com.nfccardholder.app;

import android.app.KeyguardManager;
import android.content.Context;
import android.content.SharedPreferences;
import android.os.Build;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyPermanentlyInvalidatedException;
import android.security.keystore.KeyProperties;
import android.util.Base64;
import android.util.Log;

import androidx.biometric.BiometricManager;
import androidx.biometric.BiometricPrompt;
import androidx.core.content.ContextCompat;
import androidx.fragment.app.FragmentActivity;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import org.json.JSONObject;

import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import java.security.KeyStore;
import java.util.Collections;
import java.util.HashSet;
import java.util.Iterator;
import java.util.Set;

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
 * identity (fingerprint, face or the device PIN).
 *
 * Each card is encrypted into its own SharedPreferences entry, so deleting a
 * card only has to drop that entry: the ciphertext disappears immediately
 * without the key and without asking for a fingerprint.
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
    /** Legacy single-blob payload, migrated to per-card entries on first use. */
    private static final String PREF_PAYLOAD = "payload";
    private static final String PREF_CARD_PREFIX = "card:";
    /** Card ids removed while only the legacy blob existed; stripped on migration. */
    private static final String PREF_PENDING = "pending_delete";
    private static final String TRANSFORMATION = "AES/GCM/NoPadding";
    private static final int GCM_TAG_BITS = 128;
    private static final int AUTH_WINDOW_SECONDS = 30;

    private SharedPreferences prefs() {
        return getContext().getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
    }

    private Set<String> cardIds() {
        Set<String> ids = new HashSet<>();
        for (String key : prefs().getAll().keySet()) {
            if (key.startsWith(PREF_CARD_PREFIX)) {
                ids.add(key.substring(PREF_CARD_PREFIX.length()));
            }
        }
        return ids;
    }

    private Set<String> pendingDeletes() {
        try {
            Set<String> stored = prefs().getStringSet(PREF_PENDING, Collections.emptySet());
            return stored == null ? new HashSet<>() : new HashSet<>(stored);
        } catch (Exception e) {
            return new HashSet<>();
        }
    }

    private boolean hasPayload() {
        if (!cardIds().isEmpty()) return true;
        String legacy = prefs().getString(PREF_PAYLOAD, null);
        return legacy != null && !legacy.isEmpty();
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
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
            // Enrolling a new fingerprint or face would otherwise destroy the key and
            // silently make every saved card number and CVV undecryptable.
            spec.setInvalidatedByBiometricEnrollment(false);
        }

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

    private void deleteKey() {
        try {
            KeyStore keyStore = KeyStore.getInstance(ANDROID_KEYSTORE);
            keyStore.load(null);
            if (keyStore.containsAlias(KEY_ALIAS)) keyStore.deleteEntry(KEY_ALIAS);
            Log.w(TAG, "deleted an invalidated Keystore key");
        } catch (Exception e) {
            Log.w(TAG, "could not delete the invalidated key", e);
        }
    }

    private boolean isInvalidated(Throwable error) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.N) return false;
        for (Throwable t = error; t != null; t = t.getCause()) {
            if (t instanceof KeyPermanentlyInvalidatedException) return true;
        }
        return false;
    }

    /** Reports a crypto failure, distinguishing a wiped security key from a plain error. */
    private void cryptoFailed(PluginCall call, Exception error) {
        if (isInvalidated(error)) {
            deleteKey();
            fail(call, "KEY_INVALIDATED");
            return;
        }
        Log.e(TAG, "vault crypto failed", error);
        fail(call, "CIPHER_FAILED");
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

    /** The Keystore only accepts Class 3 biometrics, so strong is what matters here. */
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

    /** Encrypts {"version":1,"cards":{"<id>":{"number","cvv"}}} with the Keystore key. */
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
            migrateLegacy(key);
            JSONObject incoming = new JSONObject(value);
            JSONObject cards = incoming.optJSONObject("cards");
            if (cards == null) cards = new JSONObject();

            Set<String> pending = pendingDeletes();
            SharedPreferences.Editor editor = prefs().edit();
            for (String id : cardIds()) {
                // A merge keeps entries for cards that are locked right now; a full
                // save replaces everything. Both honour queued deletions.
                if (!merge || pending.contains(id)) editor.remove(PREF_CARD_PREFIX + id);
            }
            Iterator<String> it = cards.keys();
            while (it.hasNext()) {
                String id = it.next();
                if (pending.contains(id)) continue;
                JSONObject secret = cards.optJSONObject(id);
                if (secret == null) continue;
                byte[] payload = encrypt(key, secret.toString());
                editor.putString(PREF_CARD_PREFIX + id, Base64.encodeToString(payload, Base64.NO_WRAP));
            }
            editor.remove(PREF_PENDING);
            editor.apply();
            Log.d(TAG, "save: encrypted " + cards.length() + " card(s) (merged=" + merge + ")");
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
            resolveEmpty(call);
            return;
        }
        final FragmentActivity activity = (FragmentActivity) getActivity();
        if (activity == null) {
            fail(call, "NO_ACTIVITY");
            return;
        }
        activity.runOnUiThread(() -> authenticate(activity, reason, call, () -> {
            SecretKey key = ensureKey();
            migrateLegacy(key);
            JSONObject cards = new JSONObject();
            Exception firstFailure = null;
            for (String id : cardIds()) {
                String stored = prefs().getString(PREF_CARD_PREFIX + id, null);
                if (stored == null) continue;
                try {
                    cards.put(id, new JSONObject(decrypt(key, Base64.decode(stored, Base64.NO_WRAP))));
                } catch (Exception e) {
                    Log.w(TAG, "load: could not decrypt card " + id, e);
                    if (firstFailure == null) firstFailure = e;
                }
            }
            if (cards.length() == 0 && firstFailure != null) {
                // The key was reset (e.g. a new biometric was enrolled): drop the
                // unreadable ciphertext so the app can ask for the details again or
                // restore an encrypted backup.
                cryptoFailed(call, firstFailure);
                return;
            }
            JSONObject out = new JSONObject();
            out.put("version", 1);
            out.put("cards", cards);
            JSObject ret = new JSObject();
            ret.put("ok", true);
            ret.put("value", out.toString());
            ret.put("empty", cards.length() == 0);
            Log.d(TAG, "load: decrypted " + cards.length() + " card(s)");
            call.resolve(ret);
        }));
    }

    /**
     * Deletes the encrypted number and CVV of removed cards.
     *
     * No fingerprint is needed: this only drops ciphertext entries, it never
     * touches the key. A leftover legacy blob is handled by queueing the ids so
     * the next authenticated save/load strips them during migration.
     */
    @PluginMethod
    public void forget(PluginCall call) {
        JSArray ids = call.getArray("ids");
        if (ids == null) {
            fail(call, "BAD_INPUT");
            return;
        }
        SharedPreferences.Editor editor = prefs().edit();
        Set<String> pending = pendingDeletes();
        boolean legacy = prefs().getString(PREF_PAYLOAD, null) != null;
        int removed = 0;
        for (int i = 0; i < ids.length(); i += 1) {
            String id = ids.optString(i, null);
            if (id == null || id.isEmpty()) continue;
            editor.remove(PREF_CARD_PREFIX + id);
            if (legacy) pending.add(id);
            removed += 1;
        }
        if (!pending.isEmpty()) editor.putStringSet(PREF_PENDING, pending);
        editor.apply();
        Log.d(TAG, "forget: removed ciphertext for " + removed + " card(s)");
        JSObject ret = new JSObject();
        ret.put("ok", true);
        call.resolve(ret);
    }

    @PluginMethod
    public void clear(PluginCall call) {
        try {
            SharedPreferences.Editor editor = prefs().edit();
            for (String key : prefs().getAll().keySet()) editor.remove(key);
            editor.apply();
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

    /**
     * Shows the biometric prompt first and runs {@code action} only on success.
     *
     * The device credential is deliberately kept out of the first prompt: on many
     * phones a prompt that allows "biometric OR device credential" opens on the
     * PIN page, which makes fingerprint/face look broken. Instead the PIN is the
     * explicit "Use PIN" button (and the only prompt when no strong biometric is
     * enrolled).
     */
    private void authenticate(FragmentActivity activity, String reason, PluginCall call, VaultAction action) {
        boolean biometric = biometricReady();
        boolean credential = deviceSecure();

        if (!biometric && !credential) {
            fail(call, "NO_AUTHENTICATION");
            return;
        }
        if (!biometric) {
            showCredentialPrompt(activity, reason, call, action);
            return;
        }

        BiometricPrompt prompt = new BiometricPrompt(activity, ContextCompat.getMainExecutor(activity),
                new BiometricPrompt.AuthenticationCallback() {
                    @Override
                    public void onAuthenticationSucceeded(BiometricPrompt.AuthenticationResult result) {
                        try {
                            action.run();
                        } catch (Exception e) {
                            Log.e(TAG, "vault action failed after authentication", e);
                            cryptoFailed(call, e);
                        }
                    }

                    @Override
                    public void onAuthenticationError(int errorCode, CharSequence errString) {
                        Log.w(TAG, "auth error code=" + errorCode + " msg=" + errString);
                        boolean wantsPin = errorCode == BiometricPrompt.ERROR_NEGATIVE_BUTTON
                                || errorCode == BiometricPrompt.ERROR_NO_BIOMETRICS
                                || errorCode == BiometricPrompt.ERROR_HW_NOT_PRESENT
                                || errorCode == BiometricPrompt.ERROR_HW_UNAVAILABLE;
                        if (wantsPin && credential) {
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
                .setAllowedAuthenticators(BiometricManager.Authenticators.BIOMETRIC_STRONG)
                .setNegativeButtonText(credential ? "Use PIN" : "Cancel");

        try {
            prompt.authenticate(info.build());
        } catch (Exception e) {
            Log.e(TAG, "could not show biometric prompt", e);
            if (credential) showCredentialPrompt(activity, reason, call, action);
            else fail(call, "PROMPT_FAILED");
        }
    }

    /** PIN / pattern / password path (explicit fallback, or no strong biometric). */
    private void showCredentialPrompt(FragmentActivity activity, String reason, PluginCall call, VaultAction action) {
        BiometricPrompt prompt = new BiometricPrompt(activity, ContextCompat.getMainExecutor(activity),
                new BiometricPrompt.AuthenticationCallback() {
                    @Override
                    public void onAuthenticationSucceeded(BiometricPrompt.AuthenticationResult result) {
                        try {
                            action.run();
                        } catch (Exception e) {
                            Log.e(TAG, "vault action failed after credential authentication", e);
                            cryptoFailed(call, e);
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
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                info.setAllowedAuthenticators(BiometricManager.Authenticators.DEVICE_CREDENTIAL);
            } else {
                // Device-credential-only prompts are the API 23-29 fallback.
                info.setDeviceCredentialAllowed(true);
            }
            prompt.authenticate(info.build());
        } catch (Exception e) {
            Log.e(TAG, "could not show device-credential prompt", e);
            fail(call, "PROMPT_FAILED");
        }
    }

    /**
     * Moves the old single-blob payload into one encrypted entry per card.
     * Runs after successful authentication, because reading the blob needs the key.
     */
    private void migrateLegacy(SecretKey key) {
        String stored = prefs().getString(PREF_PAYLOAD, null);
        if (stored == null) return;
        try {
            JSONObject legacy = new JSONObject(decrypt(key, Base64.decode(stored, Base64.NO_WRAP)));
            JSONObject cards = legacy.optJSONObject("cards");
            Set<String> pending = pendingDeletes();
            SharedPreferences.Editor editor = prefs().edit();
            if (cards != null) {
                Iterator<String> it = cards.keys();
                while (it.hasNext()) {
                    String id = it.next();
                    if (pending.contains(id)) continue;
                    JSONObject secret = cards.optJSONObject(id);
                    if (secret == null) continue;
                    byte[] payload = encrypt(key, secret.toString());
                    editor.putString(PREF_CARD_PREFIX + id, Base64.encodeToString(payload, Base64.NO_WRAP));
                }
            }
            editor.remove(PREF_PAYLOAD);
            editor.remove(PREF_PENDING);
            editor.apply();
            Log.d(TAG, "migrateLegacy: split vault payload into per-card entries");
        } catch (Exception e) {
            Log.w(TAG, "migrateLegacy: could not read the old vault payload", e);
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

    private void resolveEmpty(PluginCall call) {
        JSObject ret = new JSObject();
        ret.put("ok", true);
        ret.put("value", "");
        ret.put("empty", true);
        call.resolve(ret);
    }

    private void fail(PluginCall call, String error) {
        JSObject ret = new JSObject();
        ret.put("ok", false);
        ret.put("error", error);
        call.resolve(ret);
    }
}
