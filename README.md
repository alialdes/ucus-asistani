# Uçuş Asistanı

Uçak bileti fiyatlarını karşılaştıran, fiyat düşünce haber veren ve canlı uçuş radarı sunan Android uygulaması.

Geliştiren: **Ali ÇOLAKEL**

## Özellikler

- **Bilet arama:** esnek tarih, aktarma ve saat süzgeçleri, fiyat takvimi, akıllı tavsiyeler
- **Fiyat alarmı:** hedef fiyat belirlenir; uygulama kapalıyken de düzenli kontrol edilir, fiyat düşünce bildirim gelir
- **Canlı uçuş radarı:** çevredeki uçaklar, rota ve uçak bilgisi, haritada takip
- **Fırsatlar:** bütçeye göre en ucuz rotalar, havayolu özel teklifleri, yoğun dönem uyarıları
- **Yolculuklarım:** geri sayım ve hazırlık listesi
- Varış şehri hava durumu, favori rotalar, paylaşma, koyu tema

## Kurulum

`yayin/UcusAsistani.apk` dosyasını telefona indirip açın (Android 8.0 ve üzeri).

Canlı fiyatlar için ücretsiz bir [Travelpayouts](https://www.travelpayouts.com/) API anahtarı gerekir;
uygulamada **Ayarlar** sekmesinden girilir ve yalnızca cihazda saklanır. Radar, hava durumu ve
hazır arama bağlantıları anahtarsız da çalışır.

## Derleme

Android SDK ve JDK 17 gerekir.

```
gradlew assembleDebug -Pyayin
```

`-Pyayin` verilmezse `local.properties` içindeki `travelpayouts.token` değeri kişisel kullanım için
APK'ya gömülür; böyle derlenen APK paylaşılmamalıdır.

## Veri kaynakları

Fiyatlar: Travelpayouts (Aviasales) önbellek verisi · Radar: adsb.lol ve adsb.fi · Rota bilgisi: adsbdb.com ·
Hava durumu: Open-Meteo · Harita: Esri
