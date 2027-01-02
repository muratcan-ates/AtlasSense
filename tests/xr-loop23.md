# 0.23 · Oturum içi döngü kapatma deneyi

Bu deney, AtlasSense'in **isteğe bağlı ve deneysel** yeniden konumlandırma seçeneğini gerçek `SemanticMap` giriş yolunda değerlendirir. Yapay nesne kutuları, kaba görünüm tanımlayıcıları, optik eksen boyunca analitik derinlik, bilinen gerçek poz ve dünya çerçevesi sapması kullanılır. Gerçek telefon, WebXR donanımı, kamera görüntüsü, canlı IMU, gerçek sokak veya nesne tanıma modeli ölçümü **yoktur**.

## Tekrar çalıştırma

Depo kökünde:

```sh
base=$(mktemp -d)
git archive eb9a7005033f7d646febe51d68b68563b6ae659e demo | tar -x -C "$base"
node tests/xr_loop23.mjs "$base/demo" > tests/xr-loop23.json
```

- [Deney betiği](xr_loop23.mjs) · [Makine tarafından okunabilir sonuç](xr-loop23.json)
- 17 senaryo × iki farklı yön ve gürültü fazı × 130 kare = **34 rota, 4.420 giriş karesi**.
- Aynı 4.420 girdiyi gerçek v0.22, v0.23 seçenek kapalı ve v0.23 seçenek açık olarak üç kez oynatır (13.260 kare). İlk kare t=0; örnek aralığı 250 ms ve kabul edilen işleme gecikmesi 30 ms. İlk dönüş karesi t=27 s.
- Girdi, gerçek/bozuk poz, kutular, görünüm özellikleri ve 48×48 temel derinlik örneklerinin SHA-256 özeti algoritma sonuçları ilk kez ölçülmeden önce kilitlenmiştir: `ed37de04d6c2bf636d55105fb1ccb4af05df94f7434c2ee8245b2a8a00812ed0`.
- `--fixture` yalnız özet hesaplar. `--explore` sonuç eşiklerini denetlemeden aynı ölçümleri üretir; geçerlilik denetimleri yürütülür.
- Normal senaryoda 14 kareden sonra kamera başlangıç noktasından uzaklaşır, 4,7 m civarına gider ve geri döner. Arada derinlik vardır, ancak nesne algısı yoktur. Yerel referans bankasının 20 saniyelik ömrü dolduktan sonra döngü kapanır.
- Referanslar iki mağaza ve iki bina girişidir; görünüm özellikleri, geometri ve yükseklikleri ayrı tutulur. Referans olmayan çöp kutusu bağımsız harita konum hatası için kullanılır. Çekim kutuları ve derinlik değerleri idealize edilmiş düzlemlerden elde edilir; gerçek cephe görünümü, örtülme ve sınıflandırma hataları bütünüyle modellenmez.
- Son 6 karede kamera merkezi hatası (cm), yatay dönüş hatası (derece) ve güncel çöp kutusu işareti konum hatası RMSE ile ölçülür. Güncel işaret yoksa hata sıfır değil, `null`; ölçüm sayısı ayrıca verilir. Döngünün kabul zamanı ilk dönüş karesinden hesaplanır.

## Ana sonuçlar

| Sapmalı gerçek dönüş | v0.22 konum RMSE | v0.23 konum RMSE | v0.22 yatay açı RMSE | v0.23 yatay açı RMSE |
|---|---:|---:|---:|---:|
| Geliştirme dizisi | 93,933 cm | 0,793 cm | 9,398° | 0,051° |
| Alternatif dizi | 110,040 cm | 0,457 cm | 12,606° | 0,019° |

Her iki gerçek dönüşte üç yeni ölçüm ile **500 ms** içinde döngü kabul edilir. Dönüş sırasında kesinti veya eski kare tekrarından sonra 1.250 ms'de yeniden doğrulanır; önceki iki kare tek başına karar üretemez. Son altı karede referans olmayan çöp kutusu konum hatası iki gerçek dönüşte 0,436 cm ve 0,322 cm'dir. Bu milimetrelik değerler **yapay, idealize edilmiş girdi geometrisine** aittir; telefon doğruluğu veya GPS hatası olarak yorumlanamaz.

| Senaryo (her biri iki ayrı rota) | Kabul (/2) | Açıklama |
|---|---:|---|
| `returnDrift` | 2 | Kasıtlı dünya çerçevesi sapması giderilir. |
| `returnStable` | 2 | Gerçek dönüş; kasıtlı sapma yok. 2,5 cm/0,2° ölü bant ile konum/açı v0.22 seviyesinde kalır. |
| `interruptCandidate` | 2 | Üçüncü kare kesilir; sonraki üç yeni kareyle kabul. |
| `lateCallback` | 2 | Eski çekim geri çağrılır; sonraki üç yeni kareyle kabul. |
| `wrongAppearance` | 0 | 1,05 m ötede aynı geometri ancak farklı görünüm. |
| `changedGeometry` | 0 | Bir mağaza fiziksel olarak 34 cm yatay/13 cm derinlik yönünde kaymış. |
| `changedDescriptor` | 0 | Bir mağazanın görünüm tanımlayıcısı değişmiş. |
| `partial` | 0 | Bir mağaza görünmüyor. |
| `duplicate` | 0 | Aynı mağaza için ikinci yakın kutu. |
| `ambiguousDescriptors` | 0 | Aynı sınıftan referanslar görünümden ayırt edilemiyor. |
| `differentStreet` | 0 | 4,2 m ötede benzer geometri; yeni yer adayı oluşabiliyor ancak birleşme yok. |
| `noDeparture` | 0 | Aradan zaman geçse de kamera ayrılmadı. |
| `noDescriptor` | 0 | Görünüm kanıtı hiç yok. |
| `resetBeforeReturn` | 0 | Dönüşten önce oturum temizlenir; eski arşiv yok. |
| `beyondYaw` | 0 | Yaklaşık 23° yatay dönüş sapması. |
| `beyondTranslation` | 0 | Yaklaşık 2,25 m öteleme sapması. |
| `aliasWithinGate` | **2 yanlış** | Gözlemsel olarak tamamen aynı, 1,05 m ötede farklı yer (aşağıdaki sınır). |

Toplam **8/8 gerçek dönüş kabul**, **24/24 ayırt edilebilir negatif denemede ret**, **0/2 tamamen ayırt edilemez olumsuz denemede ret**. Seçenek kapalıyken 34 rotanın tüm ölçümleri ve izleri v0.22 ile birebir aynı. Tüm rotalarda yayımlanan yatay dönüş en fazla 12,612°, öteleme ofseti en fazla 111,715 cm; 20°/2 m sınırları aşılmadı; güncel çöp kutusu için iki eşzamanlı işaret çıkmadı. Ret/çatışma karelerinde güncel nesne yayınının durması güvenlik amaçlı **bekleme** durumudur, nesne olmadığını kanıtlamaz.

## Kritik sınır: kusursuz biçimde benzer, yanlış yer

`aliasWithinGate` kasıtlı bir karşı örnektir: kamera fiziksel olarak 1,05 m ötede bulunan ayrı bir giriş/mağaza dizisine döner. Dört nesnenin ayırt edici kaba görünümü, birbirlerine göre üç boyutlu konumları ve kamera-nesne düzeni eski yerle aynıdır. Kamera ölçümünde kasıtlı bir sapma **yoktur**. Ancak yeni yer, arşivlenen kameranın yakınlık aralığındadır ve gözlemlerin tamamı yanlış yer ile gerçek bir konum sapması arasında matematiksel olarak ayrım yapmaya yetmez.

Bu iki denemede sistem hatalı bir döngü kapatır: son konum RMSE sırasıyla 0,319 → 104,496 cm ve 0,306 → 105,214 cm olur. Bu nedenle 24 olumsuz model senaryosundaki başarıyı **yanlış birleştirme riski yok** şeklinde yorumlamamak gerekir. Bu mod varsayılan olarak kapalıdır; güvenilir navigasyon, yönlendirme veya bağımsız güvenlik kararı için hazır değildir. Gelecekte farklı bakış açısından daha ayırt edici yer tanımlayıcıları, daha uzun rotanın geometrik kanıtı, bağımsız konum kanıtı veya kullanıcı doğrulaması gerekir. Hiçbir telefon/kamera verisi olmayan bu deney bunları doğrulamaz.

Sadece üç boyutlu kamera ve nesne koordinatları kıyaslanır. Ses/titreşim, erişilebilirlik deneyimi, model doğruluğu, gerçek cihaz FPS/enerji ve sahada güvenlik ayrıca test edilmelidir.
