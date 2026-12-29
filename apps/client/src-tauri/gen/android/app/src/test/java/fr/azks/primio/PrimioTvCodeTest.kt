package fr.azks.primio

import org.junit.Assert.*
import org.junit.Test

class PrimioTvCodeTest {
    @Test fun scanQrLocally() {
        val id = java.util.UUID.randomUUID().toString()
        val bits = com.google.zxing.qrcode.QRCodeWriter().encode(
            "https://primio.azks.fr/tv#$id", com.google.zxing.BarcodeFormat.QR_CODE, 400, 400)
        val pixels = IntArray(400 * 400) { if (bits[it % 400, it / 400]) -16777216 else -1 }
        val bitmap = com.google.zxing.BinaryBitmap(com.google.zxing.common.HybridBinarizer(
            com.google.zxing.RGBLuminanceSource(400, 400, pixels)))
        val result = com.google.zxing.qrcode.QRCodeReader().decode(bitmap)
        assertEquals(id, PrimioTvCode.reference(result.text))
    }

    @Test fun onlyAcceptsPrimioTvReferences() {
        val id = "12345678-1234-4567-89ab-0123456789ab"
        val valid = "https://primio.azks.fr/tv#$id"
        assertEquals(id, PrimioTvCode.reference(valid))
        for (text in listOf(
            valid.replace("https:", "http:"), valid.replace(".fr/", ".fr.example/"),
            valid.replace("/tv#", "/tv?ref="), valid.replace(".fr/", ".fr@other.test/"),
            valid.replace("4567-", "2567-"), valid+"?next=1", valid+"\n", id, "PRMV2345"
        )) assertNull(PrimioTvCode.reference(text))
    }
}
