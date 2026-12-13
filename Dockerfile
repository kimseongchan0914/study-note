# syntax=docker/dockerfile:1
# 1) 프론트 빌드 (Node 버전은 .nvmrc와 같게 유지)
FROM node:22-alpine AS web
WORKDIR /app/frontend
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci
COPY frontend/ ./
RUN npm run build

# 2) 백엔드 빌드: 프론트는 -PskipFrontend로 건너뛰고 dist만 static/으로 넣는다
FROM eclipse-temurin:21-jdk AS api
WORKDIR /app/backend
COPY backend/ ./
COPY --from=web /app/frontend/dist/ ./src/main/resources/static/
RUN ./gradlew bootJar -PskipFrontend --no-daemon \
 && cp "$(ls build/libs/*.jar | grep -v -- '-plain.jar')" /app/app.jar

# 3) 실행: Render 무료(0.1 CPU / 512MB)에 맞춘 JVM 설정
#   - MaxRAMPercentage=70: 힙 약 358MB. 로컬 --memory=512m 측정에서 기동 후 RSS 약 350MB(DEPLOY.md)
#   - TieredStopAtLevel=1: C1 컴파일러만 써서 CPU 0.1 에서 기동 시 JIT 부담을 줄인다(1인 사용이라 최대 성능보다 기동 시간)
#   - PORT: Render 가 주는 값(기본 10000)을 application.yml 의 server.port 가 따른다. 로컬 기본 8080
FROM eclipse-temurin:21-jre
WORKDIR /app
RUN useradd --system --uid 10001 app
COPY --from=api /app/app.jar app.jar
USER app
ENV JAVA_TOOL_OPTIONS="-XX:MaxRAMPercentage=70 -XX:+UseSerialGC -Xss512k -XX:TieredStopAtLevel=1" \
    AI_PROVIDER=fake
EXPOSE 8080
ENTRYPOINT ["java", "-jar", "/app/app.jar"]
