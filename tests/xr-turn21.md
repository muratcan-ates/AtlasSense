# WebXR 0.21 · Yatay dönüş sapması ve değişen referanslar

Bu deney, sabit varsayılan giriş ve mağazaların yerel haritayı düzeltmekte kullanılmasını sınar. **Gerçek telefon, kamera görüntüsü, nesne tanıma modeli veya hareketlilik güvenliği sınanmaz.** Elde edilen sonuçlar kontrollü sentetik senaryolardaki sayısal konum ve yön tahminlerine aittir.

## Yeniden çalıştırma

Depo kökünde Node.js kullanarak 0.20 sürümünün kodunu ayrı bir klasöre çıkarın.

```sh
base=$(mktemp -d)
git archive 973efdd85a3308d407eb1b41dfc3631926e9468a demo | tar -x -C "$base"
node tests/xr_turn21.mjs "$base/demo" > turn-results.json
```

Komut satırı argümanı, çalıştırılmasına güvenilen yerel JavaScript kodunun klasörüdür. Argüman verilmezse yalnız mevcut sürüm çalışır. `--previous-only` iki sürümü ayrı zamanlarda ölçmek için, `--fixture` ise girişlerin özet imzasını görmek için kullanılabilir. [Betik](xr_turn21.mjs) ve [sayısal sonuçlar](xr-turn21.json) ayrıntılı metrikleri içerir.

Her biri 80 kareden oluşan 18 senaryo, farklı yönler, genlikler, fazlar ve başlangıç zamanlarıyla iki dizide çalıştırılır: toplam 2.880 kare. İlk 16 kare referans öğrenme ve ısınma süresidir. Kare aralığı 250 ms'dir. Girdi pozları, nesne gerçek koordinatları, kutular ve temel derinlik örneklerinin SHA-256 özet imzası, sonuçlar alınmadan önce sabitlenmiştir. Alternatif dizi aynı analitik üreticiden geldiğinden bağımsız saha doğrulaması değildir.

## Deney düzeni

- Dört sabit kabul edilen giriş/mağaza, kameranın önünde 3,68–4,18 m derinlikte ve 1 m'den fazla yatay aralıkta yer alır. Üç referanslı özel senaryolar birini çıkarır. Daha yakındaki çöp kutusu (~2,66 m) düzeltmeye katılmaz; bir kontrol hedefidir.
- Gerçek sanal telefon, yatayda ±32 cm, düşeyde ±2,2 cm, ileri-geri ±12 cm yer değiştirir. Doğru pozda ayrıca yaklaşık ±4,6° yatay dönüş ve ±1,4° eğim vardır.
- Analitik projeksiyon gerçek pozdan kutu merkezlerini, genişliklerini ve yüksekliklerini üretir. Derinlik değeri, kamera ışınının dünya-Z düzlemiyle kesişimidir. Kutuların içinde en öndeki düzlem seçilir. Örtülme ve bina yüzeylerinin ayrıntısı idealize edilmiştir.
- Bildirilen kamera pozuna milimetre seviyesinde belirlenimli gürültü eklenir. Kutular ve derinlik değerleri de yaklaşık 3–4 mm gürültü içerir.
- Hata senaryolarında bildirilen pozun yerel koordinat sistemi dönüş ve/veya ötelemeyle bozulur; gerçek pozdan üretilen kutular ve derinlik aynı kalır. Eğik dönüş senaryosunda yerel X ekseninde ek dönüş verilir.
- Değişen referans denetiminde telefon veya ölçüm sistemi yerine nesnenin bilinen dünya koordinatı değiştirilir. Bütün referansların birlikte hareket ettiği senaryo kontrollü bir karşı örnektir.

## Senaryolar

| Senaryo | Hatanın türü |
| --- | --- |
| `steady` | Yalnız normal hareket ve ölçüm gürültüsü. |
| `yawPositive`, `yawNegative` | Yavaş gelişen pozitif/negatif 3,2° veya 2,65° yatay dönüş sapması. |
| `jointRamp` | Yatay dönüş ve üç eksenli öteleme birlikte artar. |
| `jointStep` | Dönüş ve öteleme bir karede değişir. |
| `recover` | Birlikte artan sapmalar daha sonra sıfıra döner. |
| `threeStable` | Dört yerine üç sabit referansla yatay dönüş sapması. |
| `movedNoBias` | Telefon hatasız, dört referanstan biri yaklaşık 26 cm fiziksel yer değiştirir. |
| `movedWithBias` | Bir referans yer değiştirirken telefonun dönüş/öteleme hatası artar. |
| `threeOneMoved` | Üç referanstan biri yer değiştirir; üç sağlam oy kalmaz. |
| `twoMoved` | Dört referanstan ikisi aynı yönde yer değiştirir; sağlam çoğunluk kalmaz. |
| `dropout` | Sapma sırasında iki referans 18 kare görünmez. |
| `occludedOne` | Sapma sırasında bir referans 18 kare görünmez; üçü kalır. |
| `pitch` | Yerel X ekseninde 2,85° veya 3,1° eğim hatası; yatay dönüş sapması yok. |
| `duplicates` | Bir mağaza için 13 cm kaymış ikinci kutu ve dönüşümlü skor sırası. |
| `allMoved` | Bütün referanslar aynı katı dönüş ve öteleme ile taşınır, kamera hatasızdır. |
| `oneBadFrame` | Bir karede 3,6° dönüş ve öteleme hatası. |
| `reset` | Sapma varken oturum sıfırlanır; sonraki poz eski sapmayı taşımaz. |

## Metrikler ve yorum

- **Yatay yön RMSE**: düzeltilen kamera matrisinin yatay yönü (`atan2(m[8],m[10])`) ile gerçek yön arasındaki dolanımı hesaba katan açısal farkın kareli ortalamasının karekökü, derece cinsinden. Tam 3B yönelimin açısal hatası (bağıl dönüşün izi) ve eğim hatası ayrıca raporlanır.
- **Konum RMSE**: düzeltilen kamera merkezinin gerçek kamera merkezine 3B uzaklığının kareli ortalamasının karekökü. Önceki sürümde dönüş düzeltmesi yoktur; 0.20'nin öteleme düzeltmesi varsa uygulanır.
- **Bağımsız çöp kutusu**: çöp kutusunun o karede görülen güncel işaretinin gerçek merkeze uzaklığı. Güncel ölçüm yoksa bu kare güncel işaret RMSE'sinin paydasında değildir. Bu yüzden 64 değerlendirilen kareden kaçında güncel ve 12 cm içinde işaret bulunduğu ayrıca gösterilir. Eski işareti de kapsayan RMSE ayrıdır. İşaret numarası değişimi ve fazla işaret içeren kareler sayılır.
- **Referans reddi**: sistemin bildirdiği reddedilen referans sayısı; doğrulanmış reddin ilk karesi; yanlış kimlik için işaretlenen kareler; değişti diye işaretlenen eski referansın bilinen ilk konumuna 18 cm içinde eşleşmesi. Girdi gerçek koordinatları sadece değerlendirme için kullanılır. Reddedilmiş işaretin güncel veya onaya uygun gösterilmemesi denetlenir.
- **Kesinti ve sınırlar**: 18 karelik gizlenme süresinde uygulanan açı/ofset değişimi, en büyük düzeltme ve adımı, 0,5° eşiğini geçen ilk dönüş düzeltmesi ve yanlış dönüş uygulanan kareler ve kamera hatasının arttığı kareler ayrıca hesaplanır. Oturum sıfırlanırken eski ofset, açı ve karantina durumu kaldırılmalıdır.

## Sonuçlar

Her satırda aynı kayıtlı nesne kutuları, derinlik ve kamera pozları 0.20 ve 0.21 sürümlerine verilir. 12 cm eşiği yalnız sentetik kontrol hedefindeki konum hata ölçütüdür.

### Geliştirme dizisi

| Senaryo | Yatay yön RMSE (°), 0.20 → 0.21 | Konum RMSE (cm), 0.20 → 0.21 | 12 cm içinde güncel çöp kutusu, 0.20 → 0.21 | 0.21 güncel çöp kutusu | 0.21 azami ret |
| --- | ---: | ---: | ---: | ---: | ---: |
| `steady` | 0,03 → 0,07 | 0,40 → 0,85 | 64 → 64 | 64/64 | 0 |
| `yawPositive` | 2,64 → 0,18 | 1,22 → 0,76 | 7 → 64 | 64/64 | 0 |
| `yawNegative` | 2,64 → 0,10 | 1,22 → 1,07 | 8 → 64 | 64/64 | 0 |
| `jointRamp` | 2,64 → 0,18 | 11,70 → 0,86 | 5 → 64 | 64/64 | 0 |
| `jointStep` | 3,20 → 0,44 | 14,35 → 1,65 | 0 → 63 | 63/64 | 0 |
| `recover` | 1,96 → 0,19 | 8,84 → 1,25 | 11 → 62 | 62/64 | 0 |
| `threeStable` | 2,64 → 0,17 | 4,07 → 0,81 | 15 → 64 | 64/64 | 0 |
| `movedNoBias` | 0,03 → 0,07 | 0,40 → 0,96 | 64 → 64 | 64/64 | 1 |
| `movedWithBias` | 2,64 → 0,16 | 11,70 → 1,01 | 5 → 63 | 63/64 | 1 |
| `threeOneMoved` | 0,03 → 0,03 | 0,40 → 0,52 | 64 → 64 | 64/64 | 0 |
| `twoMoved` | 0,03 → 0,23 | 0,40 → 1,72 | 64 → 64 | 64/64 | 0 |
| `dropout` | 2,64 → 0,72 | 11,70 → 3,19 | 5 → 48 | 48/64 | 0 |
| `occludedOne` | 2,64 → 0,16 | 11,70 → 0,99 | 5 → 64 | 64/64 | 0 |
| `pitch` | 0,03 → 0,23 | 12,39 → 1,72 | 42 → 9 | 9/64 | 0 |
| `duplicates` | 2,64 → 0,16 | 7,87 → 1,01 | 11 → 63 | 63/64 | 0 |
| `allMoved` | 0,03 → 2,36 | 0,40 → 11,05 | 64 → 64 | 64/64 | 0 |
| `oneBadFrame` | 0,46 → 0,46 | 1,49 → 1,72 | 63 → 63 | 63/64 | 0 |
| `reset` | 1,85 → 0,16 | 8,42 → 0,83 | 27 → 64 | 64/64 | 0 |

### Alternatif dizi

| Senaryo | Yatay yön RMSE (°), 0.20 → 0.21 | Konum RMSE (cm), 0.20 → 0.21 | 12 cm içinde güncel çöp kutusu, 0.20 → 0.21 | 0.21 güncel çöp kutusu | 0.21 azami ret |
| --- | ---: | ---: | ---: | ---: | ---: |
| `steady` | 0,03 → 0,11 | 0,40 → 1,00 | 64 → 64 | 64/64 | 0 |
| `yawPositive` | 2,11 → 0,11 | 1,06 → 1,47 | 10 → 63 | 63/64 | 0 |
| `yawNegative` | 2,11 → 0,26 | 1,07 → 1,48 | 12 → 64 | 64/64 | 0 |
| `jointRamp` | 2,11 → 0,22 | 8,52 → 1,41 | 13 → 64 | 64/64 | 0 |
| `jointStep` | 2,59 → 0,37 | 13,76 → 1,93 | 3 → 63 | 63/64 | 0 |
| `recover` | 1,52 → 0,22 | 6,27 → 1,68 | 21 → 60 | 60/64 | 0 |
| `threeStable` | 2,11 → 0,26 | 3,51 → 1,38 | 23 → 64 | 64/64 | 0 |
| `movedNoBias` | 0,03 → 0,16 | 0,40 → 1,30 | 64 → 64 | 64/64 | 1 |
| `movedWithBias` | 2,11 → 0,23 | 11,38 → 1,46 | 8 → 64 | 64/64 | 1 |
| `threeOneMoved` | 0,03 → 0,18 | 0,40 → 1,14 | 64 → 64 | 64/64 | 0 |
| `twoMoved` | 0,03 → 0,05 | 0,40 → 0,97 | 64 → 64 | 64/64 | 0 |
| `dropout` | 2,11 → 0,65 | 6,28 → 3,59 | 17 → 49 | 49/64 | 0 |
| `occludedOne` | 2,11 → 0,24 | 8,52 → 1,62 | 13 → 64 | 64/64 | 0 |
| `pitch` | 0,03 → 0,13 | 11,90 → 3,23 | 26 → 15 | 15/64 | 0 |
| `duplicates` | 2,11 → 0,23 | 6,37 → 1,46 | 21 → 64 | 64/64 | 0 |
| `allMoved` | 0,03 → 2,19 | 0,40 → 9,69 | 64 → 61 | 61/64 | 0 |
| `oneBadFrame` | 0,45 → 0,47 | 1,37 → 1,71 | 63 → 63 | 63/64 | 0 |
| `reset` | 1,43 → 0,20 | 6,06 → 1,13 | 35 → 64 | 64/64 | 0 |

### Değerlendirme

Geliştirme ve alternatif dizilerinde `jointRamp` yatay yön hatası önceki 2,64° / 2,11° değerlerinden 0,18° / 0,22° değerlerine iner. Üç referansla `threeStable` senaryosunda da yön hatası düşer. `jointRamp` ve `threeStable` senaryolarında bağımsız kontrol hedefinin 12 cm içinde güncel ölçüm sayıları sırasıyla 64 / 64 ve 64 / 64 karedir (her dizide 64 değerlendirme).

Tek referansın fiziksel yer değiştirmesi ve kamera sapmasının birlikte görüldüğü `movedWithBias` deneyinde iki dizide de bir referans karantinaya alınır (ilk ret kareleri: 18 / 21). Doğru eski referans konumunun şüpheli veya değişmiş olarak işaretlendiği kare sayıları 64 / 61; yanlış kimlikle işaretlenen veya değişmiş referansın güncel/onaya uygun göründüğü kare sayısı sıfırdır. Yalnız üç referanstan biri değiştiğinde veya dört referanstan ikisi fiziksel olarak kaydığında yeterli çoğunluk kalmadığı için sistem düzeltmeyi bekletir; karantina kararı oluşturmaz. Bekletme kareleri `threeOneMoved` için 64 / 61, `twoMoved` için 64 / 61.

İki referansın aynı anda görünmez olduğu `dropout` sırasında son dönüş ve öteleme sabit kalır. Bu, yeni ölçümlerde hata oluşmadığının garantisi değildir: 12 cm içinde güncel çöp kutusu ölçümü yalnız 48/64 ve 49/64 karede bulunur. Tek referans gizlendiğinde üç sağlam referans kalır ve düzeltme sürebilir. Sıfırlama sonrası eski açı, öteleme ve reddedilen kayıtlar yoktur. İki dizide de tüm senaryolarda fazla işaret oluşan kare sayısı sıfırdır.

**Gerileme ve sınırlar:** Normal hareket ve gürültü senaryosunda yatay yön RMSE önceki 0,03° / 0,03° değerlerinden 0,07° / 0,11° değerlerine; konum RMSE önceki 0,40 / 0,40 cm değerlerinden 0,85 / 1,00 cm değerlerine değişir. Milimetrelik gürültü küçük gereksiz düzeltmelere neden olabilir. Dört referansın birbirine yakın derinlikte olması, eğim hatasını ortak ötelemeden ayırt etmeyi zorlaştırır. Bu nedenle derinlik açıklığı yetersizken eğimin öteleme gibi görünmesi ihtimalinde yeni düzeltme bekletilir. `pitch` senaryosunda 0.20'nin 12,39 / 11,91 cm konum RMSE değerleri 1,72 / 3,23 cm'ye iner. Düzeltme kamera konum hatasını 5 cm'den fazla artırmaz; ancak bağımsız kontrol hedefinin güncel ölçüm kapsamı 42/64 ve 26/64 kareden 9/64 ve 15/64 kareye düşer. Eğim hatası düzeltilmez (tam yönelim RMSE 2,36° ve 2,47°). Belirsizlikte bekletme, güncel harita verisinin kapsamına mal olur; her eğim hatasının reddedilebildiği anlamına gelmez.

Her iki dizide bütün referansların aynı katı dönüşümle taşındığı `allMoved` senaryosunda referanslar geometrik açıdan uyumlu kalır; sistem bunun kamera hatası olduğunu sanabilir. Bu deneyde gerçek kamera açısı sapmadığı halde 0.21 yön RMSE 2,36° / 2,19°, konum RMSE 11,05 / 9,69 cm olur. Bu önemli karşı örneği göz ardı etmemek gerekir.

## Sınırlar

Yalnız yerel, yerçekimine hizalı yatay dönüş ve öteleme düzeltmesi hedeflenmiştir. Eğim, yuvarlanma, ölçek, farklı oturumların hizalanması ve mutlak küresel konum çözülmez. Yeterli bağımsız referans olmadığında güvenilir bir düzeltme elde etmek mümkün olmayabilir. İki farklı referans türü ve yeterli referans aralığı, aynı fiziksel mağazanın birden fazla kutusundan sahte çoğunluk oluşmasını engellemeye yardımcı olur, ancak tamamen engelleyemez.

Bütün referansların aynı geometrik dönüşümle hareket etmesi ya da aynı sistematik hatayla algılanması, yalnız bu referanslar kullanıldığında kamera pozundaki ters dönüşümden ayırt edilemez. Bu yüzden yanlış düzeltme riski vardır. Görünen güncel işaretlerin sayısı belirsiz durumlarda düşebilir. Üç veya daha fazla sağlam referansla aynı sonuçların gerçek sokakta elde edileceği iddia edilmez. Görme engelli veya az gören kişilerin güvenli yön bulması için bağımsız sensör, gerçek cihaz ve kontrollü saha deneyi gerekir. Bu prototip güvenli yürüyüş veya engelden kaçınmada tek başına kullanılmamalıdır.
