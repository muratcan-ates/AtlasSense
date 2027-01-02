# 0.24 · İki bölge doğrulaması ve poz grafiği deneyi

Bu çalışma **deneysel, oturum içi, yerçekimine hizalı dört serbestlik dereceli** (XYZ konum + yatay yön) bir poz grafiğinin ve iki ayrı eski bölgeyi gerektiren rota kanıtı kapısının değerlendirmesidir. Yapay kutular, görünüm tanımlayıcıları, bilinen kamera pozu, analitik derinlik ve küçük deterministik gürültü gerçek `SemanticMap.ingest` yoluna girer. Gerçek telefon, kamera, nesne tanıma modeli, IMU ya da sokak ölçümü yoktur.

## Tekrar çalıştırma

```sh
base=$(mktemp -d)
git archive 1457b87f131baba3f44226fa8bca6ed24feefa74 demo | tar -x -C "$base"
node tests/xr_graph24.mjs "$base/demo" > tests/xr-graph24.json
```

- [Deney betiği](xr_graph24.mjs) · [Sayısal sonuç](xr-graph24.json)
- 13 senaryo × iki ayrı hareket yönü/gürültü fazı = **26 rota, 5.526 sentetik giriş karesi**. Her rota beş yapılandırmada oynatılır: v0.24 sıkı mod, v0.24 v0.23 uyumluluk modu, v0.24 tamamen kapalı, dondurulmuş v0.23 döngü açık ve kapalı. Toplam **27.630 kare işleme**.
- Girdiler (gerçek/bozuk poz, kutular, görünüm, 48×48 analitik derinlik) sonuçlar ölçülmeden önce SHA-256 ile sabitlenmiştir: `967e4c501a6b424797c6ce84b30297efe28edcd49e9a446509f0403c150084ca`. `--fixture` sadece özeti hesaplar; `--explore` sonuç beklentilerini kontrol etmeden oynatır. `--full-path` isteğe bağlı olarak tüm anahtar kare hata izini çıktı dosyasına ekler.
- Kamera önce A, ardından 5,6 m uzaklıktaki B bölgesini görür. Her bölgede ayırt edilebilir, ayrı iki giriş ve iki mağaza vardır. İlk iki bölge öğrenilirken kasıtlı sapma yoktur. Aradaki boş kutu karelerinde kamera hareketine dünyaya göre kademeli bir öteleme/yatay açı sapması eklenir. Kamera 35. saniyede A ve normal deneylerde 44,25. saniyede B'ye tekrar bakar; iki dönüşte aynı sapma uygulanır.
- İki ayrı konumdan doğrulama yapılamadığında düzeltmenin bekletilmesi bilinçli bir karardır. Bekletilen ölçüm bir engelin olmadığı veya güvenli bir yol bulunduğu anlamına gelmez.
- Kamera konum/yatay açı hatası, son altı karede bilinen gerçek poz ile düzeltilmiş poz arasındaki RMSE'dir. Geçmiş grafiğin RMSE'si, kabul anına kadar tutulmuş *aynı anahtar karelerin* raw XR konumu ve optimizasyon sonrası konumuna karşı hesaplanır. v0.23'te geçmiş poz grafiği bulunmadığından bu, v0.23 geçmişiyle kıyaslama değildir.

## Ana sonuç

| Kasıtlı sapma ile iki doğru dönüş | v0.23 son kamera hatası | v0.24 son kamera hatası | Ham geçmiş grafik RMSE | Optimize geçmiş grafik RMSE |
|---|---:|---:|---:|---:|
| Geliştirme dizisi | 0,877 cm | 0,715 cm | 54,994 cm | 19,438 cm |
| Alternatif dizi | 0,724 cm | 0,724 cm | 59,821 cm | 19,306 cm |

İki gerçek sapmalı dönüşte v0.24, B bölgesinin üçüncü yeni ölçümünde (500 ms sonra; A'daki ilk dönüşten 9,75 saniye sonra) iki ayrı bölgeden gelen tutarlı dönüşüm için bir grafik optimizasyonu kabul eder. Önceki A dönüşünde 66,646 ve 80,144 cm hatayı düzeltmeden tutar. v0.23 A'da hemen düzeltme yapabildiğinden tek bölgeli gerçek dönüşte daha hızlı olabilir. İki gerçek sapmasız dönüşte gereksiz canlı düzeltme yapılmadı (grafik faktörleri kaydedildi); kamera hatası v0.23 ile aynı kaldı.

Grafik anahtar karelerinin geçmiş **yatay açı** hatası belirgin bir doğrusal kazanım göstermez (3,314° → 3,197° ve 3,799° → 3,619°). Bu örnekte konum iyileşmesi açı iyileşmesinden daha büyüktür; grafik geçmiş rotanın tam doğru olduğunu kanıtlamaz. Son altı karede bağımsız çöp kutusu ölçüm hatası iki gerçek sapmalı dönüşte 0,253 ve 0,313 cm'dir. Bu küçük değerler idealize edilmiş yapay girdi geometrisine aittir; gerçek nesne tespiti, mobil cihaz doğruluğu veya GPS hassasiyeti değildir.

| Senaryo (her biri iki rota) | v0.24 kabul | Yorum |
|---|---:|---|
| İki gerçek dönüş, sapma var | 2/2 | İkinci bölgeden sonra optimizasyon. |
| İki gerçek dönüş, sapma yok | 2/2 | Gereksiz canlı dönüşüm uygulanmaz. |
| Yalnız A yakınında gerçek dönüş | 0/2 | İkinci eski bölge yok; yararlı düzeltme de bekletilir. |
| Tek benzer başka bölge (A taklidi) | 0/2 | v0.23 yanlış kabul ederken iki bölge gereksinimi bunu durdurur. |
| A taklidi, B gerçek ve çelişkili | 0/2 | Çelişkili dönüşüm reddedilir. |
| İki uyumlu, ayırt edilemeyen başka bölge | **2/2 yanlış** | Aşağıdaki kritik sınır. |
| B'de eksik referans | 0/2 | Tek bölge desteği yeterli değil. |
| B'de değişmiş geometri | 0/2 | Referanslar uyuşmuyor. |
| A ile B arasında kesinti | 0/2 | Grafik iki ayrı parçaya ayrılır. |
| A ile B arasında eski kare yeniden çağrılır | 0/2 | Grafik iki ayrı parçaya ayrılır. |
| A ile B arasında sıfırlama | 0/2 | Eski oturum arşivi ve grafik silinir. |
| İkinci dönüş gecikmesi (>60 saniye) | 0/2 | Bekleme süresi ve grafik kapasitesi koruması. |
| Görünüm tanımlayıcıları yok | 0/2 | Arşiv oluşturulamaz. |

Dört doğrulanabilir çift bölge dönüşü kabul edildi; 20 eksik/çelişkili/kesilmiş/gecikmiş senaryoda hiçbir grafik kapanışı uygulanmadı. Bu 20 senaryonun bir bölümü *doğru* A dönüşünü içerir: daha sıkı kapı tek bölgedeki doğru dönüşleri de bekleterek duyarlılıktan ödün verir; bunlar yanlış eşleşme reddi olarak topluca sayılmaz. Her iki kapalı seçeneğin tüm 26 rotadaki ölçüm ve durum izleri, dondurulan v0.23 karşılığıyla birebir aynıdır. Grafik düğüm sayısı 120'yi aşmamış ve 20°/2 m toplam canlı dönüşüm sınırları korunmuştur. Güncel çöp kutusu için aynı anda iki otomatik işaret üretilmemiştir.

## Kritik sınır: iki tutarlı yanlış bölge

Tek ayırt edilemeyen yakın bölgeye dönüşte v0.23, yaklaşık 105 cm yanlış konum düzeltmesi uygulamış; sıkı v0.24 bunu ikinci ayrı bölgeyle doğrulanmadığı için engellemiştir (son kamera hatası 104,582 → 0,313 cm ve 104,316 → 0,307 cm). Ancak **iki ayrı ayırt edilemeyen yakın bölge** aynı fiziksel öteleme ile eski bölgeleri taklit ediyorsa, ikisi de aynı geometrik dönüşümü destekler. Bu senaryo kasten oluşturulmuştur; iki rota da yanlış kabul edilmiştir. Sıkı modda son kamera hatası 104,552 ve 104,504 cm'ye yükselmiş, önceki poz grafiğinin konum RMSE'si 0,313 → 72,981 cm ve 0,308 → 72,852 cm olmuştur.

Bu nedenle rota sürekliliği ve iki ayrı görünüm/geometri kanıtı, yanlış birleştirme riskini azaltabilen **deneysel ek kanıt**tır, konumun veya yürünebilirliğin ispatı değildir. Aynı koordinat dönüşümüne uyan iki yakın sahne matematiksel olarak ayırt edilemeyebilir. Bağımsız konum kanıtı, gerçek sokaklarda yanlış pozitif ölçümü ve kullanıcı doğrulaması gereklidir. Grafik eski otomatik veya kullanıcı işaretlerini geçmişe dönük güvenli navigasyon haritasına dönüştürmez. Canlı özellik varsayılan kapalıdır.
