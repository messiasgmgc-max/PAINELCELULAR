# Preservar métodos nativos JNI e callbacks invocados pelo C++
-keep class com.applebatch.activator.nativebridge.AppleNativeBridge {
    native <methods>;
    public static void onNativeLog(int, java.lang.String, java.lang.String);
}

# Preservar modelos serializáveis Kotlinx Serialization
-keepattributes *Annotation*, InnerClasses
-dontnote kotlinx.serialization.AnnotationsKt
-keepclassmembers class kotlinx.serialization.json.** {
    *** Companion;
}
-keep,includedescriptorclasses class com.applebatch.activator.model.**$$serializer { *; }
-keepclassmembers class com.applebatch.activator.model.** {
    *** Companion;
}
