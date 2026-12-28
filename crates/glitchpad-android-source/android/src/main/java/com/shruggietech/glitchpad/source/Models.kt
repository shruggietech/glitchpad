package com.shruggietech.glitchpad.source

import app.tauri.annotation.InvokeArg

@InvokeArg
class DrainArgs {
  var maximum: Int = 16
}

@InvokeArg
class TokenArgs {
  lateinit var bridgeToken: String
}

@InvokeArg
class ReadArgs {
  lateinit var bridgeToken: String
  var offset: Long = 0
  var length: Long = 0
}

@InvokeArg
class OpenStreamArgs {
  lateinit var bridgeToken: String
  var offset: Long = 0
  var totalBudget: Long = 0
}

@InvokeArg
class ReadStreamArgs {
  lateinit var streamToken: String
  var length: Long = 0
}

@InvokeArg
class StreamTokenArgs {
  lateinit var streamToken: String
}

@InvokeArg
class PickerArgs {
  var mediaType: String? = null
  var suggestedName: String? = null
  var bytes: IntArray? = null
  var protectedBridgeToken: String? = null
  var pdfBase64: String? = null
  var pdfRequest: String? = null
  var pdfExport: Boolean = false
}

@InvokeArg
class ImageExportArgs {
  lateinit var bridgeToken: String
  lateinit var requestId: String
  lateinit var sourceSha256: String
  var bytes: IntArray? = null
}

@InvokeArg
class ImageExportCancelArgs { lateinit var requestId: String }

internal enum class DeliveryKind(val wireName: String) {
  VIEW("view"),
  SHARE("share"),
  OPEN_RESULT("open_result"),
  CREATE_RESULT("create_result"),
}

internal data class DeliveryCandidate(
  val uri: android.net.Uri,
  val kind: DeliveryKind,
  val readOffered: Boolean,
  val writeOffered: Boolean,
  val persistenceOffered: Boolean,
)

internal data class NativeSource(
  val token: String,
  val uri: android.net.Uri,
  val kind: DeliveryKind,
  val readGranted: Boolean,
  val writeGranted: Boolean,
  val persistedRead: Boolean,
  val persistedWrite: Boolean,
)

internal data class NativeStream(
  val token: String,
  val sourceToken: String,
  val descriptor: android.os.ParcelFileDescriptor,
  val input: java.io.FileInputStream,
  var remaining: Long,
) : java.io.Closeable {
  override fun close() {
    runCatching(input::close)
    runCatching(descriptor::close)
  }
}

@InvokeArg
class DiagnosticEnvironmentArgs { var includeViewport: Boolean = false }

@InvokeArg
class DiagnosticShareArgs { lateinit var json: String }

@InvokeArg
class AndroidBackArgs { lateinit var requestId: String; var handled: Boolean = true }

@InvokeArg
class ClipboardTextArgs { lateinit var text: String }

@InvokeArg
class PdfPrintArgs {
  lateinit var operation: String
  lateinit var requestId: String
  lateinit var owner: String
  var pageCount: Int = 0
  var pageIndex: Int = 0
  var width: Double = 0.0
  var height: Double = 0.0
  var bytes: IntArray = intArrayOf()
  var sha256: String = ""
}
