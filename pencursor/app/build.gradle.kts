plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

// O S Pen Remote SDK (spenremote-*.aar, e o sdk-*.jar se vier junto) precisa estar em app/libs.
val spenLibs = fileTree("libs") { include("*.aar", "*.jar") }
val hasSpenSdk = !fileTree("libs") { include("*.aar") }.isEmpty
val allowStub = providers.gradleProperty("allowSpenStub").isPresent

android {
    namespace = "com.pencursor.app"
    compileSdk = 34

    defaultConfig {
        applicationId = "com.pencursor.app"
        minSdk = 30
        targetSdk = 34
        versionCode = 1
        versionName = "1.0"
    }
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    kotlinOptions { jvmTarget = "17" }
}

dependencies {
    if (hasSpenSdk) implementation(spenLibs) else compileOnly(project(":spenremote-stub"))
    testImplementation("junit:junit:4.13.2")
}

// Sem o .aar o APK não teria como falar com a S Pen: bloqueia o empacotamento
// (os testes unitários continuam rodando). -PallowSpenStub força um APK sem SDK.
if (!hasSpenSdk && !allowStub) {
    tasks.matching { it.name.startsWith("package") || it.name.startsWith("assemble") }.configureEach {
        doFirst {
            throw GradleException(
                "S Pen Remote SDK ausente: baixe em developer.samsung.com (S Pen Remote SDK) " +
                    "e copie o spenremote-*.aar para pencursor/app/libs/."
            )
        }
    }
}
