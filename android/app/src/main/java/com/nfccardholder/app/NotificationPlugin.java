package com.nfccardholder.app;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.content.Context;
import android.os.Build;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * Fires a local notification so the user can see that a payment actually
 * happened, even if the app is in the background.
 */
@CapacitorPlugin(name = "Notifier")
public class NotificationPlugin extends Plugin {
    private static final String CHANNEL_ID = "nfc_cardholder_payments";
    private static final String CHANNEL_NAME = "Payments";

    private void ensureChannel() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return;
        NotificationManager nm = (NotificationManager) getContext().getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm == null) return;
        if (nm.getNotificationChannel(CHANNEL_ID) != null) return;
        NotificationChannel channel = new NotificationChannel(CHANNEL_ID, CHANNEL_NAME, NotificationManager.IMPORTANCE_DEFAULT);
        channel.setDescription("Payment confirmations");
        nm.createNotificationChannel(channel);
    }

    @PluginMethod
    public void notify(PluginCall call) {
        String title = call.getString("title", "NFC Cardholder");
        String body = call.getString("body", "");
        ensureChannel();
        NotificationManager nm = (NotificationManager) getContext().getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm == null) { call.resolve(); return; }
        Notification.Builder builder;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            builder = new Notification.Builder(getContext(), CHANNEL_ID);
        } else {
            builder = new Notification.Builder(getContext());
        }
        builder.setSmallIcon(android.R.drawable.ic_dialog_info)
               .setContentTitle(title)
               .setContentText(body)
               .setAutoCancel(true);
        nm.notify((int) (System.currentTimeMillis() & 0xffff), builder.build());
        call.resolve();
    }

    @PluginMethod
    public void requestPermission(PluginCall call) {
        // POST_NOTIFICATIONS is requested via the manifest; on Android 13+ the
        // system prompt is triggered by the OS the first time we notify. Report
        // the current state so the web layer can react.
        JSObject ret = new JSObject();
        boolean granted = true;
        if (Build.VERSION.SDK_INT >= 33) {
            granted = getContext().checkSelfPermission(android.Manifest.permission.POST_NOTIFICATIONS)
                    == android.content.pm.PackageManager.PERMISSION_GRANTED;
        }
        ret.put("granted", granted);
        call.resolve(ret);
    }
}
