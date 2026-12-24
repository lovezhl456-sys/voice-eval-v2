FROM maven:3.9-eclipse-temurin-17 AS build
WORKDIR /src
COPY backend/pom.xml backend/
COPY backend/src backend/src
COPY benchmarks/five-way/sample.json benchmarks/five-way/
COPY frontend frontend
RUN mvn -B -ntp -f backend/pom.xml clean verify

FROM eclipse-temurin:17-jre
WORKDIR /app
COPY --from=build /src/backend/target/voice-eval.jar /app/voice-eval.jar
USER 10001:10001
EXPOSE 8769
ENTRYPOINT ["java","-Xmx768m","-jar","/app/voice-eval.jar"]
