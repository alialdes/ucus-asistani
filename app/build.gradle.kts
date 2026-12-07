import java.util.Properties

plugins {
    id("com.android.application")
}

// Geliştirme kolaylığı: local.properties içindeki "travelpayouts.token" yalnızca debug derlemesine
// varsayılan anahtar olarak gömülür. Yayın (release) derlemesinde anahtar bulunmaz; kullanıcı Ayarlar'dan girer.
val yerel = Properties().apply {
    val f = rootProject.file("local.properties")
    if (f.exists()) f.inputStream().use { load(it) }
}

android {
    namespace = "com.ucusasistani.app"
    compileSdk = 37

    defaultConfig {
        applicationId = "com.ucusasistani.app"
        minSdk = 26
        targetSdk = 36
        versionCode = 1
        versionName = "1.0"
        buildConfigField("String", "VARSAYILAN_TOKEN", "\"\"")
    }
    buildTypes {
        debug {
            // "gradlew assembleDebug -Pyayin" ile derlenirse anahtar gömülmez: başkalarıyla paylaşılacak APK böyle üretilir.
            val gomulu = if (project.hasProperty("yayin")) "" else yerel.getProperty("travelpayouts.token", "")
            buildConfigField("String", "VARSAYILAN_TOKEN", "\"$gomulu\"")
        }
    }
    buildFeatures { buildConfig = true }
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
}
