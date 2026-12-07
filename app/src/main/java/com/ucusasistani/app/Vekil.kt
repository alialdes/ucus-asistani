package com.ucusasistani.app

import android.content.Context
import android.net.Uri
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import java.io.ByteArrayInputStream
import java.io.File
import java.net.HttpURLConnection
import java.net.URL
import java.util.concurrent.Callable
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit

/**
 * Eski sunucu.ps1'in yerini tutar: sayfa "/api/..." adreslerini çağırır, istekler burada karşılanır.
 * Travelpayouts ve ADS-B servisleri tarayıcıdan doğrudan çağrıya izin vermediği için istekler yerel kodla yapılır;
 * API anahtarı sayfaya hiç verilmez.
 */
object Vekil {
    const val HOST = "appassets.androidplatform.net"
    const val KOK = "https://$HOST/"

    private val radarOnbellek = ConcurrentHashMap<String, Pair<Long, ByteArray>>()
    private val havuz = Executors.newCachedThreadPool()
    private val tpYol = Regex("^(aviasales/v3|v1|v2)/[a-z_/]+$")
    private val veriYol = Regex("^data/tr/(airlines|cities)\\.json$")
    private val turler = mapOf(
        "html" to "text/html", "js" to "text/javascript", "css" to "text/css", "json" to "application/json",
        "svg" to "image/svg+xml", "png" to "image/png", "ico" to "image/x-icon"
    )

    fun ayar(ctx: Context) = ctx.getSharedPreferences("ayarlar", Context.MODE_PRIVATE)

    fun token(ctx: Context): String = ayar(ctx).getString("token", null) ?: BuildConfig.VARSAYILAN_TOKEN

    fun tokenKaydet(ctx: Context, t: String): Boolean {
        val tok = t.trim()
        if (!Regex("^[A-Za-z0-9]{0,64}$").matches(tok)) return false
        ayar(ctx).edit().putString("token", tok).apply()
        return true
    }

    /** Basit GET: (durum kodu, gövde). Bağlantı hatasında istisna fırlatır. */
    fun al(url: String): Pair<Int, ByteArray> {
        val c = URL(url).openConnection() as HttpURLConnection
        c.connectTimeout = 15000
        c.readTimeout = 25000
        c.setRequestProperty("User-Agent", "UcusAsistani/1.0 (Android)")
        try {
            val kod = c.responseCode
            val s = if (kod in 200..399) c.inputStream else c.errorStream
            return kod to (s?.use { it.readBytes() } ?: ByteArray(0))
        } finally {
            c.disconnect()
        }
    }

    /** Travelpayouts Data API çağrısı; anahtar burada eklenir. */
    fun tpAl(ctx: Context, yol: String, sorgu: String?): Pair<Int, ByteArray> {
        val q = sorgu.orEmpty()
        return al("https://api.travelpayouts.com/$yol?" + q + (if (q.isNotEmpty()) "&" else "") + "token=" + token(ctx))
    }

    fun karsila(ctx: Context, req: WebResourceRequest): WebResourceResponse? {
        val u = req.url
        if (u.host != HOST) return null
        val yol = u.path ?: "/"
        return try {
            when {
                yol == "/api/status" -> json("""{"ok":true,"native":true,"hasToken":${token(ctx).isNotEmpty()}}""")
                yol.startsWith("/api/tp/") -> tp(ctx, yol.substring(8), u.encodedQuery)
                yol == "/api/radar" -> radar(u)
                yol.startsWith("/api/") -> json("""{"ok":false,"error":"bulunamadi"}""", 404)
                else -> varlik(ctx, yol)
            }
        } catch (e: Exception) {
            json("""{"ok":false,"error":${org.json.JSONObject.quote(e.message ?: e.javaClass.simpleName)}}""", 502)
        }
    }

    private fun tp(ctx: Context, alt: String, sorgu: String?): WebResourceResponse {
        if (veriYol.matches(alt)) {
            // Şehir ve havayolu adları: anahtarsız statik veri, haftada bir yenilenir
            val dosya = File(ctx.cacheDir, "onbellek-" + alt.replace('/', '-'))
            // Eşzamanlı isteklerde yarım yazılmış dosya okunmasın: tek seferde indirilir, geçici dosyadan taşınır
            val bayt = synchronized(this) {
                if (!dosya.exists() || System.currentTimeMillis() - dosya.lastModified() > 7 * 86_400_000L) {
                    val (kod, govde) = try { al("https://api.travelpayouts.com/$alt") } catch (e: Exception) { 0 to ByteArray(0) }
                    if (kod == 200 && govde.isNotEmpty()) {
                        val gecici = File(ctx.cacheDir, dosya.name + ".tmp")
                        gecici.writeBytes(govde)
                        if (!gecici.renameTo(dosya)) { dosya.writeBytes(govde); gecici.delete() }
                    }
                }
                if (dosya.exists()) dosya.readBytes() else null
            } ?: return json("""{"ok":false,"error":"veri_alinamadi"}""", 502)
            return yanit("application/json", 200, bayt)
        }
        if (token(ctx).isEmpty()) return json("""{"ok":false,"error":"no_token"}""", 401)
        if (!tpYol.matches(alt)) return json("""{"ok":false,"error":"izin verilmeyen yol"}""", 400)
        val (kod, govde) = tpAl(ctx, alt, sorgu)
        return yanit("application/json", if (kod in 300..399) 502 else kod, govde)
    }

    private fun radar(u: Uri): WebResourceResponse {
        val lat = u.getQueryParameter("lat")!!.toDouble()
        val lon = u.getQueryParameter("lon")!!.toDouble()
        val dist = (u.getQueryParameter("dist")?.toIntOrNull() ?: 120).coerceIn(5, 250)
        val la = String.format(java.util.Locale.US, "%.2f", lat)
        val lo = String.format(java.util.Locale.US, "%.2f", lon)
        // İki ücretsiz ADS-B ağı birlikte sorgulanır; birleştirme sayfada yapılır.
        val kaynaklar = linkedMapOf(
            "adsb.lol" to "https://api.adsb.lol/v2/point/$la/$lo/$dist",
            "adsb.fi" to "https://opendata.adsb.fi/api/v2/lat/$la/lon/$lo/dist/$dist"
        )
        // Aynı bölge için 8 sn içindeki istekler önbellekten; iki servis de hata verirse son veri "eski" işaretiyle döner
        val anahtar = "$la|$lo|$dist"
        val onceki = radarOnbellek[anahtar]
        val simdi = System.currentTimeMillis()
        if (onceki != null && simdi - onceki.first < 8000) return yanit("application/json", 200, onceki.second)
        var kod = 0
        val isler = kaynaklar.map { (ad, url) -> ad to havuz.submit(Callable { al(url) }) }
        val parcalar = ArrayList<String>()
        for ((ad, is_) in isler) {
            try {
                val (k, govde) = is_.get(27, TimeUnit.SECONDS)
                kod = k
                val metin = String(govde, Charsets.UTF_8)
                if (k in 200..299 && metin.trimStart().startsWith("{")) parcalar.add("""{"name":"$ad","data":$metin}""")
            } catch (e: Exception) {
                if (kod == 0) kod = -1
            }
        }
        if (parcalar.isNotEmpty()) {
            val bayt = ("""{"sources":[""" + parcalar.joinToString(",") + "]}").toByteArray()
            if (radarOnbellek.size > 40) radarOnbellek.clear()
            radarOnbellek[anahtar] = simdi to bayt
            return yanit("application/json", 200, bayt)
        }
        if (onceki != null) {
            return yanit("application/json", 200, onceki.second, mapOf("X-Radar-Stale" to ((simdi - onceki.first) / 1000).toString()))
        }
        val hata = when (kod) { 429 -> "rate_limit"; -1 -> "baglanti"; else -> "servis_$kod" }
        return json("""{"ok":false,"error":"$hata"}""", 503)
    }

    private fun varlik(ctx: Context, yol: String): WebResourceResponse {
        var rel = yol.trimStart('/')
        if (rel.isEmpty()) rel = "index.html"
        if (rel.contains("..")) return json("""{"error":"bulunamadi"}""", 404)
        val tur = turler[rel.substringAfterLast('.', "").lowercase()] ?: "application/octet-stream"
        return try {
            WebResourceResponse(tur, "utf-8", 200, "OK", mapOf("Cache-Control" to "no-cache"), ctx.assets.open("www/$rel"))
        } catch (e: java.io.IOException) {
            json("""{"error":"bulunamadi"}""", 404)
        }
    }

    private fun json(s: String, kod: Int = 200) = yanit("application/json", kod, s.toByteArray())

    private fun yanit(tur: String, kod: Int, govde: ByteArray, ek: Map<String, String> = emptyMap()): WebResourceResponse {
        val basliklar = HashMap<String, String>(ek)
        basliklar["Cache-Control"] = "no-store"
        if (ek.isNotEmpty()) basliklar["Access-Control-Expose-Headers"] = ek.keys.joinToString(",")
        return WebResourceResponse(tur, "utf-8", kod, if (kod in 200..299) "OK" else "Hata", basliklar, ByteArrayInputStream(govde))
    }
}
