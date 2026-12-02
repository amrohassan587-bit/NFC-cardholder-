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
        acquireAdapter();
    }

    /** Re-acquire the adapter lazily: getActivity() can be null during early load. */
    private void acquireAdapter() {
        if (nfcAdapter != null) return;
        Activity activity = getActivity();
        if (activity == null) return;
        nfcAdapter = NfcAdapter.getDefaultAdapter(activity);
        Log.d(TAG, "acquireAdapter: adapter=" + (nfcAdapter == null ? "null" : "present"));
    }

    @PluginMethod
    public void nfcStatus(PluginCall call) {
        acquireAdapter();
        JSObject result = new JSObject();
        boolean supported = nfcAdapter != null;
        boolean enabled = supported && nfcAdapter.isEnabled();
        result.put("supported", supported);
        result.put("enabled", enabled);
        call.resolve(result);
    }

    @PluginMethod
    public void readCard(PluginCall call) {
        acquireAdapter();
        Activity activity = getActivity();
        if (nfcAdapter == null || activity == null) {
            Log.w(TAG, "readCard: no adapter/activity");
            reject(call, "NFC_UNSUPPORTED");
            return;
        }
        if (!nfcAdapter.isEnabled()) {
            Log.w(TAG, "readCard: NFC disabled");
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

        final Activity act = activity;
        main.post(() -> {
            try {
                Bundle options = new Bundle();
                options.putInt(NfcAdapter.EXTRA_READER_PRESENCE_CHECK_DELAY, 250);
                int flags = NfcAdapter.FLAG_READER_NFC_A
                        | NfcAdapter.FLAG_READER_NFC_B
                        | NfcAdapter.FLAG_READER_NFC_F
                        | NfcAdapter.FLAG_READER_NFC_V
                        | NfcAdapter.FLAG_READER_NFC_BARCODE
                        | NfcAdapter.FLAG_READER_SKIP_NDEF_CHECK;
                nfcAdapter.enableReaderMode(act, readerCallback, flags, options);
                Log.d(TAG, "reader mode enabled for card read");
            } catch (Exception e) {
                Log.e(TAG, "could not enable reader mode", e);
                finish(null, "READ_FAILED");
            }
        });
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

    /** EMV reading, now driven by the devnied EMV-NFC-Paycard-Enrollment
     *  library. The library owns the PPSE/AID/GPO/AFL/record conversation;
     *  we only wrap the IsoDep in an IProvider (so APDUs are still logged
     *  when debug is on) and map the resulting EmvCard onto ReadOutcome. */
    private static final class EmvReader {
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

            List<String> transcript = new ArrayList<>();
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

                Provider provider = new Provider(iso, debug, transcript);
                com.github.devnied.emvnfccard.model.EmvCard card;
                com.github.devnied.emvnfccard.parser.EmvTemplate.Config config =
                        com.github.devnied.emvnfccard.parser.EmvTemplate.Config()
                                .setContactLess(true)
                                .setReadAllAids(true)
                                .setReadTransactions(true)
                                .setReadCplc(true)
                                .setReadAt(true);
                com.github.devnied.emvnfccard.parser.EmvTemplate template =
                        com.github.devnied.emvnfccard.parser.EmvTemplate.Builder()
                                .setProvider(provider)
                                .setConfig(config)
                                .build();
                card = template.readEmvCard();

                out.transcript.addAll(transcript);

                if (card != null) {
                    String number = card.getCardNumber();
                    if (number != null) out.number = number.replaceAll("[^0-9]", "");

                    java.util.Date expiry = card.getExpireDate();
                    if (expiry != null) {
                        java.util.Calendar c = java.util.Calendar.getInstance();
                        c.setTime(expiry);
                        int mm = c.get(java.util.Calendar.MONTH) + 1;
                        int yy = c.get(java.util.Calendar.YEAR) % 100;
                        out.expiry = String.format(Locale.US, "%02d/%02d", mm, yy);
                    }

                    String first = card.getHolderFirstname();
                    String last = card.getHolderLastname();
                    StringBuilder name = new StringBuilder();
                    if (first != null && !first.trim().isEmpty()) name.append(first.trim());
                    if (last != null && !last.trim().isEmpty()) {
                        if (name.length() > 0) name.append(' ');
                        name.append(last.trim());
                    }
                    out.holder = name.toString();

                    byte[] aidBytes = null;
                    if (card.getApplications() != null && !card.getApplications().isEmpty()) {
                        com.github.devnied.emvnfccard.model.Application app = card.getApplications().get(0);
                        if (app.getAid() != null) aidBytes = app.getAid();
                    }
                    if (aidBytes == null && card.getType() != null && card.getType().getAidByte() != null
                            && card.getType().getAidByte().length > 0) {
                        aidBytes = card.getType().getAidByte()[0];
                    }
                    if (aidBytes != null && aidBytes.length > 0) out.aid = hex(aidBytes);

                    com.github.devnied.emvnfccard.enums.EmvCardScheme scheme = card.getType();
                    if (scheme != null) out.scheme = schemeName(scheme);
                    else out.scheme = "card";

                    out.paymentCard = (card.getType() != null || out.aid.length() > 0);
                    if (out.paymentCard && out.number.isEmpty()) out.protectedNumber = true;

                    if (card.getState() == com.github.devnied.emvnfccard.model.enums.CardStateEnum.LOCKED) {
                        out.protectedNumber = true;
                    }
                }
            } catch (com.github.devnied.emvnfccard.exception.CommunicationException e) {
                Log.w(TAG, "EMV read stopped early", e);
                out.transcript.addAll(transcript);
            } catch (Exception e) {
                Log.w(TAG, "EMV read stopped early", e);
                out.transcript.addAll(transcript);
            } finally {
                try {
                    iso.close();
                } catch (Exception ignored) {
                    /* best effort */
                }
            }
            if (out.transcript.isEmpty()) out.transcript.addAll(transcript);
            return out;
        }

        private static String schemeName(com.github.devnied.emvnfccard.enums.EmvCardScheme scheme) {
            if (scheme == null) return "";
            String name = scheme.name().toLowerCase(Locale.US);
            // Map library scheme names to our SCHEME_LABEL keys where possible.
            if (name.contains("visa")) return "visa";
            if (name.contains("master")) return "mastercard";
            if (name.contains("maestro")) return "maestro";
            if (name.contains("amex") || name.contains("express")) return "amex";
            if (name.contains("jcb")) return "jcb";
            if (name.contains("union")) return "unionpay";
            if (name.contains("rupay") || name.contains("ru_pay")) return "rupay";
            if (name.contains("mir")) return "mir";
            if (name.contains("elo")) return "elo";
            if (name.contains("cb") || name.contains("carte")) return "card";
            return name.isEmpty() ? "card" : name;
        }

        /** Provider that delegates to IsoDep and logs every APDU when debug. */
        private static final class Provider implements com.github.devnied.emvnfccard.parser.IProvider {
            private final IsoDep iso;
            private final boolean debug;
            private final List<String> transcript;

            Provider(IsoDep iso, boolean debug, List<String> transcript) {
                this.iso = iso;
                this.debug = debug;
                this.transcript = transcript;
            }

            @Override
            public byte[] transceive(byte[] command) throws com.github.devnied.emvnfccard.exception.CommunicationException {
                try {
                    byte[] response = iso.transceive(command);
                    if (debug) {
                        String line = ">> " + hex(command) + "\n<< " + (response == null ? "<exception>" : hex(response));
                        transcript.add(line);
                        Log.d(TAG, line.replace("\n", "  "));
                    }
                    return response;
                } catch (Exception e) {
                    if (debug) {
                        String line = ">> " + hex(command) + "\n<< <exception: " + e.getClass().getSimpleName() + ">";
                        transcript.add(line);
                        Log.d(TAG, line.replace("\n", "  "));
                    }
                    throw new com.github.devnied.emvnfccard.exception.CommunicationException(e.getMessage());
                }
            }

            @Override
            public byte[] getAt() {
                byte[] ats = iso.getHiLayerResponse();
                if (ats == null) ats = iso.getHistoricalBytes();
                return ats;
            }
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
}
