# Règles R8 du build release (R8 activé le 18/12/2026, voir app/build.gradle).
# Le fichier par défaut d'Android (proguard-android.txt) est chargé avant celui-ci ;
# les bibliothèques Capacitor livrent aussi leurs propres règles de conservation
# (consumer rules). Ce qui suit protège le code propre à l'application.

# Traces d'erreur lisibles : conserver numéros de ligne, masquer le nom de fichier source.
# Le fichier mapping.txt de chaque version diffusée permet de les déchiffrer.
-keepattributes SourceFile,LineNumberTable
-renamesourcefileattribute SourceFile

# Annotations et signatures lues à l'exécution par Capacitor (réflexion).
-keepattributes *Annotation*,Signature,InnerClasses,EnclosingMethod

# Plugins Capacitor écrits dans l'application (com.rowtine.app) : Capacitor les
# retrouve par réflexion et appelle leurs méthodes @PluginMethod, @ActivityCallback
# et @PermissionCallback par leur NOM, transmis depuis le JavaScript du WebView.
-keep @com.getcapacitor.annotation.CapacitorPlugin public class * extends com.getcapacitor.Plugin
-keepclassmembers class * extends com.getcapacitor.Plugin {
    @com.getcapacitor.PluginMethod public <methods>;
    @com.getcapacitor.annotation.PermissionCallback <methods>;
    @com.getcapacitor.ActivityCallback <methods>;
}

# Activité principale, récepteur de notifications (déclarés dans le manifeste)
# et FileProvider (partage et ouverture de fichiers).
-keep class com.rowtine.app.MainActivity { *; }
-keep class com.rowtine.app.RowNotificationReceiver { *; }
-keep class androidx.core.content.FileProvider { *; }

# Ponts JavaScript du WebView (aucun @JavascriptInterface dans le code de l'application
# à ce jour ; règle de précaution pour les bibliothèques qui en poseraient).
-keepclassmembers class * {
    @android.webkit.JavascriptInterface <methods>;
}
