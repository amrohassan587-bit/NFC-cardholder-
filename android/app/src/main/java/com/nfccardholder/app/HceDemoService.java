package com.nfccardholder.app;

import android.nfc.cardemulation.HostApduService;
import android.os.Bundle;
import android.util.Log;

import java.nio.charset.StandardCharsets;
import java.util.Arrays;

/**
 * Educational card-emulation demo (Android Host Card Emulation).
 *
 * Answers one custom application ID with a plain text message, so a second
 * phone or a reader app can prove the APDU round trip. It deliberately does not
 * register PPSE or any Visa / Mastercard / EMV payment AID, holds no card
 * number, and never produces a cryptogram: a payment terminal will not select
 * this app, and nothing here can authorise a payment.
 *
 * Emulation is off unless the user switches it on in Settings, and
 * {@link HceDemoPlugin} turns it off again whenever the app leaves the
 * foreground, so the phone does not answer as a card while the app is closed.
 */
public class HceDemoService extends HostApduService {
    private static final String TAG = "HceDemoService";

    /** The custom, non-payment application ID this demo answers. */
    public static final String AID_HEX = "F0010203040506";
    /** What a reader gets back after selecting the AID. */
    public static final String RESPONSE_TEXT = "NFC CARDHOLDER DEMO";

    private static volatile boolean enabled = false;

    static void setEnabled(boolean value) {
        enabled = value;
        Log.d(TAG, "emulation " + (value ? "ENABLED" : "DISABLED"));
    }

    public static boolean isEnabled() {
        return enabled;
    }

    private static final byte[] AID = hexToBytes(AID_HEX);
    private static final byte[] SW_OK = { (byte) 0x90, 0x00 };
    private static final byte[] SW_FILE_NOT_FOUND = { (byte) 0x6A, (byte) 0x82 };
    private static final byte[] SW_INS_NOT_SUPPORTED = { (byte) 0x6D, 0x00 };

    @Override
    public byte[] processCommandApdu(byte[] commandApdu, Bundle extras) {
        if (!enabled) {
            // Answer like a card that is not in the field instead of talking to
            // a reader while the demo is switched off.
            return SW_FILE_NOT_FOUND;
        }
        if (commandApdu == null || commandApdu.length < 4) return SW_INS_NOT_SUPPORTED;

        int cla = commandApdu[0] & 0xFF;
        int ins = commandApdu[1] & 0xFF;
        if (cla != 0x00 || ins != 0xA4) return SW_INS_NOT_SUPPORTED;

        // SELECT by name: 00 A4 04 00 Lc <AID> [Le]
        int length = commandApdu.length > 4 ? commandApdu[4] & 0xFF : 0;
        if (length == 0 || commandApdu.length < 5 + length) return SW_FILE_NOT_FOUND;
        byte[] selected = Arrays.copyOfRange(commandApdu, 5, 5 + length);
        if (!Arrays.equals(selected, AID)) {
            Log.d(TAG, "SELECT for unknown AID " + bytesToHex(selected));
            return SW_FILE_NOT_FOUND;
        }

        Log.d(TAG, "SELECT " + AID_HEX + " -> demo reply");
        return concat(RESPONSE_TEXT.getBytes(StandardCharsets.UTF_8), SW_OK);
    }

    @Override
    public void onDeactivated(int reason) {
        Log.d(TAG, "deactivated, reason=" + reason);
    }

    private static byte[] concat(byte[] first, byte[] second) {
        byte[] out = new byte[first.length + second.length];
        System.arraycopy(first, 0, out, 0, first.length);
        System.arraycopy(second, 0, out, first.length, second.length);
        return out;
    }

    private static byte[] hexToBytes(String hex) {
        int length = hex.length() / 2;
        byte[] out = new byte[length];
        for (int i = 0; i < length; i++) {
            out[i] = (byte) Integer.parseInt(hex.substring(i * 2, i * 2 + 2), 16);
        }
        return out;
    }

    private static String bytesToHex(byte[] bytes) {
        StringBuilder sb = new StringBuilder(bytes.length * 2);
        for (byte b : bytes) sb.append(String.format("%02X", b));
        return sb.toString();
    }
}
