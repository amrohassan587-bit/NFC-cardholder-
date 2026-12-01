package com.nfccardholder.app;

import android.app.Activity;
import android.app.PendingIntent;
import android.content.Intent;
import android.content.IntentFilter;
import android.nfc.NdefMessage;
import android.nfc.NdefRecord;
import android.nfc.NfcAdapter;
import android.nfc.Tag;
import android.os.Bundle;
import android.util.Base64;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import org.json.JSONArray;
import org.json.JSONObject;

import java.nio.charset.StandardCharsets;
import java.util.Arrays;

@CapacitorPlugin(name = "NFC")
public class NfcPlugin extends Plugin {
    private NfcAdapter nfcAdapter;
    private boolean supported;

    @Override
    public void load() {
        Activity activity = getActivity();
        nfcAdapter = NfcAdapter.getDefaultAdapter(activity);
        supported = (nfcAdapter != null);
    }

    @PluginMethod
    public void isSupported(PluginCall call) {
        JSObject ret = new JSObject();
        ret.put("supported", supported);
        call.resolve(ret);
    }

    @PluginMethod
    public void getStatus(PluginCall call) {
        JSObject ret = new JSObject();
        if (!supported) {
            ret.put("status", "NOT_SUPPORTED");
        } else if (nfcAdapter.isEnabled()) {
            ret.put("status", "ENABLED");
        } else {
            ret.put("status", "DISABLED");
        }
        call.resolve(ret);
    }

    @PluginMethod
    public void startScan(PluginCall call) {
        // Android listens passively via foreground dispatch.
        call.resolve();
    }

    @PluginMethod
    public void cancelScan(PluginCall call) {
        call.resolve();
    }

    @Override
    protected void handleOnResume() {
        super.handleOnResume();
        if (!supported || nfcAdapter == null) return;
        Activity activity = getActivity();
        try {
            Intent intent = new Intent(activity, activity.getClass()).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP);
            PendingIntent pi = PendingIntent.getActivity(activity, 0, intent,
                    PendingIntent.FLAG_MUTABLE);
            IntentFilter[] filters = new IntentFilter[] {
                    new IntentFilter(NfcAdapter.ACTION_NDEF_DISCOVERED),
                    new IntentFilter(NfcAdapter.ACTION_TECH_DISCOVERED),
                    new IntentFilter(NfcAdapter.ACTION_TAG_DISCOVERED)
            };
            nfcAdapter.enableForegroundDispatch(activity, pi, filters, null);
        } catch (Exception ignored) {
        }
    }

    @Override
    protected void handleOnPause() {
        super.handleOnPause();
        if (!supported || nfcAdapter == null) return;
        try {
            nfcAdapter.disableForegroundDispatch(getActivity());
        } catch (Exception ignored) {
        }
    }

    @Override
    public void handleOnNewIntent(Intent intent) {
        super.handleOnNewIntent(intent);
        if (!supported || intent == null) return;
        String action = intent.getAction();
        if (!NfcAdapter.ACTION_NDEF_DISCOVERED.equals(action)
                && !NfcAdapter.ACTION_TECH_DISCOVERED.equals(action)
                && !NfcAdapter.ACTION_TAG_DISCOVERED.equals(action)) {
            return;
        }

        JSObject data = new JSObject();
        JSONArray messages = new JSONArray();
        try {
            android.os.Parcelable[] rawMsgs = intent.getParcelableArrayExtra(NfcAdapter.EXTRA_NDEF_MESSAGES);
            if (rawMsgs != null) {
                for (android.os.Parcelable p : rawMsgs) {
                    NdefMessage ndef = (NdefMessage) p;
                    JSONObject msg = new JSONObject();
                    JSONArray records = new JSONArray();
                    for (NdefRecord r : ndef.getRecords()) {
                        JSONObject rec = new JSONObject();
                        try {
                            rec.put("type", new String(r.getType(), StandardCharsets.UTF_8));
                        } catch (Exception ignored) {
                        }
                        try {
                            rec.put("payload", new String(r.getPayload(), StandardCharsets.UTF_8));
                        } catch (Exception ignored) {
                        }
                        records.put(rec);
                    }
                    msg.put("records", records);
                    messages.put(msg);
                }
            }
            if (messages.length() == 0) {
                JSONObject msg = new JSONObject();
                msg.put("records", new JSONArray());
                messages.put(msg);
            }
            data.put("messages", messages);
        } catch (Exception ignored) {
        }

        JSObject tagInfo = new JSObject();
        Tag tag = intent.getParcelableExtra(NfcAdapter.EXTRA_TAG);
        if (tag != null) {
            byte[] id = tag.getId();
            if (id != null) {
                StringBuilder sb = new StringBuilder();
                for (byte b : id) sb.append(String.format("%02X", b));
                tagInfo.put("uid", sb.toString());
            }
            try {
                tagInfo.put("techTypes", new JSONArray(Arrays.asList(tag.getTechList())));
            } catch (Exception ignored) {
            }
        }
        data.put("tagInfo", tagInfo);

        notifyListeners("nfcTag", data);
    }
}
