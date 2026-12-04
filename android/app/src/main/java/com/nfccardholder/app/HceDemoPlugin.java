package com.nfccardholder.app;

import android.app.Activity;
import android.content.pm.PackageManager;
import android.nfc.NfcAdapter;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * Switches the educational card-emulation demo ({@link HceDemoService}) on and
 * off. Kept separate from {@link NfcPlugin}, whose reader mode is the opposite
 * direction (the phone reading a tag instead of acting as one).
 *
 * Emulation only runs while the app is in the foreground: leaving the app turns
 * it off, and coming back restores the switch the user chose.
 */
@CapacitorPlugin(name = "HceDemo")
public class HceDemoPlugin extends Plugin {
    // What the user asked for; the service follows this only in the foreground.
    private static volatile boolean wantEnabled = false;

    private boolean supported() {
        Activity activity = getActivity();
        if (activity == null) return false;
        NfcAdapter adapter = NfcAdapter.getDefaultAdapter(activity);
        return adapter != null
                && activity.getPackageManager().hasSystemFeature(PackageManager.FEATURE_NFC_HOST_CARD_EMULATION);
    }

    private JSObject status() {
        JSObject ret = new JSObject();
        ret.put("supported", supported());
        ret.put("enabled", HceDemoService.isEnabled());
        ret.put("aid", HceDemoService.AID_HEX);
        ret.put("response", HceDemoService.RESPONSE_TEXT);
        return ret;
    }

    @PluginMethod
    public void getStatus(PluginCall call) {
        call.resolve(status());
    }

    @PluginMethod
    public void setEnabled(PluginCall call) {
        boolean on = Boolean.TRUE.equals(call.getBoolean("enabled", false));
        if (on && !supported()) {
            wantEnabled = false;
            HceDemoService.setEnabled(false);
            JSObject ret = status();
            ret.put("error", "HCE_UNSUPPORTED");
            call.resolve(ret);
            return;
        }
        wantEnabled = on;
        HceDemoService.setEnabled(on);
        call.resolve(status());
    }

    @Override
    protected void handleOnPause() {
        // The app is leaving the foreground: stop acting as a card.
        HceDemoService.setEnabled(false);
        super.handleOnPause();
    }

    @Override
    protected void handleOnResume() {
        super.handleOnResume();
        if (wantEnabled) HceDemoService.setEnabled(true);
    }
}
