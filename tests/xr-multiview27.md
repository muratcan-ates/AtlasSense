# 0.27 · Bağımsız görüş yönleri ve derinlik yanlılığı deneyi

Bu rapor **deterministik sentetik ölçümlere** dayanır. Gerçek telefon, kamera, derinlik cihazı, IMU, GPS, nesne algılayıcı modeli veya saha deneyi kullanılmadı. Konum/kanıt göstergeleri kalibre edilmiş olasılık, güven aralığı veya mutlak konum hatası değildir. Güvenli yürüme ve engel algılama başarısı çıkarılamaz.

## Tekrar çalıştırma

```sh
base=$(mktemp -d)
git archive 7136041d3f63e6e5c427c860ac7f78d9fbe4c22c demo | tar -x -C "$base"
node tests/xr_multiview27.mjs "$base/demo" > tests/xr-multiview27.json
```

- [Deney betiği](xr_multiview27.mjs) · [Sayısal sonuç](xr-multiview27.json)
- 23 senaryo, iki ayrı hareket yönü/gürültü fazıyla **46 rota**. Her rota yedi yapılandırmada oynatılır: v0.27 çoklu görüş; v0.27'de eski v0.26 belirsizlik, v0.25 ortak, tamamen kapalı modlar; dondurulmuş v0.26'da karşılık gelen üç mod. Eski modların durumları, kamera pozları ve yapısal grafı birebir aynı olmalıdır.
- 9.426 sentetik kare × yedi mod = 65.982 yeniden oynatılan kare, kesinti işlemleri hariç **65.968 `SemanticMap.ingest` çağrısı** (geçersiz eski callback denemeleri dahil; hepsi başarılı ölçüm değildir).
- Girdi (bilinen pozlar, bozuk XR pozları, kutular, görünüm ve 48×48 analitik derinlik) yeni modun ölçüm sonuçları görülmeden SHA-256 ile sabitlendi: `519d078c800e4b62fadc893c545f37e40bae49745a539f9ffd70ae83c6170d35`. `--fixture` yalnızca hash hesaplar; `--explore --only=multiViewBias,multiViewClean --modes=multiview,previousUncertainty` beklenti denetimlerini atlayarak alt küme çalıştırır. Tam rapor için bu seçenek kullanılmamalıdır. Varsayılan makine raporu yeni ve önceki belirsizlik modunun rota ayrıntılarını içerir; `--full-path` tam graf yolu ve ara durum izlerini ekler.
- v0.26 ile ortak 18 senaryoya ek olarak, aşağıdaki beş yeni senaryoda normal öğrenme sırasında farklı kamera merkezleri/ışın yönleri oluşturulur. Ötelenmeli öğrenme geçişlerinde yerel X doğrultusunda −0,9 m ile +0,9 m arası hareket, 750 ms başına yaklaşık 45 cm yer değişimi, önce sabit öğrenme, sonra dört normal ölçüm örneği için görünürlük; karşıt yöndeki rotada işaretler değişir. Dönüş adayları üçgenleme için kullanılmaz. Bütün ölçümler gerçek `snapshotDepth` / `SemanticMap.ingest` yolundan geçirilir.

| Ek senaryo | Kontrollü ölçüm koşulu |
|---|---|
| `multiViewBias` | Ötelenmeli kamera öğrenme geçişi; dört yapısal referansın analitik dünya-Z derinlik düzlemi hem ilk ziyaret hem dönüşte 6,4 cm yakın yanlı (aksiyel derinliğe izdüşürülür). |
| `multiViewClean` | Aynı ötelenmeli öğrenme geçişi; ek sistematik derinlik yanlılığı yok. |
| `rotationBias` | Sabit öğrenme kamera merkezinde yaklaşık ±8° yatay dönme, aynı 6,4 cm düzlem yanlılığı. İki bölge arasındaki normal rota hareketi ayrı tutulur. |
| `multiViewWrongCenters` | Ötelenmeli öğrenme ve 6,4 cm düzlem yanlılığı; iki mağaza vitrininin tespit kutusu merkezleri arşivleme sonrası öğrenme ölçümlerinde zıt yönde ±4,5 cm X kaydırılır. Fiziksel vitrinin konumu değişmez. |
| `multiViewAlias` | Ötelenmeli ve temiz öğrenme; iki ayırt edilemeyen başka bölgede dönüş, fiziksel referans ve kamera yaklaşık 1,05 m kaydırılır. |

## Ölçümler

Kamera hatası son altı karede bilinen XYZ pozunun RMSE'sidir. Geçmiş kamera karşılaştırması ilk kapanışa kadar iki modun ortak zaman damgalı/segmentli graf düğümleri üzerinden yapılır. Yapısal referans hatası başlangıç arşiv koordinatı ile aynı etiketli gerçek noktalar eşleştirilerek ölçülür (optimizasyondan sonra eşleştirme değiştirilmez). Tablo satırları iki rotanın ayrı RMSE'lerinin aritmetik ortalamasıdır, birim cm. Derinlik-uyum maliyeti ve gerçek konum hatası aynı kavram değildir.

En az 750 ms aralıklı normal ölçümler işlenir; en fazla 8 s uzunluğundaki kısa öğrenme geçişinin ham XR göreli pozları ilk optimize kamera düğümüne tek katı dönüşümle hizalanır. Yeni görüş noktaları ile derinlik grafından tahmin edilen görüş noktaları 6 cm/1° sınırı içinde uyuşmalıdır. Ham ve hizalanmış görüş merkezlerinde en az üç merkez, 20 cm çiftli ayrım, toplam en az 35 cm taban çizgisi, en az 5° ışın paralaksı, bir görüş grubu çıkarıldığında da kabul edilebilir ışın kesişimi ve işaret tutarlılığı aranır. Eski 10 cm **her faktör** derinlik artığı sınırı ve 35 cm arşiv sınırı korunur; koşullu düzeltme en fazla 6 cm. Göstergeler gerçek dünya konumunun bağımsız ölçümü değildir.

| Senaryo | v0.26 → v0.27 son kamera | Ortak geçmiş kamera (iki mod) | v0.26 → v0.27 yapısal referans | Düzeltilen referans |
|---|---:|---:|---:|---:|
| Sapmalı doğru dönüş | 0,697 → 0,697 | 16,743 | 0,325 → 0,325 | 0/16 |
| Farklı derinlik kalitesi | 2,297 → 2,297 | 16,505 | 2,923 → 2,923 | 0/16 |
| Düşük görüş çeşitliliği, ortak yanlılık | 0,686 → 0,686 | 16,707 | 4,490 → 4,490 | 0/16 |
| **Ötelenmeli görüş, 6,4 cm düzlem yanlılığı** | 3,734 → 3,734 | 16,270 | **8,030 → 3,834** | **16/16** |
| Ötelenmeli temiz görüş | 0,675 → 0,675 | 16,807 | 0,310 → 0,310 | 0/16 |
| Yalın dönüş, yanlı derinlik | 1,593 → 1,593 | 16,997 | 6,963 → 6,963 | 0/16 |
| Tutarsız vitrin merkezi, yanlı derinlik | 3,579 → 3,579 | 18,341 | 6,790 → 6,431 | 4/16 |
| Önceki çift taklit (yanlış kabul) | 104,563 → 104,563 | 64,873 | 0,382 → 0,382 | 0/16 |
| Ötelenmeli çift taklit (yanlış kabul) | 105,117 → 105,117 | 68,066 | 0,375 → 0,375 | 0/16 |

- Ötelenmeli yanlılık senaryosunda iki rota ayrı ayrı **7,979 → 3,731 cm** ve **8,081 → 3,936 cm** iyileşti; ortalama düşüş **%52,3**. Girişlerde 8,077 → 3,978 cm, vitrinlerde 7,959 → 3,676 cm. Bunlar yalnız üretilen görüşler/fiziksel merkezler ve ham XR göreli poz varsayımları için geçerlidir.
- Tutarsız vitrin merkezi senaryosunda iki vitrinin hiçbir ölçümü çoklu görüşle taşınmadı. Yeterli normal ölçümleri bulunan **yalnız dört giriş** iyileştirildi. Giriş ortalama hatası 6,796 → 6,082 cm; vitrin ortalama hatası 6,753 cm olarak kaldı.
- Derinlik ölçümleri bilerek yanlı olduğundan, ötelenmeli yanlılık senaryosundaki doğru konuma yaklaşma **iç derinlik RMSE'yi** 0,253 → 4,581 cm ve 0,299 → 4,386 cm yükseltti. Bu yüzden maliyetler ayrı raporlanır. Son derinlik artığının küçülmesi tek başına gerçek dünya konum doğruluğunun kanıtı değildir. Her faktörün 10 cm sınırı yine sağlandı.

## Kabul, ret ve kısıtlar

- **22/22** gerçek çift dönüş kabul edildi; **20/20** tek/eksik/değişmiş/çelişkili veya zaman/segment kanıtı bozuk durumda ortak kapanış yapılmadı. Dört çift taklit (önceki iki ve ötelenmeli iki taklit) yanlış kabul edildi: canlı kamera hatası yaklaşık **1,05 m**. Bu sürüm yer kimliği veya kamera sapmasını bağımsız doğrulamayı çözmüş değildir.
- Bütün 46 rotada v0.26 belirsizlik, v0.25 ortak ve tamamen kapalı modlar, dondurulmuş v0.26 ile **birebir aynı** çıktı ve durum izlerini üretti. Yeni modda v0.26 ile her karedeki kamera matrisi, saklanan tüm geçmiş kamera pozları, derinlik-tabanlı referans koordinatları ve ölçüm faktörleri SHA-256 üzerinden eşit doğrulandı. Koşullu üçgenleme kamera çözümüne, arşive veya sonraki dönüş kanıtlarına geri beslenmedi.
- Normal görüş desteği yetersiz olduğunda eski çözüm korunur; dönme tek başına yeni görüş merkezi değildir. Tutarsız kutu merkezi, ölçüm kırpılması/örtüşme, yanlış eşleme, ortak ham XR hata, konum kayması/ölçek yanlılığı veya nesne üzerinde tutarlı fiziksel noktanın seçilememesi üçgenlemeyi yanıltabilir. Gerçek vitrinler 2B kutu merkezleri sabit fiziksel noktayı temsil etmeyebilir. Bu test düzlemsel ideal nesne bölgeleri kullanır.
- Sonuçların tümü sentetiktir. Gerçek cihaz ve farklı optik/geometrik koşullarla doğrulama yapılmadan saha doğruluğu ya da engele takılmama olasılığı çıkarılamaz. JSON'daki `runtimeHostMs` yalnız geliştirme ortamındaki ardışık yeniden oynatma süreleridir; gerçek telefon FPS'i, pil maliyeti veya mobil gecikme ölçümü değildir. Çalıştırmalar arasında zaman ölçümü değişebilir.
