plugins {
    kotlin("jvm") version "2.2.21"
    kotlin("plugin.spring") version "2.2.21"
    kotlin("plugin.jpa") version "2.2.21"
    id("org.springframework.boot") version "3.5.16"
    id("io.spring.dependency-management") version "1.1.7"
}

group = "com.studynote"
version = "0.0.1-SNAPSHOT"

java {
    toolchain {
        languageVersion = JavaLanguageVersion.of(21)
    }
}

repositories {
    mavenCentral()
}

dependencies {
    implementation("org.springframework.boot:spring-boot-starter-web")
    implementation("org.springframework.boot:spring-boot-starter-validation")
    implementation("org.springframework.boot:spring-boot-starter-data-jpa")
    implementation("org.springframework.boot:spring-boot-starter-actuator")
    implementation("org.springframework.boot:spring-boot-starter-security")
    implementation("org.springframework.session:spring-session-jdbc")
    implementation("org.flywaydb:flyway-core")
    implementation("org.flywaydb:flyway-database-postgresql")
    implementation("com.fasterxml.jackson.module:jackson-module-kotlin")
    implementation("org.jetbrains.kotlin:kotlin-reflect")
    runtimeOnly("org.postgresql:postgresql")

    testImplementation("org.springframework.boot:spring-boot-starter-test") {
        exclude(module = "mockito-core")
    }
    testImplementation("org.springframework.security:spring-security-test")
    testImplementation("org.springframework.boot:spring-boot-testcontainers")
    testImplementation("org.testcontainers:junit-jupiter")
    testImplementation("org.testcontainers:postgresql")
    testImplementation("io.mockk:mockk:1.14.12")
    // Gemini REST 를 흉내 내는 HTTP 서버(GeminiAiClient 테스트, 실제 키·호출 없음). Jetty 를 감춘 standalone 판.
    testImplementation("org.wiremock:wiremock-standalone:3.13.1")
    testRuntimeOnly("org.junit.platform:junit-platform-launcher")
}

kotlin {
    compilerOptions {
        freeCompilerArgs.addAll("-Xjsr305=strict")
    }
}

allOpen {
    annotation("jakarta.persistence.Entity")
    annotation("jakarta.persistence.MappedSuperclass")
    annotation("jakarta.persistence.Embeddable")
}

tasks.withType<Test> {
    useJUnitPlatform()
}

// ---- 프론트 빌드 결과를 static/ 으로 넣기 (ARCH 2장 "한 서버 서빙") ----
// -PskipFrontend 이거나 ../frontend/package.json 이 없으면 건너뛴다(CI 백엔드 잡, 프론트 뼈대 전).
val frontendDir = layout.projectDirectory.dir("../frontend")
val skipFrontend = providers.gradleProperty("skipFrontend").isPresent
val hasFrontend = frontendDir.file("package.json").asFile.exists()

if (!skipFrontend && hasFrontend) {
    val npm = if (System.getProperty("os.name").lowercase().contains("windows")) "npm.cmd" else "npm"

    val frontendInstall by tasks.registering(Exec::class) {
        group = "frontend"
        description = "frontend: npm ci"
        workingDir = frontendDir.asFile
        commandLine(npm, "ci")
        inputs.files(frontendDir.file("package.json"), frontendDir.file("package-lock.json"))
        outputs.dir(frontendDir.dir("node_modules"))
    }

    val frontendBuild by tasks.registering(Exec::class) {
        group = "frontend"
        description = "frontend: npm run build"
        dependsOn(frontendInstall)
        workingDir = frontendDir.asFile
        commandLine(npm, "run", "build")
        inputs.files(
            fileTree(frontendDir) {
                exclude("node_modules/**", "dist/**")
            },
        )
        outputs.dir(frontendDir.dir("dist"))
    }

    tasks.processResources {
        dependsOn(frontendBuild)
        from(frontendDir.dir("dist")) {
            into("static")
        }
    }
} else {
    logger.lifecycle(
        "frontend build skipped (" + (if (skipFrontend) "-PskipFrontend" else "../frontend/package.json not found") + ")",
    )
}
