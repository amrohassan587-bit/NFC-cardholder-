# R8 keep rules for the release build.
#
# Capacitor discovers plugins through annotations and instantiates the native
# plugin classes by name, so the framework, the app's plugins and any annotated
# plugin class must survive shrinking.

-keep class com.getcapacitor.** { *; }
-keep @com.getcapacitor.annotation.CapacitorPlugin class * { *; }
-keepclassmembers class * {
    @com.getcapacitor.PluginMethod public <methods>;
}
-keepclassmembers class * extends com.getcapacitor.Plugin {
    public <init>(...);
}

# Custom native plugins (NFC, biometrics, vault, camera scan, backup, HCE demo).
-keep class com.nfccardholder.app.** { *; }

# Card parsing library and the smart-card APDU models it reflects over.
-keep class com.github.devnied.emvnfccard.** { *; }
-dontwarn com.github.devnied.emvnfccard.**

# ML Kit text recognition is loaded by the Play Services provider.
-keep class com.google.mlkit.** { *; }
-keep class com.google.android.gms.internal.mlkit_vision_text_common.** { *; }
-dontwarn com.google.mlkit.**

# Optional logging backends referenced by the card library.
-dontwarn org.slf4j.**
-dontwarn org.apache.commons.**
