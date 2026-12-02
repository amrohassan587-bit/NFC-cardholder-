package com.nfccardholder.app;

import android.app.Activity;
import android.content.Intent;
import android.nfc.NdefMessage;
import android.nfc.NdefRecord;
import android.nfc.NfcAdapter;
import android.nfc.Tag;
import android.os.Bundle;
import android.util.Log;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import org.json.JSONArray;
import org.json.JSONObject;

import java.nio.charset.StandardCharsets;
import java.util.Arrays;

/**
 * Native NFC bridge.
 *
 * Listening uses {@link NfcAdapter#enableReaderMode}. Reader mode is the API
 * Android recommends for apps that read tags while in the foreground: it
 * delivers every tag (NDEF or not) straight to the app without the activity /
 * intent-filter dance used by foreground dispatch, so the JS layer simply calls
 * {@code startScan()} when the pay sheet opens and {@code cancelScan()} when it
 * closes.
 *
 * The plugin also keeps a tiny amount of diagnostic state (last UID, how many
 * tags were seen, the last failure) so the app can explain why a tap is not
 * registering instead of leaving the user guessing.
 */
@CapacitorPlugin(name = "NFC")
public class NfcPlugin extends Plugin {
    private static final String TAG = "NfcPlugin";
    private NfcAdapter nfcAdapter;
    private boolean supported;
    private boolean readerActive;
    // True while the pay sheet wants a tag, so reader mode can be restored after
    // the app was paused (screen off, NFC settings, permission dialog, ...).
    private boolean wantReading;

    // Diagnostics: what the most recent tag was and what last went wrong.
    private String lastUid;
    private long lastSeenAt;
    private int tagCount;
    private String lastError;
    private String lastEventSource;

    private final NfcAdapter.ReaderCallback readerCallback = new NfcAdapter.ReaderCallback() {
        @Override
        public void onTagDiscovered(Tag tag) {
            Log.d(TAG, "onTagDiscovered: " + (tag == null ? "null" : "tag present"));
            if (tag == null) return;
            final NdefMessage[] payload = readNdef(tag);
            Activity activity = getActivity();
            if (activity != null) {
                activity.runOnUiThread(() -> emitTag(tag, payload, "reader"));
            } else {
                emitTag(tag, payload, "reader");
            }
        }
    };

    /**
     * Reader mode does not attach NDEF content to the callback, so read it from
     * the tag directly. Runs on the reader thread; any failure just means the
     * tag had no readable NDEF message, which is still a valid tap.
     */
    private NdefMessage[] readNdef(Tag tag) {
        android.nfc.tech.Ndef ndef = android.nfc.tech.Ndef.get(tag);
        if (ndef == null) return null;
        try {
            ndef.connect();
            NdefMessage message = ndef.getNdefMessage();
            return message == null ? null : new NdefMessage[] { message };
        } catch (Exception e) {
            Log.d(TAG, "readNdef: tag has no readable NDEF message");
            return null;
        } finally {
            try {
                ndef.close();
            } catch (Exception ignored) {
                /* best effort */
            }
        }
    }

    @Override
    public void load() {
        Activity activity = getActivity();
        nfcAdapter = activity == null ? null : NfcAdapter.getDefaultAdapter(activity);
        supported = (nfcAdapter != null);
        Log.d(TAG, "load: adapter=" + (nfcAdapter == null ? "null" : nfcAdapter) + " supported=" + supported);
    }

    @PluginMethod
    public void isSupported(PluginCall call) {
        JSObject ret = new JSObject();
        ret.put("supported", supported);
        Log.d(TAG, "isSupported -> " + supported);
        call.resolve(ret);
    }

    @PluginMethod
    public void getStatus(PluginCall call) {
        JSObject ret = new JSObject();
        String status;
        if (!supported || nfcAdapter == null) {
            status = "NOT_SUPPORTED";
        } else if (nfcAdapter.isEnabled()) {
            status = "ENABLED";
        } else {
            status = "DISABLED";
        }
        ret.put("status", status);
        ret.put("reading", readerActive);
        Log.d(TAG, "getStatus -> " + status + " reading=" + readerActive);
        call.resolve(ret);
    }

    /**
     * Everything the in-app diagnostics screen shows: is there an adapter, is
     * the NFC switch on, is reader mode listening right now, and what was the
     * last tag the phone actually delivered.
     */
    @PluginMethod
    public void getDiagnostics(PluginCall call) {
        JSObject ret = new JSObject();
        boolean adapter = supported && nfcAdapter != null;
        ret.put("adapterPresent", adapter);
        ret.put("enabled", adapter && nfcAdapter.isEnabled());
        ret.put("readerActive", readerActive);
        ret.put("lastUid", lastUid == null ? "" : lastUid);
        ret.put("lastSeenAt", lastSeenAt);
        ret.put("tagCount", tagCount);
        ret.put("lastError", lastError == null ? "" : lastError);
        ret.put("lastSource", lastEventSource == null ? "" : lastEventSource);
        Log.d(TAG, "getDiagnostics -> adapter=" + adapter + " enabled=" + (adapter && nfcAdapter.isEnabled())
                + " reading=" + readerActive + " uid=" + (lastUid == null ? "<none>" : lastUid)
                + " count=" + tagCount);
        call.resolve(ret);
    }

    @PluginMethod
    public void startScan(PluginCall call) {
        Activity activity = getActivity();
        if (!supported || nfcAdapter == null || activity == null) {
            lastError = "No NFC adapter on this device";
            Log.d(TAG, "startScan: NFC not supported");
            call.reject("NFC_UNSUPPORTED");
            return;
        }
        if (!nfcAdapter.isEnabled()) {
            lastError = "NFC is switched off in system settings";
            Log.d(TAG, "startScan: NFC is disabled in system settings");
            call.reject("NFC_DISABLED");
            return;
        }
        if (readerActive) {
            call.resolve();
            return;
        }
        wantReading = true;
        if (beginReading(activity)) {
            call.resolve();
        } else {
            call.reject("NFC_ERROR: " + (lastError == null ? "Reader mode did not start" : lastError));
        }
    }

    /**
     * Turns on Android reader mode. Reader mode is what connects the app to the
     * NFC chip inside the phone: the system hands every tag straight to
     * {@link #readerCallback}, with no intent filters involved.
     */
    private boolean beginReading(Activity activity) {
        if (nfcAdapter == null || activity == null) {
            lastError = "No NFC adapter on this device";
            return false;
        }
        if (!nfcAdapter.isEnabled()) {
            lastError = "NFC is switched off in system settings";
            return false;
        }
        if (readerActive) return true;
        try {
            Bundle options = new Bundle();
            options.putInt(NfcAdapter.EXTRA_READER_PRESENCE_CHECK_DELAY, 250);
            int flags = NfcAdapter.FLAG_READER_NFC_A
                    | NfcAdapter.FLAG_READER_NFC_B
                    | NfcAdapter.FLAG_READER_NFC_F
                    | NfcAdapter.FLAG_READER_NFC_V
                    | NfcAdapter.FLAG_READER_NFC_BARCODE
                    // Do not make the platform block on an NDEF check: deliver the
                    // tap immediately and read NDEF ourselves if the tag has any.
                    | NfcAdapter.FLAG_READER_SKIP_NDEF_CHECK;
            nfcAdapter.enableReaderMode(activity, readerCallback, flags, options);
            readerActive = true;
            lastError = null;
            Log.d(TAG, "beginReading: reader mode ENABLED");
            return true;
        } catch (Exception e) {
            readerActive = false;
            lastError = "enableReaderMode failed: " + e.getMessage();
            Log.e(TAG, "beginReading: enableReaderMode failed", e);
            return false;
        }
    }

    @PluginMethod
    public void cancelScan(PluginCall call) {
        wantReading = false;
        stopReading();
        call.resolve();
    }

    @PluginMethod
    public void openSettings(PluginCall call) {
        try {
            Intent intent = new Intent(android.provider.Settings.ACTION_NFC_SETTINGS);
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(intent);
            call.resolve();
        } catch (Exception e) {
            lastError = "Could not open NFC settings: " + e.getMessage();
            Log.e(TAG, "openSettings: could not open NFC settings", e);
            call.reject("NFC_SETTINGS_FAILED");
        }
    }

    private void stopReading() {
        if (!readerActive || nfcAdapter == null) return;
        Activity activity = getActivity();
        try {
            if (activity != null) nfcAdapter.disableReaderMode(activity);
            Log.d(TAG, "stopReading: reader mode DISABLED");
        } catch (Exception e) {
            Log.w(TAG, "stopReading: disableReaderMode failed", e);
        }
        readerActive = false;
    }

    @Override
    protected void handleOnPause() {
        super.handleOnPause();
        stopReading();
    }

    @Override
    protected void handleOnResume() {
        super.handleOnResume();
        // Pick up an adapter change while the app was in the background.
        if (nfcAdapter == null) load();
        // Android drops reader mode when the activity pauses. If the pay screen
        // still wants a tap, reconnect to the NFC chip on the way back in.
        if (wantReading && !readerActive) {
            beginReading(getActivity());
        }
    }

    @Override
    protected void handleOnDestroy() {
        stopReading();
        super.handleOnDestroy();
    }

    /** Cold start from an NFC intent (tag presented while the app was closed). */
    @Override
    public void handleOnNewIntent(Intent intent) {
        super.handleOnNewIntent(intent);
        if (intent == null) return;
        String action = intent.getAction();
        if (!NfcAdapter.ACTION_NDEF_DISCOVERED.equals(action)
                && !NfcAdapter.ACTION_TECH_DISCOVERED.equals(action)
                && !NfcAdapter.ACTION_TAG_DISCOVERED.equals(action)) {
            return;
        }
        Tag tag = intent.getParcelableExtra(NfcAdapter.EXTRA_TAG);
        NdefMessage[] messages = null;
        try {
            android.os.Parcelable[] raw = intent.getParcelableArrayExtra(NfcAdapter.EXTRA_NDEF_MESSAGES);
            if (raw != null) {
                messages = new NdefMessage[raw.length];
                for (int i = 0; i < raw.length; i += 1) {
                    messages[i] = (NdefMessage) raw[i];
                }
            }
        } catch (Exception ignored) {
            /* ignore malformed payloads */
        }
        Log.d(TAG, "handleOnNewIntent: action=" + action);
        emitTag(tag, messages, "intent");
    }

    /** Sends a discovered tag to the JS listeners as an `nfcTag` event. */
    private void emitTag(Tag tag, NdefMessage[] messages, String source) {
        JSObject data = new JSObject();
        JSObject tagInfo = new JSObject();
        if (tag != null) {
            byte[] id = tag.getId();
            if (id != null) {
                StringBuilder sb = new StringBuilder();
                for (byte b : id) sb.append(String.format("%02X", b));
                tagInfo.put("uid", sb.toString());
                lastUid = sb.toString();
            }
            try {
                tagInfo.put("techTypes", new JSONArray(Arrays.asList(tag.getTechList())));
            } catch (Exception ignored) {
                /* tech list is optional */
            }
        }
        tagInfo.put("ndefAvailable", messages != null && messages.length > 0);
        data.put("tagInfo", tagInfo);
        lastSeenAt = System.currentTimeMillis();
        tagCount += 1;
        lastEventSource = source;

        JSONArray outMessages = new JSONArray();
        try {
            if (messages != null) {
                for (NdefMessage ndef : messages) {
                    if (ndef == null) continue;
                    JSONObject msg = new JSONObject();
                    JSONArray records = new JSONArray();
                    for (NdefRecord r : ndef.getRecords()) {
                        JSONObject rec = new JSONObject();
                        try {
                            rec.put("type", new String(r.getType(), StandardCharsets.UTF_8));
                        } catch (Exception ignored) {
                            /* ignore undecodable type */
                        }
                        try {
                            rec.put("payload", new String(r.getPayload(), StandardCharsets.UTF_8));
                        } catch (Exception ignored) {
                            /* ignore undecodable payload */
                        }
                        records.put(rec);
                    }
                    msg.put("records", records);
                    outMessages.put(msg);
                }
            }
        } catch (Exception ignored) {
            /* ignore malformed payloads */
        }
        data.put("messages", outMessages);

        Log.d(TAG, "emitTag: uid=" + tagInfo.optString("uid", "<none>")
                + " ndef=" + tagInfo.optBoolean("ndefAvailable", false));
        notifyListeners("nfcTag", data);
    }
}
