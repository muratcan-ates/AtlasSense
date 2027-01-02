# 0.26 · Konum belirsizliği ve ölçüm kalitesi deneyi

Bu rapor **deterministik sentetik ölçümlere** dayanır. Gerçek telefon, kamera, derinlik cihazı, IMU, GPS, nesne algılayıcı modeli veya saha deneyi kullanılmadı. Belirsizlik değerleri cihazla kalibre edilmiş olasılık, güven aralığı veya mutlak konum hatası değildir. Güvenli yürüme ve engel algılama başarısı çıkarılamaz.

## Tekrar çalıştırma

```sh
base=$(mktemp -d)
git archive 94f19394eebb612733ed9d3c663a97dd02d9581f demo | tar -x -C "$base"
node tests/xr_uncertainty26.mjs "$base/demo" > tests/xr-uncertainty26.json
```

- [Deney betiği](xr_uncertainty26.mjs) · [Sayısal sonuç](xr-uncertainty26.json)
- 18 senaryo, iki ayrı hareket yönü/gürültü fazıyla **36 rota**. Her rota beş yapılandırmada oynatılır: v0.26 belirsizlik modu, v0.26 eski ortak mod, v0.26 tamamen kapalı, dondurulmuş v0.25 ortak mod ve v0.25 tamamen kapalı. İlk iki opt-out karşılaştırmasında işlenen durumlar, pozlar, yapısal referanslar ve rota olayları eşit olmalıdır.
- 7.476 sentetik kare × beş mod = 37.380 yeniden oynatılan kare, kesinti işlemleri hariç **37.370 `SemanticMap.ingest` çağrısı** (geçersiz eski callback denemeleri dahil; hepsi başarılı ölçüm değildir).
- Girdi (bilinen pozlar, bozuk XR pozları, kutular, görünüm ve 48×48 analitik derinlik) yeni modun ölçüm sonuçları görülmeden SHA-256 ile sabitlendi: `8bf4bb4e7cdd5f5007588fd30ef23f4fd7b50353fdea12b2d798009a889658eb`. `--fixture` yalnızca hash hesaplar. `--explore --only=dualDrift,mixedDepth --modes=uncertainty,joint` beklenti denetimlerini atlayarak alt küme çalıştırır. Tam rapor için bu seçenek kullanılmamalıdır.
- v0.25 ile ortak 15 senaryoda iki bölgede ikişer farklı giriş ve vitrin, kontrollü kamera sapması, tek/çift taklit, eksik, değişmiş ve çelişkili referanslar, gecikme, kesinti, sıfırlama ve dinamik nesneler var. Ek üç senaryo aşağıdaki tabloda; bütün ölçümler gerçek `snapshotDepth` / `SemanticMap.ingest` yolundan geçirilir.

| Ek senaryo | Kontrollü ölçüm koşulu |
|---|---|
| `mixedDepth` | Her iki bölgedeki vitrinin analitik derinlik düzlemi ilk ziyarette 3,7 cm, dönüşte 0,4 cm yanlı; ek olarak ±3,3 cm aksiyel uzamsal sinüzoidal gürültü, 0,77 algılayıcı skoru. Girişlerin skoru 0,94 ve ek gürültüsü yok. |
| `scoreMismatch` | Aynı geometrik ölçüm hatası; gürültülü vitrinlerin skoru 0,98, daha hassas girişlerin skoru 0,77. Sınıf güveni geometrik doğruluğun garantisi değildir. |
| `coherentBias` | Dört yapısal referansın analitik derinlik düzlemi hem öğrenme hem dönüşte 4,2 cm ortak yanlılığa sahip; özel uzamsal gürültü yok. İç tutarlılık bunu mutlaka ortaya çıkarmaz. |

## Ölçümler

Kamera hatası son altı karede bilinen XYZ pozunun RMSE'sidir. Geçmiş kamera karşılaştırması, ilk kabul edilen kapanışa kadar **iki modun ortak zaman damgalı/segmentli graf düğümleri** üzerinden yapılır (`commonHistory`). Yapısal referans hatası başlangıç arşiv koordinatı ile aynı etiketli gerçek noktalar eşleştirilerek ölçülür (optimizasyondan sonra eşleştirme değiştirilmez). Satırlar iki rotanın ayrı RMSE'lerinin aritmetik ortalamasıdır, birim cm. Ağırlıklı iç maliyet, ağırlıksız maliyet, tahmini sigma, kanıt endeksi ve gerçek konum hatası farklı kavramlardır.

| Senaryo | v0.25 → v0.26 son kamera | v0.25 → v0.26 ortak geçmiş kamera | v0.25 → v0.26 yapısal referans |
|---|---:|---:|---:|
| Sapmalı doğru dönüş | 0,734 → 0,696 | 16,910 → 16,743 | 0,489 → 0,325 |
| Sapmasız doğru dönüş | 0,310 → 0,310 | 0,648 → 0,606 | 0,396 → 0,370 |
| Gürültülü doğru dönüş | 1,926 → 1,901 | 16,899 → 16,704 | 1,894 → 1,883 |
| Hareketli nesneli doğru dönüş | 0,734 → 0,696 | 16,910 → 16,743 | 0,489 → 0,325 |
| Farklı derinlik kalitesi | 2,329 → 2,296 | 16,981 → 16,505 | 2,667 → 2,923 |
| Yanıltıcı skor | 2,329 → 2,316 | 16,981 → 16,551 | 2,667 → 2,737 |
| Ortak ölçüm yanlılığı | 0,720 → 0,685 | 16,867 → 16,706 | 4,492 → 4,490 |
| Çift taklit (yanlış kabul) | 104,368 → 104,562 | 64,682 → 64,873 | 1,631 → 0,382 |

| Ölçüm koşulu | Vitrin sigma (cm) | Giriş sigma (cm) | Vitrin kanıt endeksi | Giriş kanıt endeksi |
|---|---:|---:|---:|---:|
| Sapmalı doğru dönüş | 6,280 | 5,294 | 0,342 | 0,369 |
| Farklı derinlik kalitesi | 8,527 | 5,437 | 0,291 | 0,359 |
| Yanıltıcı skor | 7,376 | 6,813 | 0,313 | 0,327 |
| Ortak ölçüm yanlılığı | 6,235 | 5,252 | 0,343 | 0,370 |
| Çift taklit (yanlış kabul) | 6,280 | 5,294 | 0,342 | 0,368 |


## Kabul, ret ve kısıtlar

- **14/14** gerçek çift dönüş kabul edildi; **20/20** tek/eksik/değişmiş/çelişkili veya zaman/segment kanıtı bozuk durumda ortak kapanış yapılmadı. İki tam çift taklit, hem v0.25 hem v0.26 tarafından yanlış kabul edildi: canlı kamera hatası **yaklaşık 1,05 m**. Önceki gerçek tek dönüş de kasıtlı olarak bekletildi. Yeni mod yanlış kapanışı çözmüş değildir.
- Belirsizlik modu kapalı olduğunda ortak mod ve tamamen kapalı mod, dondurulmuş v0.25 ile birebir aynı izleri üretti. Dinamik testte kişi, koni ve çöp kutusu ayrı katmanlarda kaldı; yapısal graf faktörü olmadı.
- Temiz sapmalı rotada kamera ve yapısal referans hatası biraz azalırken, farklı kalitedeki derinlikle yapısal referans hatası **arttı**. Yüksek skorlu gürültülü vitrinler yine daha yüksek sigma aldı, fakat ağırlıklandırılmış çözüm yine de v0.25'ten biraz daha hatalı mutlak vitrin/nesne konumları üretebildi. Ortak yanlılık yaklaşık 4,5 cm kaldı. Hatası sistematik olan öğrenme/arşiv ölçümlerini düzeltmek için bağımsız ölçümler şarttır.
- `sigma`, `evidenceIndexMean`, ağırlıklı artık RMSE ve `confidence` sensör kalibrasyonuna dayanmayan sezgisel yerel ölçülerdir; doğruluk yüzdesi değildir. Bu rotalarda Huber eşiğini aşan nihai yapısal faktör olmadı (önceden var olan sert kapılar nedeniyle büyük uyumsuzluklar zaten dışlanır); sigma ağırlıkları etkin olsa da deney Huber'in kaba aykırı değer başarısını kanıtlamaz. Bir nesnenin sigma değerinin düşük olması veya artık hatanın küçülmesi, özellikle çift taklit durumunda telefonun doğru konumda olduğu anlamına gelmez.
- JSON'daki `runtimeHostMs`, yalnız bu geliştirme ortamındaki ardışık tekrar oynatma sürelerini içerir. Derinlik nesneleri ve algılayıcı çıktıları üretilmiştir; süreler telefon FPS'i, güç tüketimi veya mobil gecikme ölçümü değildir. Çalıştırmalar arasında zaman değerleri değişebilir; veri ve doğruluk ölçümleri değişmez.
- Optimizasyon yalnızca 4 serbestlik dereceli kamera pozları ve yapısal nesneleri işler. Eğim/yalpalama, sensör kalibrasyonu, ortak dünya çerçevesi hatası, uzun sokak ve gerçek cihaz verisi ayrı doğrulama gerektirir. Varsayılan kapalı deneysel araştırma özelliğine güvenerek yürünmemelidir.
