package com.nfccardholder.app;

import android.app.Activity;
import android.content.Intent;
import android.net.Uri;

import androidx.activity.result.ActivityResult;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;

/**
 * Hands an encrypted backup to the phone's own file picker and reads one back.
 *
 * The system Storage Access Framework lets the user save the file anywhere they
 * like (Downloads, Drive, an SD card) and needs no storage permission. The app
 * only ever sees the bytes it already encrypted: the passphrase never leaves the
 * web layer.
 */
@CapacitorPlugin(name = "Backup")
public class BackupPlugin extends Plugin {
    private static final String MIME = "application/json";
    private static final int MAX_BYTES = 4 * 1024 * 1024;

    @PluginMethod
    public void save(PluginCall call) {
        String content = call.getString("content");
        String filename = call.getString("filename", "nfc-cardholder-backup.json");
        if (content == null) {
            call.reject("There is nothing to save");
            return;
        }
        try {
            Intent intent = new Intent(Intent.ACTION_CREATE_DOCUMENT);
            intent.addCategory(Intent.CATEGORY_OPENABLE);
            intent.setType(MIME);
            intent.putExtra(Intent.EXTRA_TITLE, filename);
            startActivityForResult(call, intent, "handleSave");
        } catch (Exception error) {
            call.reject("Could not open the save dialog", error);
        }
    }

    @ActivityCallback
    private void handleSave(PluginCall call, ActivityResult result) {
        if (call == null) return;
        JSObject ret = new JSObject();
        Uri uri = uriFrom(result);
        if (result.getResultCode() != Activity.RESULT_OK || uri == null) {
            ret.put("saved", false);
            call.resolve(ret);
            return;
        }
        String content = call.getString("content");
        if (content == null) {
            call.reject("There is nothing to save");
            return;
        }
        try (OutputStream out = getContext().getContentResolver().openOutputStream(uri, "wt")) {
            if (out == null) throw new IOException("No output stream");
            out.write(content.getBytes(StandardCharsets.UTF_8));
            out.flush();
            ret.put("saved", true);
            ret.put("location", uri.toString());
            call.resolve(ret);
        } catch (Exception error) {
            call.reject("Could not write the backup file", error);
        }
    }

    @PluginMethod
    public void pick(PluginCall call) {
        try {
            Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT);
            intent.addCategory(Intent.CATEGORY_OPENABLE);
            // Some file managers report .json as octet-stream, so do not filter.
            intent.setType("*/*");
            startActivityForResult(call, intent, "handlePick");
        } catch (Exception error) {
            call.reject("Could not open the file picker", error);
        }
    }

    @ActivityCallback
    private void handlePick(PluginCall call, ActivityResult result) {
        if (call == null) return;
        JSObject ret = new JSObject();
        Uri uri = uriFrom(result);
        if (result.getResultCode() != Activity.RESULT_OK || uri == null) {
            ret.put("cancelled", true);
            call.resolve(ret);
            return;
        }
        try (InputStream in = getContext().getContentResolver().openInputStream(uri)) {
            if (in == null) throw new IOException("No input stream");
            ByteArrayOutputStream buffer = new ByteArrayOutputStream();
            byte[] chunk = new byte[8192];
            int total = 0;
            int read;
            while ((read = in.read(chunk)) > 0) {
                total += read;
                if (total > MAX_BYTES) throw new IOException("File is too large");
                buffer.write(chunk, 0, read);
            }
            ret.put("text", buffer.toString(StandardCharsets.UTF_8.name()));
            ret.put("name", uri.getLastPathSegment() == null ? "backup.json" : uri.getLastPathSegment());
            call.resolve(ret);
        } catch (Exception error) {
            call.reject("Could not read that file", error);
        }
    }

    private Uri uriFrom(ActivityResult result) {
        if (result.getData() == null) return null;
        return result.getData().getData();
    }
}
