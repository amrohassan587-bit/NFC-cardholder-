package com.nfccardholder.app;

import android.app.Activity;
import android.nfc.NfcAdapter;
import android.nfc.Tag;
import android.nfc.tech.IsoDep;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.util.Log;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import java.util.Locale;

/**
 * Reads a contactless payment card over NFC.
 *
 * The plugin switches on Android reader mode, waits for a card, then talks to
 * the card with EMV APDUs (SELECT PPSE, SELECT AID, GET PROCESSING OPTIONS,
 * READ RECORD). Whatever the card is willing to hand over is returned to the
 * web layer: UID, ATS, the application identifier and — when the card exposes
 * them without issuer authentication — the PAN, expiry and cardholder name.
 *
 * Most banks protect the PAN with the EMV "enciphered data" option, so a read
 * that returns only the scheme and last four (or no PAN at all) is normal, not
 * a failure. The JS layer explains that instead of pretending a number was
 * read, and the user can fall back to the camera or typing.
 */
@CapacitorPlugin(name = "CardReader")
public class CardReaderPlugin extends Plugin {
    private static final String TAG = "CardReaderPlugin";
    private static final long READ_TIMEOUT_MS = 30000;

    private NfcAdapter nfcAdapter;
    private volatile PluginCall pending;
    private volatile boolean listening;
    private volatile boolean settled;
    private volatile Boolean pendingDebug;

    private final Handler main = new Handler(Looper.getMainLooper());

    private final Runnable timeout = () -> {
        Log.d(TAG, "read timed out");
        finish(null, "TIMEOUT");
    };

    private final NfcAdapter.ReaderCallback readerCallback = tag -> {
        if (!listening || tag == null) return;
        // Only the first card counts: reader mode may deliver the same tag
        // several times while it stays on the phone.
        listening = false;
        // A card has been found: the no-card timeout no longer applies, and
        // leaving it armed would cancel a read that is still in progress.
        main.removeCallbacks(timeout);
        Log.d(TAG, "tag discovered");
        boolean debug = Boolean.TRUE.equals(pendingDebug);
        ReadOutcome outcome = EmvReader.read(tag, debug);
        main.post(() -> finish(outcome, null));
    };

    @Override
    public void load() {
        Activity activity = getActivity();
        nfcAdapter = activity == null ? null : NfcAdapter.getDefaultAdapter(activity);
        Log.d(TAG, "load: adapter=" + (nfcAdapter == null ? "null" : "present"));
    }

    @PluginMethod
    public void readCard(PluginCall call) {
        Activity activity = getActivity();
        if (nfcAdapter == null || activity == null) {
            reject(call, "NFC_UNSUPPORTED");
            return;
        }
        if (!nfcAdapter.isEnabled()) {
            reject(call, "NFC_DISABLED");
            return;
        }
        if (pending != null) {
            reject(call, "ALREADY_READING");
            return;
        }

        pending = call;
        pendingDebug = call.getBoolean("debug");
        settled = false;
        listening = true;
        main.postDelayed(timeout, READ_TIMEOUT_MS);

        try {
            Bundle options = new Bundle();
            options.putInt(NfcAdapter.EXTRA_READER_PRESENCE_CHECK_DELAY, 250);
            int flags = NfcAdapter.FLAG_READER_NFC_A
                    | NfcAdapter.FLAG_READER_NFC_B
                    | NfcAdapter.FLAG_READER_NFC_F
                    | NfcAdapter.FLAG_READER_NFC_V
                    | NfcAdapter.FLAG_READER_NFC_BARCODE
                    | NfcAdapter.FLAG_READER_SKIP_NDEF_CHECK;
            nfcAdapter.enableReaderMode(activity, readerCallback, flags, options);
            Log.d(TAG, "reader mode enabled for card read");
        } catch (Exception e) {
            Log.e(TAG, "could not enable reader mode", e);
            finish(null, "READ_FAILED");
        }
    }

    @PluginMethod
    public void cancelRead(PluginCall call) {
        Log.d(TAG, "read cancelled by the app");
        finish(null, "CANCELLED");
        call.resolve();
    }

    @Override
    protected void handleOnPause() {
        super.handleOnPause();
        if (pending != null) finish(null, "CANCELLED");
    }

    @Override
    protected void handleOnDestroy() {
        if (pending != null) finish(null, "CANCELLED");
        super.handleOnDestroy();
    }

    /** Stops reader mode and answers the waiting JS call exactly once. */
    private void finish(ReadOutcome outcome, String error) {
        if (settled) return;
        settled = true;
        listening = false;
        main.removeCallbacks(timeout);
        stopReading();

        PluginCall call = pending;
        pending = null;
        pendingDebug = null;
        if (call == null) return;

        JSObject result = new JSObject();
        result.put("ok", error == null);
        if (error != null) {
            result.put("error", error);
            result.put("message", errorMessage(error));
            call.resolve(result);
            return;
        }
        if (outcome != null) outcome.writeTo(result);
        call.resolve(result);
    }

    private void reject(PluginCall call, String error) {
        // Do not touch `settled` here: a second call can be rejected while the
        // first read is still waiting, and that read must resolve normally.
        JSObject result = new JSObject();
        result.put("ok", false);
        result.put("error", error);
        result.put("message", errorMessage(error));
        call.resolve(result);
    }

    private static String errorMessage(String error) {
        switch (error) {
            case "NFC_UNSUPPORTED":
                return "This phone does not have an NFC reader.";
            case "NFC_DISABLED":
                return "NFC is switched off. Turn it on in your phone settings and try again.";
            case "TIMEOUT":
                return "No card was detected. Hold the card flat against the back of the phone, near the top.";
            case "CANCELLED":
                return "Reading was cancelled.";
            case "ALREADY_READING":
                return "A card is already being read.";
            default:
                return "The card could not be read. Try again, or add it by camera or by hand.";
        }
    }

    private void stopReading() {
        Activity activity = getActivity();
        try {
            if (activity != null && nfcAdapter != null) nfcAdapter.disableReaderMode(activity);
        } catch (Exception e) {
            Log.w(TAG, "disableReaderMode failed", e);
        }
    }

    // ------------------------------------------------------------------
    // EMV reading
    // ------------------------------------------------------------------

    private static final class ReadOutcome {
        String uid = "";
        String ats = "";
        String historical = "";
        String aid = "";
        String scheme = "";
        String number = "";
        String expiry = "";
        String holder = "";
        final List<String> technologies = new ArrayList<>();
        final List<String> transcript = new ArrayList<>();
        boolean paymentCard;
        boolean protectedNumber;

        void writeTo(JSObject out) {
            out.put("ok", true);
            out.put("uid", uid);
            out.put("ats", ats);
            out.put("historical", historical);
            out.put("aid", aid);
            out.put("scheme", scheme);
            out.put("number", number);
            out.put("expiry", expiry);
            out.put("holder", holder);
            out.put("paymentCard", paymentCard);
            out.put("protectedNumber", protectedNumber);
            try {
                JSArray tech = new JSArray();
                for (String t : technologies) tech.put(t);
                out.put("technologies", tech);
            } catch (Exception ignored) {
                /* optional */
            }
            try {
                JSArray log = new JSArray();
                for (String line : transcript) log.put(line);
                out.put("transcript", log);
            } catch (Exception ignored) {
                /* optional */
            }
            String message;
            if (!number.isEmpty()) {
                message = "Card details read over NFC.";
            } else if (paymentCard) {
                message = "This is a "
                        + (scheme.isEmpty() ? "payment" : scheme)
                        + " card, but its bank keeps the card number encrypted on the contactless chip. "
                        + "Use the camera or type the number — the scheme was detected for you.";
            } else {
                message = uid.isEmpty()
                        ? "The card answered but did not expose any readable card details."
                        : "This NFC tag is not an EMV payment card. Only its ID was readable.";
            }
            out.put("message", message);
        }
    }

    /** Best-effort EMV conversation with one contactless card. */
    private static final class EmvReader {
        private static final String PPSE = "325041592E5359532E4444463031"; // 2PAY.SYS.DDF01

        static ReadOutcome read(Tag tag, boolean debug) {
            ReadOutcome out = new ReadOutcome();
            try {
                byte[] id = tag.getId();
                if (id != null) out.uid = hex(id);
                out.technologies.addAll(Arrays.asList(tag.getTechList()));
            } catch (Exception ignored) {
                /* optional */
            }

            IsoDep iso = IsoDep.get(tag);
            if (iso == null) return out;

            try {
                iso.setTimeout(10000);
                iso.connect();
            } catch (Exception e) {
                Log.d(TAG, "IsoDep connect failed", e);
                return out;
            }

            try {
                byte[] ats = iso.getHiLayerResponse();
                if (ats != null) out.ats = hex(ats);
                byte[] historical = iso.getHistoricalBytes();
                if (historical != null) out.historical = hex(historical);

                List<String> transcript = new ArrayList<>();
                byte[] ppseResponse = apdu(iso, selectByName(hexToBytes(PPSE)), debug, transcript);
                if (!isOk(ppseResponse)) {
                    Log.d(TAG, "PPSE not supported");
                    return out;
                }

                List<byte[]> aids = new ArrayList<>();
                findTag(parseTlv(data(ppseResponse)), 0x4F, aids);
                if (aids.isEmpty()) return out;

                // Try each application the card offers until one yields a PAN.
                // Some cards expose both a credit and a debit AID.
                for (byte[] candidate : aids) {
                    if (!out.number.isEmpty()) break;
                    tryAid(iso, candidate, debug, transcript, out);
                }
                out.transcript.addAll(transcript);

                if (out.paymentCard && out.number.isEmpty()) out.protectedNumber = true;
            } catch (Exception e) {
                Log.w(TAG, "EMV read stopped early", e);
            } finally {
                try {
                    iso.close();
                } catch (Exception ignored) {
                    /* best effort */
                }
            }
            return out;
        }

        /** Tries one application: select, GPO, then AFL records and a small
         *  record sweep. Returns true if any record was readable. */
        private static boolean tryAid(IsoDep iso, byte[] aid, boolean debug, List<String> transcript, ReadOutcome out) {
            out.aid = hex(aid);
            out.scheme = schemeForAid(out.aid);
            out.paymentCard = true;
            Log.d(TAG, "trying AID " + out.aid + " (" + out.scheme + ")");

            byte[] selectAid = apdu(iso, selectByName(aid), debug, transcript);
            if (!isOk(selectAid)) return false;

            List<byte[]> pdols = new ArrayList<>();
            findTag(parseTlv(data(selectAid)), 0x9F38, pdols);

            byte[] gpo;
                                if (pdols.isEmpty()) {
                        gpo = apdu(iso, gpoCommand(new byte[] { (byte) 0x83, 0x00 }), debug, transcript);
                    } else {
                byte[] pdolData = fillPdol(pdols.get(0));
                byte[] commandData = new byte[2 + aid.length + pdolData.length];
                commandData[0] = (byte) 0x83;
                commandData[1] = (byte) (aid.length + pdolData.length);
                System.arraycopy(aid, 0, commandData, 2, aid.length);
                System.arraycopy(pdolData, 0, commandData, 2 + aid.length, pdolData.length);
                                        gpo = apdu(iso, gpoCommand(commandData), debug, transcript);
            }

            boolean anyRecord = false;
            if (isOk(gpo)) {
                byte[] gpoData = data(gpo);
                List<byte[]> afls = new ArrayList<>();
                if (gpoData.length > 0 && (gpoData[0] & 0xFF) == 0x80) {
                    // Format 1: 80 <AIP 2 bytes> <AFL...>. The AFL is not a
                    // TLV, so handle it directly.
                    if (gpoData.length > 2) {
                        byte[] afl = Arrays.copyOfRange(gpoData, 2, gpoData.length);
                        anyRecord = readAfl(iso, afl, debug, transcript, out);
                    }
                } else {
                    findTag(parseTlv(gpoData), 0x94, afls);
                    if (!afls.isEmpty()) anyRecord = readAfl(iso, afls.get(0), debug, transcript, out);
                }
            } else {
                Log.d(TAG, "GPO rejected for " + out.aid);
            }

            if (out.number.isEmpty()) {
                for (int sfi = 1; sfi <= 3 && out.number.isEmpty(); sfi++) {
                    for (int record = 1; record <= 5 && out.number.isEmpty(); record++) {
                        byte[] response = apdu(iso, readRecord(record, sfi), debug, transcript);
                        if (isOk(response)) collect(parseTlv(data(response)), out);
                    }
                }
            }
            return anyRecord || !out.number.isEmpty();
        }

        /** Walks the application file locator and reads each listed record. */
        private static boolean readAfl(IsoDep iso, byte[] afl, boolean debug, List<String> transcript, ReadOutcome out) {
            boolean any = false;
            for (int i = 0; i + 3 < afl.length; i += 4) {
                int sfi = (afl[i] & 0xFF) >> 3;
                int first = afl[i + 1] & 0xFF;
                int last = afl[i + 2] & 0xFF;
                if (sfi == 0 || first == 0) continue;
                for (int record = first; record <= last; record += 1) {
                    byte[] response = apdu(iso, readRecord(record, sfi), debug, transcript);
                    if (!isOk(response)) continue;
                    any = true;
                    collect(parseTlv(data(response)), out);
                }
            }
            return any;
        }

        /** Picks PAN, track 2, expiry and holder out of one TLV tree. */
        private static void collect(List<Tlv> tlvs, ReadOutcome out) {
            List<byte[]> values = new ArrayList<>();
            findTag(tlvs, 0x5A, values);
            if (!values.isEmpty() && out.number.isEmpty()) {
                out.number = numeric(values.get(0));
            }

            values.clear();
            findTag(tlvs, 0x57, values);
            if (!values.isEmpty()) {
                String track2 = numeric(values.get(0));
                int sep = track2.indexOf('D');
                String pan = sep >= 0 ? track2.substring(0, sep) : track2;
                if (out.number.isEmpty() && pan.length() >= 12) out.number = pan;
                if (out.expiry.isEmpty() && sep >= 0 && track2.length() >= sep + 5) {
                    String yy = track2.substring(sep + 1, sep + 3);
                    String mm = track2.substring(sep + 3, sep + 5);
                    if (validMonth(mm)) out.expiry = mm + "/" + yy;
                }
            }

            values.clear();
            findTag(tlvs, 0x5F24, values);
            if (!values.isEmpty() && out.expiry.isEmpty()) {
                String bcd = bcdDigits(values.get(0));
                if (bcd.length() >= 4 && validMonth(bcd.substring(2, 4))) {
                    out.expiry = bcd.substring(2, 4) + "/" + bcd.substring(0, 2);
                }
            }

            values.clear();
            findTag(tlvs, 0x5F20, values);
            if (!values.isEmpty() && out.holder.isEmpty()) {
                String name = new String(values.get(0), java.nio.charset.StandardCharsets.ISO_8859_1)
                        .replaceAll("[\\p{Cntrl}]", " ")
                        .replaceAll("\\s+", " ")
                        .trim();
                if (name.length() >= 2) out.holder = name;
            }
        }

        private static boolean validMonth(String mm) {
            try {
                int value = Integer.parseInt(mm);
                return value >= 1 && value <= 12;
            } catch (Exception e) {
                return false;
            }
        }

        private static String schemeForAid(String aid) {
            if (aid == null) return "";
            String upper = aid.toUpperCase(Locale.US);
            if (upper.startsWith("A000000003")) return "visa";
            if (upper.startsWith("A000000004")) return "mastercard";
            if (upper.startsWith("A000000005")) return "maestro";
            if (upper.startsWith("A000000025")) return "amex";
            if (upper.startsWith("A000000065")) return "jcb";
            if (upper.startsWith("A000000333")) return "unionpay";
            if (upper.startsWith("A000000524")) return "rupay";
            if (upper.startsWith("A000000658")) return "mir";
            if (upper.startsWith("A000000626") || upper.startsWith("A000000650")) return "elo";
            return "card";
        }

        /** Fills the PDOL with plausible terminal values instead of all zeros,
         *  which some issuers reject (e.g. an invalid country code). */
        private static byte[] fillPdol(byte[] pdol) {
            // First pass: work out the total size and each entry's (tag, length).
            List<int[]> entries = new ArrayList<>();
            int size = 0;
            int i = 0;
            while (i < pdol.length) {
                int tagByte = pdol[i] & 0xFF;
                int tagLength = ((tagByte & 0x1F) == 0x1F) ? 2 : 1;
                if (i + tagLength > pdol.length) break;
                int tag = tagByte;
                if (tagLength == 2) tag = (tagByte << 8) | (pdol[i + 1] & 0xFF);
                i += tagLength;
                if (i >= pdol.length) break;
                int length = pdol[i] & 0xFF;
                i += 1;
                if (length < 0 || size + length > 4096) break;
                entries.add(new int[] { tag, length, size });
                size += length;
            }
            byte[] data = new byte[size];
            java.util.Random random = new java.util.Random();
            for (int[] entry : entries) {
                int tag = entry[0];
                int length = entry[1];
                int offset = entry[2];
                if (tag == 0x9F1A && length >= 2) {
                    // Terminal country code: United States.
                    data[offset] = 0x08;
                    data[offset + 1] = 0x40;
                } else if (tag == 0x9F35 && length >= 1) {
                    data[offset] = 0x22; // attended, online-capable terminal
                } else if (tag == 0x9F37) {
                    for (int n = 0; n < length; n += 1) data[offset + n] = (byte) random.nextInt(256);
                } else if (tag == 0x9F40 && length >= 5) {
                    data[offset] = 0x60; // additional terminal capabilities
                }
                // Everything else stays zero-filled.
            }
            return data;
        }

        // --- APDU helpers -------------------------------------------------

        private static byte[] selectByName(byte[] name) {
            byte[] command = new byte[6 + name.length];
            command[0] = 0x00;
            command[1] = (byte) 0xA4;
            command[2] = 0x04;
            command[3] = 0x00;
            command[4] = (byte) name.length;
            System.arraycopy(name, 0, command, 5, name.length);
            command[command.length - 1] = 0x00;
            return command;
        }

        private static byte[] gpoCommand(byte[] data) {
            byte[] command = new byte[6 + data.length];
            command[0] = (byte) 0x80;
            command[1] = (byte) 0xAE;
            command[2] = 0x00;
            command[3] = 0x00;
            command[4] = (byte) data.length;
            System.arraycopy(data, 0, command, 5, data.length);
            command[command.length - 1] = 0x00;
            return command;
        }

        private static byte[] readRecord(int record, int sfi) {
            return new byte[] {
                    0x00, (byte) 0xB2, (byte) record, (byte) ((sfi << 3) | 0x04), 0x00
            };
        }

        private static byte[] transceiveQuietly(IsoDep iso, byte[] command) {
            try {
                return iso.transceive(command);
            } catch (Exception e) {
                return null;
            }
        }

        /** Transceive plus, when debug is on, a raw APDU line in the transcript. */
        private static byte[] apdu(IsoDep iso, byte[] command, boolean debug, List<String> transcript) {
            byte[] response = transceiveQuietly(iso, command);
            if (debug) {
                String line = ">> " + hex(command) + "\n<< " + (response == null ? "<exception>" : hex(response));
                transcript.add(line);
                Log.d(TAG, line.replace("\n", "  "));
            }
            return response;
        }

        private static boolean isOk(byte[] response) {
            if (response == null || response.length < 2) return false;
            int sw1 = response[response.length - 2] & 0xFF;
            int sw2 = response[response.length - 1] & 0xFF;
            return sw1 == 0x90 && sw2 == 0x00;
        }

        /** Response payload without the two status bytes. */
        private static byte[] data(byte[] response) {
            if (response == null || response.length < 2) return new byte[0];
            return Arrays.copyOfRange(response, 0, response.length - 2);
        }
    }

    // ------------------------------------------------------------------
    // TLV parsing
    // ------------------------------------------------------------------

    private static final class Tlv {
        final int tag;
        final byte[] value;
        final List<Tlv> children;

        Tlv(int tag, byte[] value, List<Tlv> children) {
            this.tag = tag;
            this.value = value;
            this.children = children;
        }
    }

    private static List<Tlv> parseTlv(byte[] data) {
        List<Tlv> list = new ArrayList<>();
        int i = 0;
        while (i < data.length) {
            int tagByte = data[i] & 0xFF;
            int tagLength = ((tagByte & 0x1F) == 0x1F) ? 2 : 1;
            if (i + tagLength > data.length) break;
            int tag = tagByte;
            if (tagLength == 2) tag = (tagByte << 8) | (data[i + 1] & 0xFF);
            i += tagLength;
            if (i >= data.length) break;

            int length = data[i] & 0xFF;
            i += 1;
            if ((length & 0x80) != 0) {
                int count = length & 0x7F;
                if (count == 0 || count > 3 || i + count > data.length) break;
                length = 0;
                for (int n = 0; n < count; n += 1) {
                    length = (length << 8) | (data[i] & 0xFF);
                    i += 1;
                }
            }
            if (length < 0 || i + length > data.length) break;

            byte[] value = Arrays.copyOfRange(data, i, i + length);
            i += length;
            boolean constructed = (tag & 0x20) != 0;
            list.add(new Tlv(tag, value, constructed ? parseTlv(value) : null));
        }
        return list;
    }

    private static void findTag(List<Tlv> list, int tag, List<byte[]> out) {
        if (list == null) return;
        for (Tlv tlv : list) {
            if (tlv.tag == tag) out.add(tlv.value);
            if (tlv.children != null && !tlv.children.isEmpty()) findTag(tlv.children, tag, out);
        }
    }

    // ------------------------------------------------------------------
    // Encoding helpers
    // ------------------------------------------------------------------

    private static String hex(byte[] data) {
        StringBuilder sb = new StringBuilder(data.length * 2);
        for (byte b : data) sb.append(String.format("%02X", b));
        return sb.toString();
    }

    private static byte[] hexToBytes(String hex) {
        int length = hex.length() / 2;
        byte[] out = new byte[length];
        for (int i = 0; i < length; i += 1) {
            out[i] = (byte) Integer.parseInt(hex.substring(i * 2, i * 2 + 2), 16);
        }
        return out;
    }

    /** Turns packed BCD into digits, stopping at padding. */
    private static String numeric(byte[] data) {
        StringBuilder sb = new StringBuilder();
        for (byte b : data) {
            int hi = (b >> 4) & 0x0F;
            int lo = b & 0x0F;
            if (hi == 0x0F) break; // padding
            if (hi == 0x0D) {
                sb.append('D');
            } else if (hi <= 9) {
                sb.append((char) ('0' + hi));
            }
            if (lo == 0x0F) break;
            if (lo == 0x0D) {
                sb.append('D');
            } else if (lo <= 9) {
                sb.append((char) ('0' + lo));
            }
        }
        return sb.toString();
    }

    private static String bcdDigits(byte[] data) {
        StringBuilder sb = new StringBuilder();
        for (byte b : data) {
            int hi = (b >> 4) & 0x0F;
            int lo = b & 0x0F;
            if (hi <= 9) sb.append((char) ('0' + hi));
            if (lo <= 9) sb.append((char) ('0' + lo));
        }
        return sb.toString();
    }
}
