package cn.argjiemi.rubbish

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class DraftStoreTest {
    @Test
    fun `round trip keeps body title and question`() {
        val draft = decodeDraft(encodeDraft("标题", "正文\n第二行", true))!!
        assertEquals("标题", draft.title)
        assertEquals("正文\n第二行", draft.body)
        assertTrue(draft.question)
    }

    @Test
    fun `empty and malformed payloads are ignored`() {
        assertNull(decodeDraft(null))
        assertNull(decodeDraft(""))
        assertNull(decodeDraft("not-json"))
        assertNull(decodeDraft(encodeDraft("", "", false)))
    }

    @Test
    fun `anonymous and signed-in drafts never share a slot`() {
        assertEquals("u0:new-topic", draftPreferenceKey(null, "new-topic"))
        assertEquals("u42:new-topic", draftPreferenceKey(42, "new-topic"))
        assertFalse(draftPreferenceKey(null, "new-topic") == draftPreferenceKey(42, "new-topic"))
    }
}
