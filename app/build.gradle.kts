import groovy.json.JsonSlurper

plugins {
    alias(libs.plugins.android.application)
    alias(libs.plugins.kotlin.compose)
    alias(libs.plugins.kotlin.serialization)
}

/**
 * Firebase config, read straight from app/google-services.json (git-ignored, see the README).
 * This does the one job the google-services Gradle plugin would do for us, turning the file into
 * the string resources Firebase initialises from, without the plugin and its AGP version coupling.
 * Without the file the app still builds; the Remote trigger screen just says Firebase isn't set up.
 */
@Suppress("UNCHECKED_CAST")
fun firebaseResources(file: File, packageName: String): Map<String, String> {
    if (!file.exists()) return emptyMap()
    val root = JsonSlurper().parse(file) as Map<String, Any?>
    val project = root["project_info"] as Map<String, Any?>
    val client = (root["client"] as List<Map<String, Any?>>).firstOrNull { client ->
        val info = client["client_info"] as Map<String, Any?>
        (info["android_client_info"] as Map<String, Any?>)["package_name"] == packageName
    } ?: error("${file.name} has no Android app with package $packageName. Add one in the Firebase console.")
    val apiKey = (client["api_key"] as List<Map<String, Any?>>).first()["current_key"]
    return mapOf(
        "google_app_id" to (client["client_info"] as Map<String, Any?>)["mobilesdk_app_id"],
        "google_api_key" to apiKey,
        "gcm_defaultSenderId" to project["project_number"],
        "project_id" to project["project_id"],
    ).mapValues { (key, value) -> value?.toString() ?: error("${file.name} is missing $key") }
}

android {
    namespace = "com.evilalarm.app"
    compileSdk = 36

    defaultConfig {
        applicationId = "com.evilalarm.app"
        minSdk = 29
        targetSdk = 36
        versionCode = 1
        versionName = "0.1.0"

        firebaseResources(file("google-services.json"), "com.evilalarm.app").forEach { (name, value) ->
            resValue("string", name, value)
        }
    }

    buildTypes {
        release {
            isMinifyEnabled = false
            proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"), "proguard-rules.pro")
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    buildFeatures {
        compose = true
        resValues = true
    }
}

dependencies {
    implementation(libs.androidx.core.ktx)
    implementation(libs.androidx.activity.compose)
    implementation(libs.androidx.lifecycle.runtime.compose)
    implementation(libs.androidx.lifecycle.viewmodel.compose)

    implementation(platform(libs.androidx.compose.bom))
    implementation(libs.androidx.compose.ui)
    implementation(libs.androidx.compose.ui.graphics)
    implementation(libs.androidx.compose.ui.tooling.preview)
    implementation(libs.androidx.compose.material3)
    implementation(libs.androidx.compose.material.icons.core)
    debugImplementation(libs.androidx.compose.ui.tooling)

    implementation(libs.androidx.datastore.preferences)
    implementation(libs.kotlinx.serialization.json)

    // Scanning a QR code or barcode to turn the alarm off.
    implementation(libs.androidx.camera.camera2)
    implementation(libs.androidx.camera.lifecycle)
    implementation(libs.androidx.camera.view)
    implementation(libs.androidx.camera.mlkit.vision)
    implementation(libs.mlkit.barcode.scanning)

    // Remote trigger: push messages from the trusted sender's web page.
    implementation(platform(libs.firebase.bom))
    implementation(libs.firebase.messaging)
}
