package com.tomy.httnavicompanion.audio

import android.content.Context
import android.media.MediaPlayer
import com.tomy.httnavicompanion.data.AudioFocusCoordinator
import java.io.File

object KOnVoiceStitcher {
    private var activePlayer: MediaPlayer? = null

    private fun resolveAtomFile(context: Context, lang: String, charId: String, key: String): File? {
        val f = File(context.filesDir, "ClonedVoices/$lang/$charId/$key.mp3")
        return if (f.exists() && f.length() > 1000) f else null
    }

    fun hasClonedVoicePack(context: Context, lang: String, charId: String): Boolean =
        resolveAtomFile(context, lang, charId, "turn_left") != null

    fun distanceAtomKey(meters: Int): String? = when {
        meters < 30 -> null
        meters <= 75 -> "dist_50"
        meters <= 125 -> "dist_100"
        meters <= 175 -> "dist_150"
        meters <= 250 -> "dist_200"
        meters <= 350 -> "dist_300"
        meters <= 450 -> "dist_400"
        meters <= 550 -> "dist_500"
        meters <= 650 -> "dist_600"
        meters <= 750 -> "dist_700"
        meters <= 850 -> "dist_800"
        meters <= 950 -> "dist_900"
        meters <= 1500 -> "dist_1k"
        meters <= 2500 -> "dist_2k"
        meters <= 4000 -> "dist_3k"
        else -> "dist_5k"
    }

    fun speakNavigation(context: Context, lang: String, charId: String, distanceMeters: Int, maneuverKey: String): Boolean {
        val keys = mutableListOf<String>()
        distanceAtomKey(distanceMeters)?.let {
            keys.add("prefix_ahead")
            keys.add(it)
        }
        keys.add(maneuverKey)
        return playSequence(context, lang, charId, keys)
    }

    fun playSequence(context: Context, lang: String, charId: String, keys: List<String>): Boolean {
        val files = keys.mapNotNull { resolveAtomFile(context, lang, charId, it) }
        if (files.size != keys.size || files.isEmpty()) return false
        stop()
        AudioFocusCoordinator.acquireDuck("cloned_voice_stitch")
        playNext(files, 0)
        return true
    }

    private fun playNext(files: List<File>, idx: Int) {
        if (idx >= files.size) {
            stop()
            return
        }
        runCatching {
            val mp = MediaPlayer()
            activePlayer = mp
            mp.setDataSource(files[idx].absolutePath)
            mp.setOnCompletionListener {
                runCatching { it.release() }
                if (activePlayer === it) activePlayer = null
                playNext(files, idx + 1)
            }
            mp.setOnErrorListener { player, _, _ ->
                runCatching { player.release() }
                if (activePlayer === player) activePlayer = null
                stop()
                true
            }
            mp.prepare()
            mp.start()
        }.onFailure {
            stop()
        }
    }

    fun stop() {
        runCatching {
            activePlayer?.stop()
            activePlayer?.release()
        }
        activePlayer = null
        AudioFocusCoordinator.releaseDuck("cloned_voice_stitch")
    }
}
