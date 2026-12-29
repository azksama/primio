package fr.azks.primio

internal object PrimioTvCode {
    private val pattern = Regex("""https://primio[.]azks[.]fr/tv#([a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12})""")
    fun reference(raw: String): String? = pattern.matchEntire(raw)?.groupValues?.get(1)
}
