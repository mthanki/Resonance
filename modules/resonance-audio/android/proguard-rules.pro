# Keep Resonance native Expo module and Media3 service classes under R8 (SDK 58+)
-keep class expo.modules.resonanceaudio.** { *; }
-keep class androidx.media3.session.MediaSessionService { *; }
-keep class androidx.media3.exoplayer.** { *; }
-dontwarn androidx.media3.**
# Keep file names and line numbers for readable crash stack traces
-keepattributes SourceFile,LineNumberTable
