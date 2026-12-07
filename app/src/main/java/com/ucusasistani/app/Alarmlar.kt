package com.ucusasistani.app

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.job.JobInfo
import android.app.job.JobParameters
import android.app.job.JobScheduler
import android.app.job.JobService
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import org.json.JSONArray
import org.json.JSONObject
import java.text.NumberFormat
import java.util.Locale

/**
 * Fiyat alarmları. Kayıt biçimi (JSON dizi, sayfa ile ortak):
 * {id, from:{code,name}, to:{code,name}, dep, ret|null, direct, target|null, on, last|null, lastAt, hist:[[ms,fiyat]], notified|null}
 */
object Alarmlar {
    private const val KANAL = "fiyat"
    private const val IS_NO = 4107

    fun oku(ctx: Context): String = Vekil.ayar(ctx).getString("alarmlar", "[]") ?: "[]"

    fun yaz(ctx: Context, json: String) {
        JSONArray(json) // geçersizse istisna
        Vekil.ayar(ctx).edit().putString("alarmlar", json).apply()
    }

    fun saat(ctx: Context): Int = Vekil.ayar(ctx).getInt("kontrolSaat", 6)

    /** Arka plan kontrolünü kurar; açık alarm yoksa ya da anahtar yoksa iptal eder. */
    fun planla(ctx: Context, zorla: Boolean = false) {
        val js = ctx.getSystemService(JobScheduler::class.java)
        val acik = try { val a = JSONArray(oku(ctx)); (0 until a.length()).any { a.getJSONObject(it).optBoolean("on", true) } } catch (e: Exception) { false }
        if (!acik) { js.cancel(IS_NO); return }
        val sure = saat(ctx) * 3_600_000L
        val mevcut = js.getPendingJob(IS_NO)
        if (!zorla && mevcut != null && mevcut.intervalMillis == sure) return
        js.schedule(
            JobInfo.Builder(IS_NO, ComponentName(ctx, AlarmIsi::class.java))
                .setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY)
                .setPeriodic(sure)
                .setPersisted(true)
                .build()
        )
    }

    /** Bir rota için önbellekteki en düşük fiyatı getirir; yoksa null. */
    private val gun = java.text.SimpleDateFormat("yyyy-MM-dd", Locale.US)

    private fun kaydir(tarih: String, n: Int): String {
        val c = java.util.Calendar.getInstance()
        c.time = gun.parse(tarih)!!
        c.add(java.util.Calendar.DAY_OF_YEAR, n)
        return gun.format(c.time)
    }

    /**
     * Aramadaki mantığın aynısı: gidiş (ve varsa dönüş) tarihinin ±esneklik penceresindeki en düşük fiyat.
     * Ay bazında sorgulanır, pencere burada süzülür. Fiyat yoksa null.
     */
    private fun enDusuk(ctx: Context, a: JSONObject): Double? {
        val dep = a.getString("dep")
        val ret = if (a.isNull("ret")) "" else a.optString("ret")
        val esnek = a.optInt("flex", 0)
        val direkt = a.optBoolean("direct")
        val alt = kaydir(dep, -esnek); val ust = kaydir(dep, esnek)
        val dAlt = if (ret.isNotEmpty()) kaydir(ret, -esnek) else ""; val dUst = if (ret.isNotEmpty()) kaydir(ret, esnek) else ""
        val taban = "origin=${a.getJSONObject("from").getString("code")}&destination=${a.getJSONObject("to").getString("code")}" +
            "&one_way=${ret.isEmpty()}&currency=try&market=tr&sorting=price&limit=1000"
        var en: Double? = null
        for (ay in linkedSetOf(alt.substring(0, 7), dep.substring(0, 7), ust.substring(0, 7))) {
            for (d in if (direkt) listOf("true") else listOf("false", "true")) {
                try {
                    val (kod, govde) = Vekil.tpAl(ctx, "aviasales/v3/prices_for_dates", "$taban&departure_at=$ay&direct=$d")
                    if (kod != 200) continue
                    val veri = JSONObject(String(govde, Charsets.UTF_8)).optJSONArray("data") ?: continue
                    for (i in 0 until veri.length()) {
                        val t = veri.getJSONObject(i)
                        val g = t.optString("departure_at").take(10)
                        if (g.length < 10 || g < alt || g > ust) continue
                        val donus = if (t.isNull("return_at")) "" else t.optString("return_at").take(10)
                        if (ret.isNotEmpty()) { if (donus.length < 10 || donus < dAlt || donus > dUst || donus < g) continue }
                        else if (donus.isNotEmpty()) continue
                        if (direkt && (t.optInt("transfers") > 0 || (ret.isNotEmpty() && t.optInt("return_transfers") > 0))) continue
                        val p = t.optDouble("price", Double.NaN)
                        if (!p.isNaN() && p > 0 && (en == null || p < en)) en = p
                    }
                } catch (e: Exception) { /* bir sonraki kontrolde yeniden denenir */ }
            }
        }
        return en
    }

    /** Tüm açık alarmları kontrol eder, geçmişi günceller, gerekirse bildirim gönderir. Kontrol edilen alarm sayısını döndürür. */
    @Synchronized
    fun kontrolEt(ctx: Context): Int {
        if (Vekil.token(ctx).isEmpty()) return 0
        val dizi = JSONArray(oku(ctx))
        val bugun = gun.format(java.util.Date())
        var sayi = 0
        for (i in 0 until dizi.length()) {
            val a = dizi.getJSONObject(i)
            if (!a.optBoolean("on", true)) continue
            if (kaydir(a.getString("dep"), a.optInt("flex", 0)) < bugun) { a.put("on", false); a.put("expired", true); continue }
            val fiyat = enDusuk(ctx, a)
            val simdi = System.currentTimeMillis()
            a.put("lastAt", simdi)
            sayi++
            if (fiyat == null) continue
            val once = if (a.isNull("last")) null else a.optDouble("last")
            val hedef = if (a.isNull("target")) null else a.optDouble("target")
            val bildirilen = if (a.isNull("notified")) null else a.optDouble("notified")
            val gecmis = a.optJSONArray("hist") ?: JSONArray().also { a.put("hist", it) }
            val son = if (gecmis.length() > 0) gecmis.getJSONArray(gecmis.length() - 1) else null
            if (son == null || son.getDouble(1) != fiyat || simdi - son.getLong(0) > 12 * 3_600_000L) {
                gecmis.put(JSONArray().put(simdi).put(fiyat))
                while (gecmis.length() > 40) gecmis.remove(0)
            }
            a.put("last", fiyat)
            val hedefte = hedef != null && fiyat <= hedef && bildirilen != fiyat
            val dustu = once != null && fiyat <= once * 0.97
            if (hedefte || dustu) {
                a.put("notified", fiyat)
                bildir(ctx, a, fiyat, once, hedefte)
            }
        }
        Vekil.ayar(ctx).edit().putString("alarmlar", dizi.toString()).apply()
        return sayi
    }

    private fun tl(n: Double): String = NumberFormat.getCurrencyInstance(Locale("tr", "TR")).apply { maximumFractionDigits = 0 }.format(n)

    private fun bildir(ctx: Context, a: JSONObject, fiyat: Double, once: Double?, hedefte: Boolean) {
        val nm = ctx.getSystemService(NotificationManager::class.java)
        nm.createNotificationChannel(NotificationChannel(KANAL, "Fiyat alarmları", NotificationManager.IMPORTANCE_DEFAULT))
        val rota = a.getJSONObject("from").optString("name") + " → " + a.getJSONObject("to").optString("name")
        val baslik = if (hedefte) "Hedef fiyata ulaşıldı: ${tl(fiyat)}" else "Fiyat düştü: ${tl(fiyat)}"
        val metin = rota + " · " + a.optString("dep") + (if (once != null && once > fiyat) " · önceki ${tl(once)}" else "")
        val ac = PendingIntent.getActivity(
            ctx, 0, Intent(ctx, MainActivity::class.java).putExtra("sekme", "takip").addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP),
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )
        val n = Notification.Builder(ctx, KANAL)
            .setSmallIcon(R.drawable.ic_bildirim)
            .setColor(0xFF2A78D6.toInt())
            .setContentTitle(baslik)
            .setContentText(metin)
            .setStyle(Notification.BigTextStyle().bigText(metin))
            .setContentIntent(ac)
            .setAutoCancel(true)
            .build()
        try { nm.notify(a.optString("id").hashCode(), n) } catch (e: SecurityException) { /* bildirim izni yok */ }
    }
}

/** Belirlenen aralıkla (varsayılan 6 saat) çalışır; uygulama kapalıyken de fiyatları kontrol eder. */
class AlarmIsi : JobService() {
    override fun onStartJob(params: JobParameters): Boolean {
        Thread {
            try { Alarmlar.kontrolEt(applicationContext) } catch (e: Exception) { }
            jobFinished(params, false)
        }.start()
        return true
    }

    override fun onStopJob(params: JobParameters): Boolean = false
}
