# 0.25 · Ortak kamera ve yapısal nesne haritası deneyi

Bu rapor **yalnızca deterministik sentetik ölçümdür**. Gerçek telefon, derinlik kamerası, tanıma modeli, IMU, GPS ya da sahada hareket ölçümü yapılmamıştır. Sonuçlar güvenli yürüyüş, engel algılama veya kullanıcı yönlendirme başarısı değildir.

## Tekrar çalıştırma

```sh
base=$(mktemp -d)
git archive 0de7756ab8197ad305bde5f1b52aa30f9ff1e189 demo | tar -x -C "$base"
node tests/xr_joint25.mjs "$base/demo" > tests/xr-joint25.json
```

- [Deney betiği](xr_joint25.mjs) · [Sayısal sonuç](xr-joint25.json)
- 15 senaryo, iki ayrı hareket yönü/gürültü fazıyla 30 rota. Her rota beş yapılandırmada oynatılır: v0.25 ortak mod, v0.25 eski poz grafiği modu, v0.25 tamamen kapalı, dondurulmuş v0.24 poz grafiği ve v0.24 tamamen kapalı.
- Girdi (bilinen pozlar, bozuk XR pozları, kutular, görünüm, 48×48 analitik derinlik) ilk sonuçtan önce SHA-256 ile sabitlendi: `73c110a79f1dc19ae1ff6dd2b75a32aa929179efdb5b4332727ba5cb7aa35365`. `--fixture` yalnız hash hesaplar. `--explore --only=dualDrift,noisyDrift --modes=joint,graph` seçilmiş senaryoları beklenti denetimleri olmadan oynatır; tam rapor için bu seçenekler kullanılmamalıdır.
- A ve B bölgelerinde ikişer farklı giriş ve mağaza bulunur; aralarında 5,6 m var. İlk ziyaretlerin ardından sapma eklenir, geri dönüşlerde aynı sapma vardır. `noisyDrift` ilk arşivleme görüntülerinde yapısal referansın analitik derinliğine 1,8 ± 0,4 cm hata ekler; dönüşte 0,1 ± 0,4 cm. `dynamicObjects` kontrollü hareket eden kişi, koni ve çöp kutusu içerir. Noktalar gerçek `SemanticMap.ingest` ve derinlik anlık görüntülemesi yolundan geçirilir.
- Kamera hatası son altı karedeki bilinen poz RMSE'siyle, geçmiş rota hatası ilk ortak kapanışa kadar **aynı saklanan kamera pozlarının** ham ve optimize XYZ RMSE'siyle ölçülür. Sabit referans hatası başlangıç arşiv koordinatının aynı etiketli bilinen A/B nesnesine en yakın eşleştirmesinden hesaplanır. Bu eşleşme optimize koordinata göre yeniden seçilmez. 50 cm içindeki farklı gerçek referans sayısı ayrıca verilir.
- Çözümün iç faktör artık hatası ile mutlak nesne koordinat hatası aynı şey değildir. Doğru referans eşleşmesi ve bağımsız mutlak konum kanıtı bulunmadan maliyetin çok azalması, gerçek dünya konumunun doğru olduğu anlamına gelmez.

## Sonuçlar

Ortak çözüm, yalnız daha önce öğrenilmiş giriş/mağaza referanslarını kabul eder. Hareketli ve değişebilir nesneler geçmiş yolun poz faktörleri olmaz. İki bölge kanıtını beklemek, doğru tek bölgeli dönüşün de bekletilmesine neden olur.


Toplam **6.306 sabit sentetik kare**, beş yapılandırmada **31.530 map ingest** çağrısı; ortak moddaki sekiz gerçek çift dönüşün tamamı kabul edildi, yirmi tek/eksik/çelişkili dönüş senaryosu bekletildi, iki çift taklit dönüş yanlış kabul edildi. Her iki eski modun işlem izleri dondurulmuş v0.24 ile birebir aynı kaldı. Aşağıdaki değerler iki rotanın aritmetik ortalamasıdır; birim cm, RMSE.

| Senaryo | v0.24 grafiği geçmiş kamera | v0.25 ham → ortak geçmiş kamera | v0.25 ham → ortak sabit referans | v0.24 → v0.25 son kamera |
|---|---:|---:|---:|---:|
| Sapmalı gerçek dönüş | 19,372 | 57,222 → 16,911 | 0,360 → 0,490 | 0,720 → 0,734 |
| Sapmasız gerçek dönüş | 0,311 | 0,313 → 0,648 | 0,360 → 0,396 | 0,310 → 0,310 |
| Gürültülü gerçek dönüş | 19,600 | 57,222 → 16,900 | 1,901 → 1,894 | 1,915 → 1,926 |
| Hareketli nesneli gerçek dönüş | 19,372 | 57,222 → 16,911 | 0,360 → 0,490 | 0,720 → 0,734 |
| Çift taklit (yanlış kabul) | 72,917 | 0,308 → 64,682 | 0,360 → 1,632 | 104,528 → 104,368 |

Geçmiş kamera örnekleme sayısı ortak mod ve v0.24'te farklıdır; modlar arası değerler aynı örnek kümesindeki doğrudan kıyas değildir. Ortak modun kendi saklanan rota örneklerinde sapmalı gerçek dönüşte ham hataya göre ortalama yaklaşık **%70,4** düşüş ölçüldü. Son canlı kamera hatası v0.24'e karşı anlamlı bir kazanım göstermedi; sabit referans mutlak hatası temiz referanslarda hafif arttı. Gürültülü senaryoda iki rotanın ortalama sabit referans hatası küçük ölçüde azaldı.

Kabul edilen gerçek dönüşlerde 8/8 bilinen referans 50 cm içinde kaldı. Dinamik nesneli iki rota boyunca kişi, çöp kutusu ve trafik konisi ayrı katmanlarda gözlendi; yalnız giriş ve mağaza konumları ortak çözümün yapısal faktörlerinde kullanıldı. Gerçek dönüşlerin her birinde 20 veya 24 yapısal ölçüm faktörü kullanıldı; kabul edilen iki çift taklit dönüşte de aynı sayıda faktör kullanılması, faktör sayısının tek başına referans doğrulaması olmadığını gösterir.

| Senaryo | İki rotada ortak kapanış sayısı |
|---|---:|
| Sapmalı, sapmasız, gürültülü, dinamik nesneli gerçek çift dönüş | 2/2 (her biri) |
| Gerçek tek dönüş | 0/2 |
| Tek referans grubu taklidi | 0/2 |
| Çelişkili referans dönüşleri | 0/2 |
| Çift referans grubu taklidi | 2/2 (yanlış kabul) |
| Eksik / değişmiş ikinci referans grubu | 0/2 (her biri) |
| Kesintili / gecikmiş / sıfırlanmış / zaman aşımına uğramış dönüş | 0/2 (her biri) |
| Görünüm tanımlayıcıları bulunmayan dönüş | 0/2 |

## Bilinen sınırlamalar

- İki bölge tam taklit edildiğinde yanlış kapanış devam ediyor; kamera hatası yaklaşık **1,04 m** oldu. İç yapısal faktör hatası buna rağmen yaklaşık 66,5 cm'den 0,3 cm'ye düştü (bir rota). İç tutarlılık gerçek dünya doğruluğunun kanıtı değildir.
- Bu deneyde sabit referansların arşiv koordinatları zaten santimetre düzeyinde doğrudur; çözümün bunları serbest bırakması her senaryoda iyileşme garantisi vermez.
- Rota örnekleme farkı, değişken derinlik/görünüm koşulları, uzun sokaklar ve fiziksel cihaz verisinin bulunmaması nedeniyle saha performansı çıkarımı yapılamaz. Ortak mod güvenli yönlendirme ya da engel algılama katmanı olarak kullanılmamalıdır.
