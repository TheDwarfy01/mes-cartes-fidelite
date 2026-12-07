plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
    id("org.jetbrains.kotlin.plugin.compose")
}
android {
    namespace = "com.thedwarfy01.mescartesfidelite"
    compileSdk = 36
    defaultConfig {
        applicationId = "com.thedwarfy01.mescartesfidelite"
        testInstrumentationRunner = "androidx.test.runner.AndroidJUnitRunner"
        minSdk = 26
        targetSdk = 36
        val buildNumber = providers.gradleProperty("walletBuildNumber").orNull?.toInt() ?: 0
        require(buildNumber in 0..2_099_999_998)
        // Keep the monotonically increasing Android update code; display its decimal digits as major.minor.patch.
        val androidVersionCode = 2 + buildNumber
        versionCode = androidVersionCode
        versionName = "${androidVersionCode / 100}.${(androidVersionCode / 10) % 10}.${androidVersionCode % 10}"
    }
    val walletSigningFile = providers.environmentVariable("WALLET_SIGNING_FILE").orNull
    if (walletSigningFile != null) {
        signingConfigs.getByName("debug") {
            storeFile = file(walletSigningFile)
            storePassword = "android"
            keyAlias = "androiddebugkey"
            keyPassword = "android"
        }
    }
    buildTypes {
        debug {
            signingConfig = signingConfigs.getByName("debug")
            applicationIdSuffix = ".debug"
            versionNameSuffix = "-debug"
        }
        release {
            isMinifyEnabled = true
            proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"))
        }
    }
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    buildFeatures {
        compose = true
    }
}
kotlin {
    compilerOptions {
        jvmTarget.set(org.jetbrains.kotlin.gradle.dsl.JvmTarget.JVM_17)
    }
}
dependencies {
    implementation("com.google.ai.edge.litertlm:litertlm-android:0.16.1")
    androidTestImplementation("androidx.test:runner:1.6.2")
    androidTestImplementation("androidx.test.ext:junit:1.2.1")
    implementation("com.journeyapps:zxing-android-embedded:4.3.0")
    implementation("com.google.zxing:core:3.5.3")
    implementation(platform("androidx.compose:compose-bom:2025.05.01"))
    implementation("androidx.activity:activity-compose:1.10.1")
    implementation("androidx.compose.material3:material3")
    testImplementation("junit:junit:4.13.2")
}

val catalogueAssets = layout.buildDirectory.dir("generated/catalogue")
val buildCatalogue by tasks.registering(Exec::class) {
    val script = rootProject.file("scripts/catalogue.py")
    inputs.file(script)
    inputs.files(rootProject.fileTree("scripts") { include("*.zip", "catalogue-links.json", "reviewed-promotion-links.json", "discovered-official-sites.json") })
    outputs.dir(catalogueAssets)
    commandLine("python3", script, rootProject.layout.buildDirectory.dir("catalogue-cache").get().asFile, catalogueAssets.get().asFile)
}
android.sourceSets.getByName("main").assets.srcDir(catalogueAssets)
tasks.named("preBuild") { dependsOn(buildCatalogue) }

val shoppingAssets = layout.buildDirectory.dir("generated/shopping")
val buildShoppingCatalogue by tasks.registering(Exec::class) {
    val script = rootProject.file("scripts/shopping-catalogue.py")
    inputs.file(script)
    outputs.dir(shoppingAssets)
    commandLine("python3", script, shoppingAssets.get().asFile)
}
android.sourceSets.getByName("main").assets.srcDir(shoppingAssets)
tasks.named("preBuild") { dependsOn(buildShoppingCatalogue) }

val shoppingPhotoAssets = layout.buildDirectory.dir("generated/shoppingPhotos")
val buildShoppingPhotos by tasks.registering(Exec::class) {
    val script = rootProject.file("scripts/shopping-photos.py")
    inputs.file(script)
    outputs.dir(shoppingPhotoAssets)
    commandLine("python3", script, shoppingPhotoAssets.get().asFile)
}
android.sourceSets.getByName("main").assets.srcDir(shoppingPhotoAssets)
tasks.named("preBuild") { dependsOn(buildShoppingPhotos) }
