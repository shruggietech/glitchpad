import com.android.build.api.artifact.ScopedArtifact
import com.android.build.api.variant.ScopedArtifacts
import com.shruggietech.glitchpad.kotlin.ReleaseTestRuntimeIsolationTask
import org.gradle.api.artifacts.component.ModuleComponentIdentifier
import java.util.Properties
import org.gradle.api.GradleException
import org.jetbrains.kotlin.gradle.dsl.JvmTarget

plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
    id("rust")
}

val tauriProperties = Properties().apply {
    val propFile = file("tauri.properties")
    if (propFile.exists()) {
        propFile.inputStream().use { load(it) }
    }
}

val keystorePropertiesFile = rootProject.file("keystore.properties")
val keystoreProperties = Properties().apply {
    if (keystorePropertiesFile.exists()) {
        keystorePropertiesFile.inputStream().use { load(it) }
    }
}
val requiredSigningProperties = listOf("storeFile", "password", "keyAlias")
if (keystorePropertiesFile.exists()) {
    val missingSigningProperties = requiredSigningProperties.filter {
        keystoreProperties.getProperty(it).isNullOrBlank()
    }
    if (missingSigningProperties.isNotEmpty()) {
        throw GradleException(
            "Android signing configuration is incomplete: ${missingSigningProperties.joinToString(", ")}",
        )
    }
}

val instrumentationBuildType = providers.gradleProperty("glitchpad.testBuildType").orElse("debug").get()
require(instrumentationBuildType in setOf("debug", "release")) { "glitchpad.testBuildType must be debug or release" }

android {
    testBuildType = instrumentationBuildType
    sourceSets.getByName("androidTest").assets.srcDir(rootProject.file("../../../../fixtures/images"))
    sourceSets.getByName("androidTest").assets.srcDir(rootProject.file("../../../../fixtures/pdf"))
    sourceSets.getByName("androidTest").assets.srcDir(rootProject.file("../../../../fixtures/docx/native"))
    sourceSets.getByName("androidTest").assets.srcDir(rootProject.file("../../../../fixtures/odt/native"))
    sourceSets.getByName("androidTest").assets.srcDir(rootProject.file("../../../../packaging/android/release-test-notices"))
    compileSdk = 36
    ndkVersion = "28.2.13676358"
    namespace = "com.shruggietech.glitchpad"
    defaultConfig {
        manifestPlaceholders["usesCleartextTraffic"] = "false"
        applicationId = "com.shruggietech.glitchpad"
        minSdk = 24
        targetSdk = 36
        versionCode = tauriProperties.getProperty("tauri.android.versionCode", "1").toInt()
        versionName = tauriProperties.getProperty("tauri.android.versionName", "0.6.0")
        testInstrumentationRunner = "androidx.test.runner.AndroidJUnitRunner"
    }
    signingConfigs {
        if (keystorePropertiesFile.exists()) {
            create("release") {
                storeFile = file(keystoreProperties.getProperty("storeFile"))
                storePassword = keystoreProperties.getProperty("password")
                keyAlias = keystoreProperties.getProperty("keyAlias")
                keyPassword = keystoreProperties.getProperty(
                    "keyPassword",
                    keystoreProperties.getProperty("password"),
                )
            }
        }
    }
    buildTypes {
        getByName("debug") {
            manifestPlaceholders["usesCleartextTraffic"] = "true"
            isDebuggable = true
            isJniDebuggable = true
            isMinifyEnabled = false
            packaging {
                jniLibs.keepDebugSymbols.add("*/arm64-v8a/*.so")
                jniLibs.keepDebugSymbols.add("*/armeabi-v7a/*.so")
                jniLibs.keepDebugSymbols.add("*/x86/*.so")
                jniLibs.keepDebugSymbols.add("*/x86_64/*.so")
            }
        }
        getByName("release") {
            isMinifyEnabled = true
            signingConfig = signingConfigs.findByName("release")
            proguardFiles(
                *fileTree(".") { include("**/*.pro") }
                    .plus(getDefaultProguardFile("proguard-android-optimize.txt"))
                    .toList().toTypedArray()
            )
        }
    }
    buildFeatures {
        buildConfig = true
    }
}

kotlin {
    compilerOptions {
        jvmTarget.set(JvmTarget.JVM_1_8)
    }
}

rust {
    rootDirRel = "../../../"
}

dependencies {
    implementation("androidx.webkit:webkit:1.18.0")
    implementation("androidx.appcompat:appcompat:1.8.0")
    implementation("androidx.activity:activity-ktx:1.10.1")
    implementation("com.google.android.material:material:1.14.0")
    implementation("androidx.lifecycle:lifecycle-process:2.10.0")
    testImplementation("junit:junit:4.13.2")
    androidTestImplementation("androidx.test.ext:junit:1.3.0")
    androidTestImplementation("androidx.test:core:1.7.0")
    androidTestImplementation("androidx.test.espresso:espresso-core:3.6.1")
    androidTestImplementation("androidx.test:runner:1.7.0")
    androidTestImplementation("androidx.test:rules:1.7.0")
}

configurations.configureEach {
    // Tauri 2.11.5 requests Jackson 2.15.3, whose Android floor is API 26.
    // Glitchpad supports API 24, and 2.13.5 is Jackson's final compatible line.
    resolutionStrategy.force("com.fasterxml.jackson.core:jackson-databind:2.13.5")
}

apply(from = "tauri.build.gradle.kts")

// App R8 may change shared Kotlin/Trace ABIs. Only release AndroidTest receives
// private runtime copies; the product artifact graph and keep rules stay untouched.
if (instrumentationBuildType == "release") {
    androidComponents.onVariants(androidComponents.selector().withBuildType("release")) { variant ->
        val test = variant.androidTest ?: return@onVariants
        val isolated = tasks.register<ReleaseTestRuntimeIsolationTask>(
            "isolate" + test.name.replaceFirstChar { it.uppercaseChar() } + "Runtime",
        ) {
            sharedRuntimeInputs.from(configurations.named(test.name + "CompileClasspath").map { configuration ->
                configuration.incoming.artifactView {
                    componentFilter { identifier ->
                        identifier is ModuleComponentIdentifier &&
                            ((identifier.group == "org.jetbrains.kotlin" && identifier.module.startsWith("kotlin-stdlib")) ||
                                (identifier.group == "androidx.tracing" && identifier.module == "tracing"))
                    }
                }.files
            })
        }
        test.artifacts.forScope(ScopedArtifacts.Scope.ALL).use(isolated).toTransform(
            ScopedArtifact.CLASSES,
            ReleaseTestRuntimeIsolationTask::inputJars,
            ReleaseTestRuntimeIsolationTask::inputDirectories,
            ReleaseTestRuntimeIsolationTask::outputJar,
        )
    }
}
