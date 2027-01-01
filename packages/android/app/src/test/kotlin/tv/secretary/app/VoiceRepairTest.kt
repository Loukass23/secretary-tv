package tv.secretary.app

import java.io.File
import java.nio.file.Files
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertThrows
import org.junit.Assert.assertTrue
import org.junit.Test

class VoiceRepairTest {
    private val kept = File(Files.createTempDirectory("voice").toFile(), "voice-service")
    private var setting = ""
    private val written = mutableListOf<String>()
    private fun renew(pause: () -> Unit = {}) =
        VoiceRepair.renew(kept, { setting }, { setting = it; written += it }, pause)

    @Test
    fun `the setting is empty for a moment, then the same again`() {
        setting = "a/.Voice"
        var between = "?"
        assertTrue(renew { between = setting })
        assertEquals("", between)
        assertEquals(listOf("", "a/.Voice"), written)
        assertFalse(kept.exists())
    }

    @Test
    fun `what ended halfway is finished the next time`() {
        setting = "a/.Voice"
        assertThrows(IllegalStateException::class.java) { renew { error("switched off") } }
        assertEquals("", setting)
        assertTrue(renew())
        assertEquals("a/.Voice", setting)
        assertFalse(kept.exists())
    }

    @Test
    fun `a device without an assistant keeps none`() {
        assertFalse(renew())
        assertEquals(emptyList<String>(), written)
    }

    @Test
    fun `one chosen in the meantime stays`() {
        setting = "a/.Voice"
        assertFalse(renew { setting = "b/.Other" })
        assertEquals("b/.Other", setting)
        assertFalse(kept.exists())
        assertTrue(renew())
        assertEquals("b/.Other", setting)
    }
}
