# ProGuard rules for Harley Companion (com.harley.companion)
-keepattributes *Annotation*, Signature, InnerClasses, EnclosingMethod
-keep class com.harley.companion.data.** { *; }
-keepclassmembers class * implements kotlinx.serialization.KSerializer {
    public static ** INSTANCE;
}
-dontwarn okhttp3.**
-dontwarn okio.**
