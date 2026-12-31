plugins {
    id("com.android.application")
}

// Filled by tv-kit's android.mjs from .env.android; a build without a key is signed with the debug key.
val keyFile: String? = System.getenv("SECRETARY_ANDROID_KEYSTORE")

android {
    namespace = "tv.secretary.app"
    compileSdk = 36

    defaultConfig {
        applicationId = "tv.secretary.app"
        minSdk = 30
        targetSdk = 36
        versionCode = (System.getenv("SECRETARY_ANDROID_VERSION_CODE") ?: "1").toInt()
        versionName = System.getenv("SECRETARY_ANDROID_VERSION") ?: "0.0.1"
        // Where updates come from (Updates.kt). Another address is for trying one out, and never in a release.
        val tryOut = System.getenv("SECRETARY_UPDATES_URL").takeUnless { it.isNullOrBlank() || System.getenv("SECRETARY_RELEASE") == "1" }
        buildConfigField("String", "RELEASES", "\"${tryOut ?: "https://github.com/Loukass23/secretary-tv/releases"}\"")
    }

    buildFeatures { buildConfig = true }

    // Media3's own classes ask Android a thing or two on their way, which on a computer answers nothing.
    testOptions { unitTests.isReturnDefaultValues = true }

    signingConfigs {
        if (!keyFile.isNullOrBlank()) {
            create("own") {
                storeFile = file(keyFile)
                storePassword = System.getenv("SECRETARY_ANDROID_KEYSTORE_PASSWORD")
                keyAlias = System.getenv("SECRETARY_ANDROID_KEY_ALIAS") ?: "secretary"
                keyPassword = System.getenv("SECRETARY_ANDROID_KEYSTORE_PASSWORD")
            }
        }
    }

    buildTypes {
        release {
            isMinifyEnabled = true
            proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"), "proguard-rules.pro")
            signingConfig = signingConfigs.findByName("own") ?: signingConfigs.getByName("debug")
        }
    }
}

dependencies {
    val media3 = "1.11.2"
    implementation("androidx.media3:media3-exoplayer:$media3")
    implementation("androidx.media3:media3-exoplayer-hls:$media3")
    implementation("androidx.media3:media3-exoplayer-dash:$media3")
    // Media3's FFmpeg sound decoder, built by the Jellyfin project (GPL-3.0; Google publishes no build): Dolby, DTS and
    // TrueHD where neither the output nor the device takes them. No build for the Media3 above yet: docs/android.md.
    implementation("org.jellyfin.media3:media3-ffmpeg-decoder:1.9.0+1")
    // What needs no Android runs on a computer: `android.mjs test`.
    testImplementation("junit:junit:4.13.2")
}
