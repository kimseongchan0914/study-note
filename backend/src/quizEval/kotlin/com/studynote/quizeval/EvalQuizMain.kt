package com.studynote.quizeval

import ch.qos.logback.classic.Level
import ch.qos.logback.classic.Logger
import com.fasterxml.jackson.databind.ObjectMapper
import com.fasterxml.jackson.databind.SerializationFeature
import com.fasterxml.jackson.module.kotlin.jacksonObjectMapper
import com.studynote.ai.AiClient
import com.studynote.ai.AiProperties
import com.studynote.ai.GeminiAiClient
import com.studynote.ai.GeminiProperties
import com.studynote.ai.Sleeper
import org.slf4j.LoggerFactory
import java.io.PrintStream
import java.nio.file.Files
import java.nio.file.Path
import java.time.Clock
import kotlin.io.path.extension
import kotlin.io.path.isRegularFile
import kotlin.io.path.listDirectoryEntries
import kotlin.system.exitProcess

/**
 * `./gradlew evalQuiz [-Plimit=N] [-PnotesDir=…] [-PoutDir=…]` 진입점(#20).
 *
 * 키는 환경변수 GEMINI_API_KEY 에서만 읽는다. 없으면 안내 문구를 찍고 호출 없이 끝난다(종료 코드 0).
 * 모델·간격은 앱과 같은 환경변수(GEMINI_QUIZ_MODEL, GEMINI_QUIZ_FALLBACK_MODEL, AI_MIN_INTERVAL_MS, AI_TIMEOUT_MS)를 읽되
 * 간격은 4초 아래로 내려가지 않는다.
 */
fun main(args: Array<String>) {
    quietLogs()
    exitProcess(EvalQuiz.run(EvalQuiz.Options.parse(args), System.getenv(), System.out))
}

object EvalQuiz {
    const val API_KEY_ENV = "GEMINI_API_KEY"
    const val MIN_INTERVAL_MS = 4_000L

    val NO_KEY_MESSAGE =
        """
        evalQuiz: 환경변수 $API_KEY_ENV 가 없어 Gemini 를 호출하지 않고 끝냅니다.
          무료 키(Google AI Studio)를 셸에만 넣고 다시 실행하세요. 키를 파일·커밋에 남기지 마세요.
          예) $API_KEY_ENV=… ./gradlew evalQuiz -Plimit=3
        """.trimIndent()

    data class Options(
        val notesDir: Path,
        val outDir: Path,
        val limit: Int?,
    ) {
        companion object {
            /** `--notes-dir=…` `--out-dir=…` `--limit=N`(gradle 태스크가 넘긴다) */
            fun parse(args: Array<String>): Options {
                val map =
                    args.mapNotNull { a ->
                        a.removePrefix("--").split("=", limit = 2).takeIf { it.size == 2 }?.let { it[0] to it[1] }
                    }.toMap()
                val limit = map["limit"]?.takeIf { it.isNotBlank() }?.let { requireNotNull(it.toIntOrNull()?.takeIf { n -> n > 0 }) { "limit 은 1 이상 정수" } }
                return Options(
                    notesDir = Path.of(map["notes-dir"] ?: "../eval/notes"),
                    outDir = Path.of(map["out-dir"] ?: "../eval/out"),
                    limit = limit,
                )
            }
        }
    }

    /** 실제 실행. [clientFactory]는 테스트가 바꾼다(기본: GeminiAiClient). 종료 코드를 준다. */
    fun run(
        options: Options,
        env: Map<String, String>,
        out: PrintStream,
        clock: Clock = Clock.systemUTC(),
        sleeper: Sleeper = Sleeper { Thread.sleep(it.toMillis()) },
        clientFactory: (AiProperties, String, ObjectMapper) -> AiClient = { props, key, mapper ->
            GeminiAiClient(props, GeminiProperties(apiKey = key), mapper)
        },
    ): Int {
        val key = env[API_KEY_ENV]?.trim().orEmpty()
        if (key.isEmpty()) {
            out.println(NO_KEY_MESSAGE)
            return 0
        }
        val notes = noteFiles(options.notesDir).let { all -> options.limit?.let { all.take(it) } ?: all }
        if (notes.isEmpty()) {
            out.println("evalQuiz: ${options.notesDir.toAbsolutePath().normalize()} 에 .md 노트가 없습니다. 호출하지 않고 끝냅니다.")
            return 1
        }
        val props = properties(env)
        val mapper = jacksonObjectMapper().disable(SerializationFeature.FAIL_ON_EMPTY_BEANS)
        val runner = QuizEvalRunner(clientFactory(props, key, mapper), props, clock, sleeper, mapper) { out.println(it) }
        out.println("evalQuiz: 노트 ${notes.size}개, 모델 ${props.quizModel}, 간격 ${props.minIntervalMs}ms 이상")
        val report = runner.run(notes, options.outDir)
        val s = report.summary
        out.println(
            "evalQuiz: READY ${s.ready}/${s.notes}, 형식 첫 통과 ${s.formatFirstPassed}/${s.notes}, 근거 통과 문항 ${s.finalEvidencePassed}/${s.expectedQuestions}, 호출 ${s.apiCalls}회",
        )
        out.println("evalQuiz: 리포트 ${options.outDir.toAbsolutePath().normalize()}/${QuizEvalRunner.REPORT_MD} (·.json)")
        return 0
    }

    /** [dir] 바로 아래의 `.md` 파일(이름순). 폴더가 없으면 빈 목록. */
    fun noteFiles(dir: Path): List<Path> =
        if (!Files.isDirectory(dir)) {
            emptyList()
        } else {
            dir.listDirectoryEntries().filter { it.isRegularFile() && it.extension == "md" }.sortedBy { it.fileName.toString() }
        }

    /** 앱과 같은 환경변수 이름·기본값([AiProperties]). 간격은 [MIN_INTERVAL_MS] 이상. */
    fun properties(env: Map<String, String>): AiProperties {
        val d = AiProperties()
        fun str(
            name: String,
            default: String,
        ) = env[name]?.trim()?.takeIf { it.isNotEmpty() } ?: default
        return d.copy(
            provider = "gemini",
            minIntervalMs = maxOf(MIN_INTERVAL_MS, env["AI_MIN_INTERVAL_MS"]?.trim()?.toLongOrNull() ?: d.minIntervalMs),
            timeoutMs = env["AI_TIMEOUT_MS"]?.trim()?.toLongOrNull() ?: d.timeoutMs,
            quizModel = str("GEMINI_QUIZ_MODEL", d.quizModel),
            quizFallbackModel = env["GEMINI_QUIZ_FALLBACK_MODEL"]?.trim().orEmpty(),
        )
    }
}

/** 스프링 없이 돌면 logback 기본값이 DEBUG 라 HTTP 라이브러리 로그가 쏟아진다. 앱 로그(com.studynote)만 INFO 로 둔다. */
private fun quietLogs() {
    (LoggerFactory.getLogger(org.slf4j.Logger.ROOT_LOGGER_NAME) as? Logger)?.level = Level.WARN
    (LoggerFactory.getLogger("com.studynote") as? Logger)?.level = Level.INFO
}
