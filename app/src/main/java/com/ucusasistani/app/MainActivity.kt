package com.ucusasistani.app

import android.Manifest
import android.annotation.SuppressLint
import android.app.Activity
import android.content.Intent
import android.content.pm.PackageManager
import android.content.res.Configuration
import android.graphics.Color
import android.location.Location
import android.location.LocationManager
import android.os.Build
import android.os.Bundle
import android.view.View
import android.view.WindowInsets
import android.view.WindowInsetsController
import android.webkit.JavascriptInterface
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.FrameLayout

class MainActivity : Activity() {
    private lateinit var web: WebView
    private lateinit var cerceve: FrameLayout

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(b: Bundle?) {
        super.onCreate(b)
        web = WebView(this)
        cerceve = FrameLayout(this).apply { addView(web, FrameLayout.LayoutParams(-1, -1)) }
        setContentView(cerceve)
        // Kenardan kenara çizimde durum çubuğu, gezinme çubuğu ve klavye boşlukları çerçeveye verilir
        cerceve.setOnApplyWindowInsetsListener { v, ins ->
            if (Build.VERSION.SDK_INT >= 30) {
                val i = ins.getInsets(WindowInsets.Type.systemBars() or WindowInsets.Type.displayCutout() or WindowInsets.Type.ime())
                v.setPadding(i.left, i.top, i.right, i.bottom)
            } else {
                @Suppress("DEPRECATION")
                v.setPadding(ins.systemWindowInsetLeft, ins.systemWindowInsetTop, ins.systemWindowInsetRight, ins.systemWindowInsetBottom)
            }
            ins
        }
        cubuklar(false)

        web.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            setSupportZoom(false)
            textZoom = 100
        }
        if (BuildConfig.DEBUG) WebView.setWebContentsDebuggingEnabled(true)
        web.overScrollMode = View.OVER_SCROLL_NEVER
        web.addJavascriptInterface(Kopru(), "Android")
        web.webChromeClient = WebChromeClient()
        web.webViewClient = object : WebViewClient() {
            override fun shouldInterceptRequest(view: WebView, req: WebResourceRequest): WebResourceResponse? =
                Vekil.karsila(applicationContext, req)

            // Uygulama dışı bağlantılar (bilet siteleri vb.) telefonun tarayıcısında açılır
            override fun shouldOverrideUrlLoading(view: WebView, req: WebResourceRequest): Boolean {
                if (req.url.host == Vekil.HOST) return false
                try { startActivity(Intent(Intent.ACTION_VIEW, req.url)) } catch (e: Exception) { }
                return true
            }
        }
        if (b == null || web.restoreState(b) == null) {
            val sekme = intent?.getStringExtra("sekme")
            web.loadUrl(Vekil.KOK + "index.html" + (if (sekme != null) "#$sekme" else ""))
        }
        Alarmlar.planla(this)
    }

    override fun onSaveInstanceState(out: Bundle) {
        super.onSaveInstanceState(out)
        web.saveState(out)
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        intent.getStringExtra("sekme")?.let { js("showView('$it')") }
    }

    // Telefon açık/koyu moda geçince sayfa temasını yeniden uygular
    override fun onConfigurationChanged(c: Configuration) {
        super.onConfigurationChanged(c)
        js("window.onSistemTema && onSistemTema()")
    }

    override fun onResume() { super.onResume(); web.onResume(); js("window.onUygulamaOne && onUygulamaOne()") }
    override fun onPause() { web.onPause(); super.onPause() }

    @Deprecated("Geri tuşu önce sayfaya sorulur")
    override fun onBackPressed() {
        web.evaluateJavascript("(window.geriTusu && geriTusu()) ? 1 : 0") { r -> if (r != "1") moveTaskToBack(true) }
    }

    private fun js(kod: String) = web.post { web.evaluateJavascript(kod, null) }

    /** Durum ve gezinme çubuğu renklerini temaya uydurur. */
    private fun cubuklar(koyu: Boolean) {
        cerceve.setBackgroundColor(if (koyu) Color.parseColor("#141518") else Color.WHITE)
        if (Build.VERSION.SDK_INT >= 30) {
            val m = WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS or WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS
            window.insetsController?.setSystemBarsAppearance(if (koyu) 0 else m, m)
        } else {
            @Suppress("DEPRECATION")
            window.decorView.systemUiVisibility =
                if (koyu) 0 else View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR or View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR
        }
    }

    // ---------- konum ----------
    private fun konumIste() {
        if (checkSelfPermission(Manifest.permission.ACCESS_COARSE_LOCATION) == PackageManager.PERMISSION_GRANTED) konumAl()
        else requestPermissions(arrayOf(Manifest.permission.ACCESS_COARSE_LOCATION, Manifest.permission.ACCESS_FINE_LOCATION), 1)
    }

    override fun onRequestPermissionsResult(kod: Int, izinler: Array<out String>, sonuc: IntArray) {
        super.onRequestPermissionsResult(kod, izinler, sonuc)
        if (kod == 1) { if (sonuc.any { it == PackageManager.PERMISSION_GRANTED }) konumAl() else konumBitti(null, "izin") }
        if (kod == 2) js("window.onBildirimIzni && onBildirimIzni(${sonuc.firstOrNull() == PackageManager.PERMISSION_GRANTED})")
    }

    @SuppressLint("MissingPermission")
    private fun konumAl() {
        try {
            val lm = getSystemService(LocationManager::class.java)
            val saglayicilar = listOf("fused", LocationManager.NETWORK_PROVIDER, LocationManager.GPS_PROVIDER)
                .filter { try { lm.isProviderEnabled(it) } catch (e: Exception) { false } }
            val son = saglayicilar.mapNotNull { try { lm.getLastKnownLocation(it) } catch (e: Exception) { null } }.maxByOrNull { it.time }
            if (son != null && System.currentTimeMillis() - son.time < 10 * 60_000L) { konumBitti(son, null); return }
            if (saglayicilar.isEmpty()) { konumBitti(null, "kapali"); return }
            if (Build.VERSION.SDK_INT >= 30) {
                // Sağlayıcılar sırayla denenir (birleşik → ağ → GPS); biri konum veremezse sıradakine geçilir
                fun dene(i: Int) {
                    if (i >= saglayicilar.size) { konumBitti(son, if (son == null) "bulunamadi" else null); return }
                    lm.getCurrentLocation(saglayicilar[i], null, mainExecutor) { l -> if (l != null) konumBitti(l, null) else dene(i + 1) }
                }
                dene(0)
            } else {
                @Suppress("DEPRECATION")
                lm.requestSingleUpdate(saglayicilar[0], { l -> konumBitti(l, null) }, mainLooper)
            }
        } catch (e: Exception) {
            konumBitti(null, "hata")
        }
    }

    private fun konumBitti(l: Location?, hata: String?) {
        if (l != null) js("window.onNativeLocation && onNativeLocation(${l.latitude}, ${l.longitude}, null)")
        else js("window.onNativeLocation && onNativeLocation(null, null, '${hata ?: "bulunamadi"}')")
    }

    // ---------- sayfanın çağırdığı yerel işlevler ----------
    inner class Kopru {
        @JavascriptInterface fun setToken(t: String): Boolean = Vekil.tokenKaydet(applicationContext, t)

        @JavascriptInterface fun getAlerts(): String = Alarmlar.oku(applicationContext)

        @JavascriptInterface fun saveAlerts(json: String) {
            try { Alarmlar.yaz(applicationContext, json); Alarmlar.planla(applicationContext) } catch (e: Exception) { }
        }

        @JavascriptInterface fun checkAlerts() {
            Thread {
                val n = try { Alarmlar.kontrolEt(applicationContext) } catch (e: Exception) { -1 }
                js("window.onAlertsChecked && onAlertsChecked($n)")
            }.start()
        }

        @JavascriptInterface fun getCheckHours(): Int = Alarmlar.saat(applicationContext)

        @JavascriptInterface fun setCheckHours(h: Int) {
            Vekil.ayar(applicationContext).edit().putInt("kontrolSaat", h.coerceIn(1, 24)).apply()
            Alarmlar.planla(applicationContext, true)
        }

        @JavascriptInterface fun share(metin: String) {
            val i = Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_TEXT, metin)
            runOnUiThread { startActivity(Intent.createChooser(i, "Paylaş")) }
        }

        @JavascriptInterface fun locate() = runOnUiThread { konumIste() }

        @JavascriptInterface fun notifAllowed(): Boolean =
            Build.VERSION.SDK_INT < 33 || checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED

        @JavascriptInterface fun askNotif() = runOnUiThread {
            if (Build.VERSION.SDK_INT >= 33 && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED)
                requestPermissions(arrayOf(Manifest.permission.POST_NOTIFICATIONS), 2)
        }

        @JavascriptInterface fun setBars(koyu: Boolean) = runOnUiThread { cubuklar(koyu) }

        @JavascriptInterface fun isSystemDark(): Boolean =
            (resources.configuration.uiMode and Configuration.UI_MODE_NIGHT_MASK) == Configuration.UI_MODE_NIGHT_YES

        @JavascriptInterface fun version(): String = BuildConfig.VERSION_NAME
    }
}
