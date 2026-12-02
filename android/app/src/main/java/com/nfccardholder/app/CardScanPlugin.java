package com.nfccardholder.app;

import android.Manifest;
import android.app.Dialog;
import android.graphics.Color;
import android.net.Uri;
import android.os.Handler;
import android.os.Looper;
import android.util.Log;
import android.view.Gravity;
import android.view.ViewGroup;
import android.widget.Button;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.TextView;

import androidx.camera.core.CameraSelector;
import androidx.camera.core.ImageCapture;
import androidx.camera.core.ImageCaptureException;
import androidx.camera.core.Preview;
import androidx.camera.lifecycle.ProcessCameraProvider;
import androidx.camera.view.PreviewView;
import androidx.core.content.ContextCompat;
import androidx.fragment.app.FragmentActivity;

import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import com.google.common.util.concurrent.ListenableFuture;
import com.google.mlkit.vision.common.InputImage;
import com.google.mlkit.vision.text.TextRecognition;
import com.google.mlkit.vision.text.TextRecognizer;
import com.google.mlkit.vision.text.latin.TextRecognizerOptions;

import java.io.File;
import java.util.Locale;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Scans a payment card with the phone's camera.
 *
 * A CameraX preview opens in a full-screen dialog; the shutter takes a still,
 * Google ML Kit reads the text and the number (Luhn-checked), expiry and card
 * holder are returned to the web layer to pre-fill the add-card form. The photo
 * lives in the app cache only for the moment it takes to read it and is deleted
 * straight away.
 */
@CapacitorPlugin(
        name = "CardScan",
        permissions = { @Permission(alias = "camera", strings = { Manifest.permission.CAMERA }) }
)
public class CardScanPlugin extends Plugin {
    private static final String TAG = "CardScanPlugin";

    private static final Pattern NUMBER = Pattern.compile("(?:\\d[ \\-]?){13,19}");
    private static final Pattern EXPIRY = Pattern.compile("(?<!\\d)(0[1-9]|1[0-2])\\s*[\\/\\-. ]\\s*(\\d{4}|\\d{2})(?!\\d)");
    private static final Pattern HOLDER = Pattern.compile("^[A-Z][A-Za-z.'\\- ]{5,28}$");

    private final AtomicBoolean settled = new AtomicBoolean(false);
    private final Handler main = new Handler(Looper.getMainLooper());
    private Dialog dialog;
    private ProcessCameraProvider cameraProvider;
    private ImageCapture imageCapture;
    private TextRecognizer recognizer;

    @PluginMethod
    public void scan(PluginCall call) {
        if (getPermissionState("camera") != PermissionState.GRANTED) {
            requestPermissionForAlias("camera", call, "cameraPermissionCallback");
            return;
        }
        openScanner(call);
    }

    @PermissionCallback
    private void cameraPermissionCallback(PluginCall call) {
        if (getPermissionState("camera") == PermissionState.GRANTED) {
            openScanner(call);
        } else {
            resolveError(call, "PERMISSION_DENIED");
        }
    }

    private void openScanner(PluginCall call) {
        FragmentActivity activity = (FragmentActivity) getActivity();
        if (activity == null) {
            resolveError(call, "NO_ACTIVITY");
            return;
        }
        settled.set(false);
        activity.runOnUiThread(() -> {
            try {
                FrameLayout root = new FrameLayout(activity);
                root.setBackgroundColor(Color.BLACK);

                PreviewView previewView = new PreviewView(activity);
                root.addView(previewView, new FrameLayout.LayoutParams(
                        ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));

                TextView hint = new TextView(activity);
                hint.setText("Frame the front of your card and hold still");
                hint.setTextColor(Color.WHITE);
                hint.setTextSize(16f);
                hint.setGravity(Gravity.CENTER);
                hint.setPadding(32, 48, 32, 32);
                root.addView(hint, new FrameLayout.LayoutParams(
                        ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT, Gravity.TOP));

                LinearLayout buttons = new LinearLayout(activity);
                buttons.setOrientation(LinearLayout.HORIZONTAL);
                buttons.setGravity(Gravity.CENTER);
                buttons.setPadding(24, 24, 24, 48);

                Button cancel = new Button(activity);
                cancel.setText("Cancel");
                cancel.setOnClickListener(v -> {
                    // Resolve before dismissing: the dismiss listener would otherwise
                    // claim the call and report CANCELLED over this result.
                    resolveError(call, "CANCELLED");
                    dismissScanner();
                });
                buttons.addView(cancel);

                Button shutter = new Button(activity);
                shutter.setText("Capture");
                shutter.setOnClickListener(v -> capture(activity, call, shutter));
                buttons.addView(shutter);

                root.addView(buttons, new FrameLayout.LayoutParams(
                        ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT, Gravity.BOTTOM));

                dialog = new Dialog(activity, android.R.style.Theme_Black_NoTitleBar_Fullscreen);
                dialog.setContentView(root);
                dialog.setOnDismissListener(d -> {
                    unbindCamera();
                    if (settled.compareAndSet(false, true)) resolveError(call, "CANCELLED");
                });
                dialog.show();

                startCamera(activity, previewView, call);
            } catch (Exception e) {
                Log.e(TAG, "could not open the scanner", e);
                resolveError(call, "SCANNER_FAILED");
            }
        });
    }

    private void startCamera(FragmentActivity activity, PreviewView previewView, PluginCall call) {
        ListenableFuture<ProcessCameraProvider> future = ProcessCameraProvider.getInstance(activity);
        future.addListener(() -> {
            try {
                cameraProvider = future.get();
                Preview preview = new Preview.Builder().build();
                preview.setSurfaceProvider(previewView.getSurfaceProvider());
                imageCapture = new ImageCapture.Builder()
                        .setCaptureMode(ImageCapture.CAPTURE_MODE_MINIMIZE_LATENCY)
                        .build();
                cameraProvider.unbindAll();
                cameraProvider.bindToLifecycle(activity, CameraSelector.DEFAULT_BACK_CAMERA, preview, imageCapture);
                Log.d(TAG, "camera bound for card scan");
            } catch (Exception e) {
                Log.e(TAG, "camera failed to start", e);
                resolveError(call, "CAMERA_FAILED");
                dismissScanner();
            }
        }, ContextCompat.getMainExecutor(activity));
    }

    private void capture(FragmentActivity activity, PluginCall call, Button shutter) {
        ImageCapture capture = imageCapture;
        if (capture == null) {
            resolveError(call, "CAMERA_NOT_READY");
            return;
        }
        shutter.setEnabled(false);
        shutter.setText("Reading…");
        File file;
        try {
            file = new File(activity.getCacheDir(), "card-scan-" + System.currentTimeMillis() + ".jpg");
        } catch (Exception e) {
            resolveError(call, "CAMERA_FAILED");
            return;
        }
        ImageCapture.OutputFileOptions options =
                new ImageCapture.OutputFileOptions.Builder(file).build();
        capture.takePicture(options, ContextCompat.getMainExecutor(activity),
                new ImageCapture.OnImageSavedCallback() {
                    @Override
                    public void onImageSaved(ImageCapture.OutputFileResults results) {
                        readCard(activity, call, file);
                    }

                    @Override
                    public void onError(ImageCaptureException exception) {
                        Log.e(TAG, "capture failed", exception);
                        shutter.setEnabled(true);
                        shutter.setText("Capture");
                        resolveError(call, "CAPTURE_FAILED");
                        dismissScanner();
                    }
                });
    }

    private void readCard(FragmentActivity activity, PluginCall call, File file) {
        try {
            InputImage image = InputImage.fromFilePath(activity, Uri.fromFile(file));
            if (recognizer == null) {
                recognizer = TextRecognition.getClient(TextRecognizerOptions.DEFAULT_OPTIONS);
            }
            recognizer.process(image)
                    .addOnSuccessListener(text -> {
                        JSObject result = parse(text.getText());
                        deleteQuietly(file);
                        // Claim the call before closing the dialog, otherwise its dismiss
                        // listener resolves CANCELLED and the scanned fields are lost.
                        if (!settled.compareAndSet(false, true)) {
                            dismissScanner();
                            return;
                        }
                        dismissScanner();
                        call.resolve(result);
                    })
                    .addOnFailureListener(error -> {
                        Log.e(TAG, "text recognition failed", error);
                        deleteQuietly(file);
                        resolveError(call, "READ_FAILED");
                        dismissScanner();
                    });
        } catch (Exception e) {
            Log.e(TAG, "could not read the captured photo", e);
            deleteQuietly(file);
            resolveError(call, "READ_FAILED");
            dismissScanner();
        }
    }

    /** Pulls the card number, expiry and holder name out of the OCR text. */
    private JSObject parse(String raw) {
        JSObject out = new JSObject();
        String text = raw == null ? "" : raw;
        out.put("raw", text);

        Matcher numbers = NUMBER.matcher(text);
        while (numbers.find()) {
            String digits = numbers.group().replaceAll("\\D", "");
            if (digits.length() >= 13 && digits.length() <= 19 && luhnValid(digits)) {
                out.put("number", digits);
                break;
            }
        }

        Matcher expiry = EXPIRY.matcher(text);
        while (expiry.find()) {
            String month = expiry.group(1);
            String year = expiry.group(2);
            if (year.length() == 4) year = year.substring(2);
            out.put("expiry", month + "/" + year);
            break;
        }

        for (String line : text.split("\\r?\\n")) {
            String trimmed = line.trim();
            if (trimmed.length() < 6) continue;
            String upper = trimmed.toUpperCase(Locale.US);
            if (upper.contains("VALID") || upper.contains("THRU") || upper.contains("CARD")
                    || upper.contains("DEBIT") || upper.contains("CREDIT") || upper.contains("BANK")) {
                continue;
            }
            if (HOLDER.matcher(trimmed).matches() && trimmed.contains(" ")) {
                out.put("holder", trimmed.replaceAll("\\s+", " "));
                break;
            }
        }

        boolean found = out.has("number") || out.has("expiry") || out.has("holder");
        out.put("ok", found);
        if (!found) out.put("error", "NO_DETAILS");
        return out;
    }

    private static boolean luhnValid(String digits) {
        int sum = 0;
        boolean doubleDigit = false;
        for (int i = digits.length() - 1; i >= 0; i -= 1) {
            int n = digits.charAt(i) - '0';
            if (doubleDigit) {
                n *= 2;
                if (n > 9) n -= 9;
            }
            sum += n;
            doubleDigit = !doubleDigit;
        }
        return sum % 10 == 0;
    }

    private void deleteQuietly(File file) {
        try {
            if (file != null && file.exists()) {
                //noinspection ResultOfMethodCallIgnored
                file.delete();
            }
        } catch (Exception ignored) {
            // cache cleanup is best effort
        }
    }

    private void unbindCamera() {
        try {
            if (cameraProvider != null) cameraProvider.unbindAll();
        } catch (Exception ignored) {
            // camera already released
        }
        cameraProvider = null;
        imageCapture = null;
    }

    private void dismissScanner() {
        unbindCamera();
        try {
            if (dialog != null && dialog.isShowing()) dialog.dismiss();
        } catch (Exception ignored) {
            // dialog already gone
        }
        dialog = null;
    }

    @Override
    protected void handleOnDestroy() {
        dismissScanner();
        try {
            if (recognizer != null) recognizer.close();
        } catch (Exception ignored) {
            // recognizer already closed
        }
        recognizer = null;
        super.handleOnDestroy();
    }

    private void resolveError(PluginCall call, String error) {
        if (!settled.compareAndSet(false, true)) return;
        JSObject out = new JSObject();
        out.put("ok", false);
        out.put("error", error);
        call.resolve(out);
    }
}
