package com.shruggietech.glitchpad.source

import org.junit.Assert.assertEquals
import org.junit.Test

class DocumentWritePolicyTest {
  private fun refuses(code: String, action: () -> Unit) {
    try { action(); throw AssertionError("unsafe document write accepted") }
    catch (error: IllegalStateException) { assertEquals(code, error.message) }
  }

  @Test fun refusesKnownSourceAliasesAndNonemptyOrUnknownDestinationsBeforeWrite() {
    val source = DocumentDestination("provider", "source")
    refuses("original_destination_denied") { DocumentWritePolicy.destination(listOf(source), source, 0) }
    refuses("destination_conflict") { DocumentWritePolicy.destination(emptyList(), DocumentDestination("provider", "new"), 4) }
    refuses("destination_conflict") { DocumentWritePolicy.destination(emptyList(), DocumentDestination("provider", "new"), null) }
    refuses("independent_destination_required") { DocumentWritePolicy.destination(emptyList(), DocumentDestination(null, null), 0) }
    DocumentWritePolicy.destination(listOf(source), DocumentDestination("provider", "new"), 0)
    DocumentWritePolicy.destination(emptyList(), DocumentDestination("provider", "draft"), 0)
  }

  @Test fun pdfBudgetIncludesTheLastUnpaddedByte() {
    val limit = 8 * 1024 * 1024
    val encoded = "A".repeat((limit + 2) / 3 * 4)
    DocumentWritePolicy.pdfPayload(encoded.dropLast(1) + "=")
    refuses("budget_exceeded") { DocumentWritePolicy.pdfPayload(encoded) }
    refuses("invalid_input") { DocumentWritePolicy.pdfPayload("AAA") }
  }

  @Test fun descriptorAndReadbackPreventMisreportedSizeAndPartialSuccess() {
    refuses("destination_conflict") { DocumentWritePolicy.descriptorSize(3) }
    refuses("destination_conflict") { DocumentWritePolicy.descriptorSize(-1) }
    DocumentWritePolicy.descriptorSize(0)
    refuses("write_verification_failed") { DocumentWritePolicy.verifyStream(byteArrayOf(1,2,3), byteArrayOf(1,2).inputStream()) }
    DocumentWritePolicy.verifyStream(byteArrayOf(1,2,3), byteArrayOf(1,2,3).inputStream())
    DocumentWritePolicy.verifyStream(byteArrayOf(), byteArrayOf().inputStream())
  }

  @Test fun binaryCopyDoesNotAcquirePersistentAccessToExportedFiles() {
    assertEquals(true, DocumentWritePolicy.transientExport("application/octet-stream", "source"))
    assertEquals(false, DocumentWritePolicy.transientExport("application/octet-stream", null))
    assertEquals(false, DocumentWritePolicy.transientExport("text/plain", "source"))
    val binary = byteArrayOf(0, -1, 10, 0, -128)
    DocumentWritePolicy.verifyStream(binary, binary.copyOf().inputStream())
    refuses("write_verification_failed") { DocumentWritePolicy.verifyStream(binary, binary.reversedArray().inputStream()) }
  }

  @Test fun pdfReadbackRejectsPartialWritesAndStopsAtFirstExtraByte() {
    val bytes = "%PDF-1.7".toByteArray()
    DocumentWritePolicy.verifyStream(bytes, bytes.inputStream())
    refuses("write_verification_failed") { DocumentWritePolicy.verifyStream(bytes, bytes.copyOf(4).inputStream()) }
    refuses("write_verification_failed") { DocumentWritePolicy.verifyStream(bytes, bytes.reversedArray().inputStream()) }
    val extra = (bytes + ByteArray(1024)).inputStream()
    refuses("write_verification_failed") { DocumentWritePolicy.verifyStream(bytes, extra) }
    assertEquals(1023, extra.available())
  }

  @Test fun payloadBoundsNameAndMimeAreCheckedBeforePicker() {
    DocumentWritePolicy.payload(0, "untitled.md", "text/markdown")
    DocumentWritePolicy.payload(16 * 1024 * 1024, "Unicode 文本.txt", null)
    refuses("budget_exceeded") { DocumentWritePolicy.payload(16 * 1024 * 1024 + 1, "x", null) }
    for (name in listOf("", "../private", "a\\b", "line\nname", "x".repeat(257))) {
      refuses("invalid_destination_name") { DocumentWritePolicy.payload(1, name, null) }
    }
    refuses("invalid_media_type") { DocumentWritePolicy.payload(1, "x", "text/plain\nprivate") }
  }
}
