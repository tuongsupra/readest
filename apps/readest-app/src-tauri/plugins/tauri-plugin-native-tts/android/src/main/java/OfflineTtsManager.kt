package com.readest.native_tts

import android.content.Context
import android.util.Base64
import android.util.Log
import com.k2fsa.sherpa.onnx.OfflineTts
import com.k2fsa.sherpa.onnx.OfflineTtsConfig
import com.k2fsa.sherpa.onnx.OfflineTtsModelConfig
import com.k2fsa.sherpa.onnx.OfflineTtsVitsModelConfig
import org.apache.commons.compress.archivers.tar.TarArchiveInputStream
import org.apache.commons.compress.compressors.bzip2.BZip2CompressorInputStream
import java.io.BufferedInputStream
import java.io.ByteArrayOutputStream
import java.io.File
import java.io.FileInputStream
import java.io.FileOutputStream
import java.net.HttpURLConnection
import java.net.URL
import java.nio.ByteBuffer
import java.nio.ByteOrder

data class OfflineTtsModelSpec(
    val id: String,
    val name: String,
    val lang: String,
    val sizeBytes: Long,
    val archiveName: String,
)

data class OfflineTtsModelInfo(
    val id: String,
    val name: String,
    val lang: String,
    val sizeBytes: Long,
    val installed: Boolean,
)

/**
 * Manages on-device Sherpa-ONNX (Piper VITS) TTS models for offline synthesis.
 *
 * Models are downloaded on demand from official k2-fsa/sherpa-onnx releases
 * into `context.filesDir/offline-tts/<id>` so the APK stays small. Synthesis
 * produces standard 16-bit mono PCM WAV bytes for Readest's BufferedTTSClient.
 */
class OfflineTtsManager(private val context: Context) {
    companion object {
        private const val TAG = "OfflineTtsManager"
        private const val BASE_URL =
            "https://github.com/k2-fsa/sherpa-onnx/releases/download/tts-models/"

        val CATALOG: List<OfflineTtsModelSpec> = listOf(
            OfflineTtsModelSpec(
                id = "vits-piper-vi_VN-vais1000-medium-int8",
                name = "Tiếng Việt · Vais1000 (Nhẹ)",
                lang = "vi-VN",
                sizeBytes = 21_574_925L,
                archiveName = "vits-piper-vi_VN-vais1000-medium-int8.tar.bz2",
            ),
            OfflineTtsModelSpec(
                id = "vits-piper-vi_VN-vais1000-medium",
                name = "Tiếng Việt · Vais1000 (Chuẩn)",
                lang = "vi-VN",
                sizeBytes = 67_154_040L,
                archiveName = "vits-piper-vi_VN-vais1000-medium.tar.bz2",
            ),
            OfflineTtsModelSpec(
                id = "vits-piper-vi_VN-25hours_single-low-int8",
                name = "Tiếng Việt · 25h Single (Nhẹ)",
                lang = "vi-VN",
                sizeBytes = 21_222_102L,
                archiveName = "vits-piper-vi_VN-25hours_single-low-int8.tar.bz2",
            ),
            OfflineTtsModelSpec(
                id = "vits-piper-en_US-amy-medium-int8",
                name = "English (US) · Amy (Fast)",
                lang = "en-US",
                sizeBytes = 21_028_122L,
                archiveName = "vits-piper-en_US-amy-medium-int8.tar.bz2",
            ),
            OfflineTtsModelSpec(
                id = "vits-piper-en_US-lessac-medium-int8",
                name = "English (US) · Lessac (Fast)",
                lang = "en-US",
                sizeBytes = 20_969_179L,
                archiveName = "vits-piper-en_US-lessac-medium-int8.tar.bz2",
            ),
        )
    }

    private val rootDir: File
        get() = File(context.filesDir, "offline-tts")

    private val engineLock = Any()
    private var loadedModelId: String? = null
    private var engine: OfflineTts? = null

    private fun modelDir(modelId: String): File = File(rootDir, modelId)

    private fun findModelFiles(dir: File): Triple<File, File, File>? {
        if (!dir.isDirectory) return null
        val onnx = dir.listFiles()?.firstOrNull { it.isFile && it.name.endsWith(".onnx") } ?: return null
        val tokens = File(dir, "tokens.txt")
        val espeakDir = File(dir, "espeak-ng-data")
        if (!tokens.isFile || !espeakDir.isDirectory) return null
        return Triple(onnx, tokens, espeakDir)
    }

    fun isInstalled(modelId: String): Boolean = findModelFiles(modelDir(modelId)) != null

    fun listModels(): List<OfflineTtsModelInfo> = CATALOG.map { spec ->
        OfflineTtsModelInfo(
            id = spec.id,
            name = spec.name,
            lang = spec.lang,
            sizeBytes = spec.sizeBytes,
            installed = isInstalled(spec.id),
        )
    }

    fun downloadModel(modelId: String, onProgress: (Int) -> Unit) {
        val spec = CATALOG.firstOrNull { it.id == modelId }
            ?: throw IllegalArgumentException("Unknown offline TTS model: $modelId")

        rootDir.mkdirs()
        val archiveFile = File(rootDir, "${spec.id}.tar.bz2.part")
        val extractTmp = File(rootDir, "${spec.id}.tmp")
        val finalDir = modelDir(spec.id)

        try {
            if (archiveFile.exists()) archiveFile.delete()
            if (extractTmp.exists()) extractTmp.deleteRecursively()

            val url = URL(BASE_URL + spec.archiveName)
            val conn = (url.openConnection() as HttpURLConnection).apply {
                instanceFollowRedirects = true
                connectTimeout = 30_000
                readTimeout = 60_000
                setRequestProperty("User-Agent", "Readest-Android-OfflineTTS")
            }
            val status = conn.responseCode
            if (status !in 200..299) {
                throw IllegalStateException("Download failed with HTTP $status")
            }

            val total = conn.contentLengthLong.takeIf { it > 0 } ?: spec.sizeBytes
            var downloaded = 0L
            var lastPercent = -1

            conn.inputStream.use { input ->
                FileOutputStream(archiveFile).use { output ->
                    val buffer = ByteArray(64 * 1024)
                    while (true) {
                        val read = input.read(buffer)
                        if (read <= 0) break
                        output.write(buffer, 0, read)
                        downloaded += read
                        // Reserve 0..85% for network download, 85..100% for extraction
                        val percent = ((downloaded * 85L) / total).toInt().coerceIn(0, 85)
                        if (percent != lastPercent) {
                            lastPercent = percent
                            onProgress(percent)
                        }
                    }
                }
            }
            conn.disconnect()

            onProgress(88)
            extractTarBz2(archiveFile, extractTmp)
            onProgress(98)

            if (findModelFiles(extractTmp) == null) {
                throw IllegalStateException("Extracted model is missing .onnx, tokens.txt, or espeak-ng-data")
            }

            synchronized(engineLock) {
                if (loadedModelId == modelId) {
                    engine?.free()
                    engine = null
                    loadedModelId = null
                }
            }

            if (finalDir.exists()) finalDir.deleteRecursively()
            if (!extractTmp.renameTo(finalDir)) {
                extractTmp.copyRecursively(finalDir, overwrite = true)
                extractTmp.deleteRecursively()
            }
            onProgress(100)
        } finally {
            if (archiveFile.exists()) archiveFile.delete()
            if (extractTmp.exists()) extractTmp.deleteRecursively()
        }
    }

    private fun extractTarBz2(archiveFile: File, targetDir: File) {
        targetDir.mkdirs()
        val targetCanonical = targetDir.canonicalPath + File.separator
        FileInputStream(archiveFile).use { fis ->
            BufferedInputStream(fis, 64 * 1024).use { bis ->
                BZip2CompressorInputStream(bis).use { bzis ->
                    TarArchiveInputStream(bzis).use { tis ->
                        val buffer = ByteArray(64 * 1024)
                        while (true) {
                            val entry = tis.nextEntry ?: break
                            val rawName = entry.name.trimStart('/')
                            // Strip the archive's single top-level directory prefix
                            val slash = rawName.indexOf('/')
                            if (slash < 0) continue
                            val relPath = rawName.substring(slash + 1)
                            if (relPath.isEmpty()) continue

                            val outFile = File(targetDir, relPath)
                            val outCanonical = outFile.canonicalPath
                            if (!outCanonical.startsWith(targetCanonical)) {
                                throw SecurityException("Blocked unsafe tar entry: $rawName")
                            }

                            if (entry.isDirectory) {
                                outFile.mkdirs()
                            } else {
                                outFile.parentFile?.mkdirs()
                                FileOutputStream(outFile).use { fos ->
                                    while (true) {
                                        val read = tis.read(buffer)
                                        if (read <= 0) break
                                        fos.write(buffer, 0, read)
                                    }
                                }
                            }
                        }
                    }
                }
            }
        }
    }

    fun deleteModel(modelId: String) {
        synchronized(engineLock) {
            if (loadedModelId == modelId) {
                engine?.free()
                engine = null
                loadedModelId = null
            }
        }
        val dir = modelDir(modelId)
        if (dir.exists()) dir.deleteRecursively()
    }

    fun synthesizeWavBase64(modelId: String, text: String, sid: Int = 0): Pair<String, Int> {
        val trimmed = text.trim()
        if (trimmed.isEmpty()) {
            throw IllegalArgumentException("Empty text")
        }

        val audio = synchronized(engineLock) {
            val tts = ensureEngineLoadedLocked(modelId)
            tts.generate(text = trimmed, sid = sid, speed = 1.0f)
        }

        val wavBytes = encodePcm16Wav(audio.samples, audio.sampleRate)
        return Pair(Base64.encodeToString(wavBytes, Base64.NO_WRAP), audio.sampleRate)
    }

    private fun ensureEngineLoadedLocked(modelId: String): OfflineTts {
        val current = engine
        if (current != null && loadedModelId == modelId) {
            return current
        }
        current?.free()
        engine = null
        loadedModelId = null

        val files = findModelFiles(modelDir(modelId))
            ?: throw IllegalStateException("Offline TTS model is not installed: $modelId")
        val (onnx, tokens, espeakDir) = files

        val config = OfflineTtsConfig(
            model = OfflineTtsModelConfig(
                vits = OfflineTtsVitsModelConfig(
                    model = onnx.absolutePath,
                    tokens = tokens.absolutePath,
                    dataDir = espeakDir.absolutePath,
                ),
                numThreads = 2,
                debug = false,
                provider = "cpu",
            ),
            maxNumSentences = 1,
        )

        Log.d(TAG, "Loading offline TTS model $modelId from ${onnx.absolutePath}")
        val created = OfflineTts(assetManager = null, config = config)
        engine = created
        loadedModelId = modelId
        return created
    }

    fun unload() {
        synchronized(engineLock) {
            engine?.free()
            engine = null
            loadedModelId = null
        }
    }

    private fun encodePcm16Wav(samples: FloatArray, sampleRate: Int): ByteArray {
        val numChannels = 1
        val bitsPerSample = 16
        val byteRate = sampleRate * numChannels * (bitsPerSample / 8)
        val blockAlign = numChannels * (bitsPerSample / 8)
        val dataSize = samples.size * 2
        val totalSize = 36 + dataSize

        val out = ByteArrayOutputStream(44 + dataSize)
        val header = ByteBuffer.allocate(44).order(ByteOrder.LITTLE_ENDIAN).apply {
            put("RIFF".toByteArray(Charsets.US_ASCII))
            putInt(totalSize)
            put("WAVE".toByteArray(Charsets.US_ASCII))
            put("fmt ".toByteArray(Charsets.US_ASCII))
            putInt(16) // PCM chunk size
            putShort(1) // PCM format
            putShort(numChannels.toShort())
            putInt(sampleRate)
            putInt(byteRate)
            putShort(blockAlign.toShort())
            putShort(bitsPerSample.toShort())
            put("data".toByteArray(Charsets.US_ASCII))
            putInt(dataSize)
        }
        out.write(header.array())

        val pcm = ByteBuffer.allocate(dataSize).order(ByteOrder.LITTLE_ENDIAN)
        for (sample in samples) {
            val clamped = sample.coerceIn(-1.0f, 1.0f)
            val s16 = (clamped * 32767.0f).toInt().coerceIn(-32768, 32767).toShort()
            pcm.putShort(s16)
        }
        out.write(pcm.array())
        return out.toByteArray()
    }
}
