package com.shruggietech.glitchpad.source

internal data class DocumentDestination(val authority: String?, val documentId: String?)

/** Pure preflight and readback rules shared by draft, copy, and diagnostic writes. */
internal object DocumentWritePolicy {
  /** Binary copies use a one-time destination grant. Text Save As keeps its restoration policy. */
  fun transientExport(mime: String?, protectedToken: String?): Boolean =
    protectedToken != null && mime == "application/octet-stream"

  // Adjacent decoded lengths can have the same encoded length. Count the
  // final unpadded bytes before showing the picker or allocating a PDF.
  fun pdfPayload(encoded: String) {
    val padding = when {
      encoded.endsWith("==") -> 2
      encoded.endsWith("=") -> 1
      else -> 0
    }
    if (encoded.length % 4 != 0) throw IllegalStateException("invalid_input")
    if (encoded.length / 4 * 3 - padding > 8 * 1024 * 1024) throw IllegalStateException("budget_exceeded")
  }

  fun payload(size: Int, name: String, mime: String?) {
    if (size !in 0..16 * 1024 * 1024) throw IllegalStateException("budget_exceeded")
    if (name.codePointCount(0, name.length) !in 1..256 || name.any { it.isISOControl() || it == '/' || it == '\\' })
      throw IllegalStateException("invalid_destination_name")
    if (mime != null && (mime.length > 128 || !mime.matches(Regex("[A-Za-z0-9.+-]+/[A-Za-z0-9.+-]+"))))
      throw IllegalStateException("invalid_media_type")
  }

  fun destination(sources: Collection<DocumentDestination>, destination: DocumentDestination, size: Long?) {
    if (destination.authority.isNullOrBlank() || destination.documentId.isNullOrEmpty())
      throw IllegalStateException("independent_destination_required")
    if (sources.any { it == destination }) throw IllegalStateException("original_destination_denied")
    if (size != 0L) throw IllegalStateException("destination_conflict")
  }

  fun descriptorSize(size: Long) {
    if (size != 0L) throw IllegalStateException("destination_conflict")
  }

  /** Compare the exact payload, reading at most one extra byte even for a misleading provider. */
  fun verifyStream(expected: ByteArray, input: java.io.InputStream) {
    val chunk = ByteArray(16 * 1024)
    var offset = 0
    while (offset < expected.size) {
      val count = input.read(chunk, 0, minOf(chunk.size, expected.size - offset))
      if (count <= 0) throw IllegalStateException("write_verification_failed")
      for (i in 0 until count) {
        if (chunk[i] != expected[offset++]) throw IllegalStateException("write_verification_failed")
      }
    }
    if (input.read() != -1) throw IllegalStateException("write_verification_failed")
  }
}
