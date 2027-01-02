# 0.22 · Üç eksenli dönüş ve eylemsiz sensör kanıtı deneyi

Bu deney, AtlasSense'in yerel harita koordinat sistemindeki dönüş ve öteleme sapmalarını değerlendirir. Kamera görüntüsü, gerçek derinlik sensörü, gerçek telefon IMU'su veya nesne tanıma modeli çalıştırılmaz. Veriler bilinen üç boyutlu geometriye sahip yapay bir sahnede üretilmiştir. Hazır, zaman uyumlu ve kalibre edilmiş yerçekimi yönü kanıtı (IMU'dan elde edilmesi amaçlanan birim vektör) kullanılır. İvmeölçer, jiroskop, tarayıcı izinleri ve gerçek cihaz uyumluluğu bu karşılaştırmanın kapsamında değildir.

## Tekrar çalıştırma

Depo kökünde:

```sh
base=$(mktemp -d)
git archive 4105be433122246f604c0471f300907eb2714c08 demo | tar -x -C "$base"
node tests/xr_tilt22.mjs "$base/demo"
```

- Betik: [xr_tilt22.mjs](xr_tilt22.mjs)
- Makine tarafından okunabilir sonuç: [xr-tilt22.json](xr-tilt22.json)
- Önceki sürüm: v0.21 (commit `4105be4`). İkinci bağımsız giriş dizisi için zamanlama, yön, büyüklük ve gürültü fazı değişir.
- Her dizi 24 senaryo × 80 kare, toplam **3.840 kare**. İlk 16 kare her senaryoda referans öğrenmeye ayrılır. Sonraki 64 kare değerlendirilir; değerlendirme toplamı 3.072 karedir.
- Örnek aralığı 250 ms'dir. İşleme zamanı, çekimden 30 ms sonra kabul edilir. Farklı karelerde işaretler aynı ham koordinat sisteminden değerlendirilir.
- Girdi, beklenen konumlar, gerçek/bozuk poz matrisleri, IMU kanıtı ve 48×48 derinlik örneği kafesinin SHA-256 özeti, yeni algoritma sonuçları ölçülmeden önce kilitlenmiştir: `05b0cfb6fd98667395c34ffa8321263cfb564f5bd6dc2552f5febc512ebf49d2`. Derinlik karoları aynı analitik ışın fonksiyonundan hesaplanır.
- `node tests/xr_tilt22.mjs --fixture` yalnız girdi özetini hesaplar. `--previous-only` önceki sürümü değerlendirir. `--report-only` geniş başarım eşiklerinin denetlenmesini atlar (temel geçerlilik denetimleri ve ölçümler değişmez).

## Yapay geometri ve hareket

- Normal sahnede iki giriş ve iki mağaza cephesi, farklı yükseklik ve derinliklerde bulunur. Ayrıca referans olarak kullanılmayan bağımsız bir çöp kutusu vardır. Üç referanslı senaryolarda sağdaki mağaza kaldırılır. Neredeyse doğrusal senaryoda üç referans aynı yatay çizgiye çok yaklaştırılır.
- Gerçek telefon konumu yatay ve derinlik yönlerinde salınır; aynı zamanda üç eksende küçük açılarla döner. Gerçek izdüşüm ile nesnelerin kutuları ve optik eksen boyunca derinlik değerleri üretilir.
- Bildirilen poz ayrı bir **katı dünya koordinatı dönüşümü** ile bozulur. Pozun konumu ve üç ortonormal ekseni birlikte dönüştürülür. Normal poz ve kutu gürültüsü milimetre mertebesindedir. Referans hatası ile telefon hareketi birbirinden ayrıdır.
- Güvenilir sentetik IMU kanıtı, bozuk dünya koordinat sisteminde ölçülen birim yukarı yönüne küçük ve deterministik gürültü eklenerek üretilir. Gerçek cihazdan örnekleme yapılmaz. Kanıtın çekim zamanıyla aynı zaman tabanında hazır olduğu kabul edilir.
- Derinlik, dünya Z eksenine dik düzlemlere gönderilen kamera ışınlarının kesişiminden bulunur. Kutuların kapsadığı bölgede en yakın düzlem kullanılır; kutu sınırı ve örtülmeler basitleştirilmiştir. Albedo, ışık, gerçek lens bozulması ve dedektörün doğal hataları modellenmez.

## Senaryolar

| Senaryo | Durum |
| --- | --- |
| `steady` | Yalnızca normal hareket ve küçük ölçüm gürültüsü; kasıtlı sapma yok. |
| `pitch`, `roll`, `yaw` | Tek eksende zamanla gelişen yaklaşık 3°–3,6° dünya koordinatı sapması. |
| `jointRamp` | Üç eksende dönüş ve üç eksende öteleme birlikte artar. |
| `jointStep` | Birleşik poz hatası bir karede uygulanır. |
| `recover` | Birleşik sapma önce artar, sonra sıfıra geri döner. |
| `threeStable` | Yalnız üç, yeterince ayrık ve doğrusal olmayan referansla birleşik sapma. |
| `movedNoBias` | Kamera sapması yokken bir mağaza yaklaşık 25 cm fiziksel olarak taşınır. |
| `movedWithBias` | Mağaza fiziksel olarak değişirken kamera sapması artar. |
| `threeOneMoved` | Üç referanstan biri taşınır; yeterli sağlam çoğunluk kalmaz. |
| `twoMoved` | Dört referanstan ikisi aynı yönde taşınır. |
| `referenceDropout` | 18 kare boyunca iki referans görünmez; iki sağlam gözlem kalır. |
| `occludedOne` | 18 kare boyunca bir referans görünmez; üç sağlam referans kalır. |
| `imuDropout` | Artan birleşik sapmada 22 kare boyunca IMU kanıtı sağlanmaz. |
| `imuUnavailable` | Hiçbir karede IMU kanıtı sağlanmaz. |
| `imuConflict` | Sapmanın başlamasıyla birlikte birim yukarı vektörü bilinçli biçimde çelişkili yapılır (ek 7° ve 5,5° dönüş). |
| `imuNoisy` | Birim yukarı vektöründe daha büyük deterministik normal gürültü (yaklaşık 0,019 bileşen). |
| `nearCollinear` | Üç referans neredeyse tek çizgi üzerinde; üç boyutlu dönüş sınırlı gözlemlenebilir. |
| `allMovedYaw` | Kamera sapması yokken tüm sabit referanslar aynı yatay dönüş ve ötelemeyle hareket eder; yerçekimi değişmez. |
| `allMovedTilt` | Kamera sapması yokken tüm referanslar birlikte eğilir; sensör kanıtı bu fiziksel değişimi desteklemez. |
| `duplicates` | Bir mağazanın ikinci, yaklaşık 13 cm kaymış kutusu ve dönüşümlü güven skoru. |
| `oneBadFrame` | Yalnız bir karede üç eksenli hatalı poz ve öteleme. |
| `reset` | Sapma varken oturum sıfırlanır; eski dönüşüm/karantinadan kalıntı olmamalıdır. |

## Metrikler

- **3B yönelim RMSE:** Düzeltilmiş kamera koordinat takımının gerçek kamera koordinat takımına göre bağıl dönüş açısının kareli ortalamasının karekökü. 3×3 bağıl dönüş matrisinin izinden derece cinsinden hesaplanır.
- **Eksen bileşenleri:** Bağıl hata dönüşünün logaritma vektörünün X/Y/Z bileşenlerinin ayrı RMSE değerleri. Bunlar birbirinden bağımsız Euler açıları değildir; küçük açılarda dünya eksenleri etrafındaki hata hakkında bilgi verir.
- **Konum RMSE:** Düzeltilmiş kamera merkezinin gerçek merkeze üç boyutlu uzaklığının RMSE değeri (cm). Dünya çerçevesi ofsetiyle kamera merkezinin gerçek yer değiştirmesi aynı şey değildir.
- **Bağımsız nesne:** Çöp kutusu, düzeltme referansı değildir. Güncel nesne işaretinin gerçek merkezden en çok 12 cm uzakta olduğu kareler ve toplam güncel işaret sayısı ayrı raporlanır. Konum RMSE yalnız güncel ölçüm bulunan kareleri içerir; eski gösterilen konumların RMSE değeri ayrıca yer alır. Böylece güncel ölçümü bekletmenin doğruluk kazancı olarak yanlış yorumlanması engellenir.
- **Referans ve güvenlik:** Karantina sayısı, ilk karar karesi, doğru eski konumu şüpheli/karantinalı işaretleyen kare, yanlış işaretlenen kare ve şüpheli işaretin onaya uygun veya güncel olarak gösterildiği kare sayıları. Son iki ölçü için gerçek merkezle karşılaştırma değerlendirmede yapılır; gerçek merkez algoritmaya verilmez.
- **Sınırlar ve kesintiler:** Dönüşün tamamının ve tek adımın açısal büyüklüğü, ötelemenin mutlak değeri ve adımı, kesintideki dönüşüm değişimi, fazla işaret bulunan kareler, sabit referansın güncel kalması, kamera hatasını 5 cm veya 0,5° artıran kareler ve sıfırlama sonucu.
- **Sensör uyumu:** Uygulanan dünya dönüşümünden sonra yapay yukarı vektörünün dünya +Y ile arasındaki açı. Bu yalnız sağlanan IMU kanıtına uyumu ölçer; özellikle çelişkili ölçümlerin doğru olduğunu göstermez.

## Sonuçlar

### Geliştirme dizisi

| Senaryo | 3B yönelim RMSE (°), 0.21 → 0.22 | Konum RMSE (cm), 0.21 → 0.22 | 12 cm içinde güncel nesne, 0.21 → 0.22 | 0.22 güncel nesne | 0.22 ret |
| --- | ---: | ---: | ---: | ---: | ---: |
| `steady` | 0,03 → 0,08 | 0,40 → 0,62 | 64 → 64 | 64/64 | 0 |
| `pitch` | 2,93 → 0,15 | 6,58 → 1,28 | 15 → 64 | 64/64 | 0 |
| `roll` | 2,56 → 0,18 | 5,80 → 1,09 | 64 → 64 | 64/64 | 0 |
| `yaw` | 0,09 → 0,17 | 1,11 → 1,08 | 64 → 64 | 64/64 | 0 |
| `jointRamp` | 4,50 → 0,18 | 11,62 → 1,36 | 8 → 64 | 64/64 | 0 |
| `jointStep` | 5,64 → 0,80 | 16,83 → 2,39 | 0 → 62 | 62/64 | 0 |
| `recover` | 3,32 → 0,22 | 8,60 → 1,45 | 15 → 64 | 64/64 | 0 |
| `threeStable` | 4,37 → 0,20 | 12,06 → 1,36 | 9 → 64 | 64/64 | 0 |
| `movedNoBias` | 0,06 → 0,18 | 0,56 → 1,13 | 64 → 64 | 64/64 | 1 |
| `movedWithBias` | 4,37 → 0,20 | 12,06 → 1,36 | 9 → 64 | 64/64 | 1 |
| `threeOneMoved` | 0,03 → 0,03 | 0,40 → 0,40 | 64 → 64 | 64/64 | 0 |
| `twoMoved` | 0,03 → 0,03 | 0,40 → 0,40 | 64 → 64 | 64/64 | 0 |
| `referenceDropout` | 4,50 → 0,97 | 11,62 → 3,57 | 8 → 49 | 49/64 | 0 |
| `occludedOne` | 4,50 → 0,18 | 11,62 → 1,40 | 8 → 64 | 64/64 | 0 |
| `imuDropout` | 4,50 → 1,12 | 11,62 → 3,99 | 8 → 43 | 43/64 | 0 |
| `imuUnavailable` | 4,50 → 4,50 | 11,62 → 11,62 | 8 → 8 | 8/64 | 0 |
| `imuConflict` | 4,50 → 4,65 | 11,62 → 13,71 | 8 → 5 | 5/64 | 0 |
| `imuNoisy` | 4,50 → 0,44 | 11,62 → 1,84 | 8 → 57 | 57/64 | 0 |
| `nearCollinear` | 4,48 → 4,65 | 11,92 → 13,71 | 8 → 5 | 5/64 | 0 |
| `allMovedYaw` | 2,50 → 2,56 | 11,24 → 11,42 | 64 → 64 | 64/64 | 0 |
| `allMovedTilt` | 0,09 → 1,07 | 3,97 → 4,59 | 5 → 8 | 8/64 | 0 |
| `duplicates` | 4,37 → 0,20 | 12,06 → 1,38 | 9 → 64 | 64/64 | 0 |
| `oneBadFrame` | 0,55 → 0,56 | 2,12 → 2,17 | 63 → 63 | 63/64 | 0 |
| `reset` | 3,15 → 0,18 | 8,31 → 1,38 | 30 → 64 | 64/64 | 0 |

### İkinci bağımsız girdi dizisi

| Senaryo | 3B yönelim RMSE (°), 0.21 → 0.22 | Konum RMSE (cm), 0.21 → 0.22 | 12 cm içinde güncel nesne, 0.21 → 0.22 | 0.22 güncel nesne | 0.22 ret |
| --- | ---: | ---: | ---: | ---: | ---: |
| `steady` | 0,03 → 0,06 | 0,41 → 0,66 | 64 → 64 | 64/64 | 0 |
| `pitch` | 2,55 → 0,16 | 6,34 → 0,96 | 23 → 64 | 64/64 | 0 |
| `roll` | 2,19 → 0,17 | 4,96 → 1,12 | 64 → 64 | 64/64 | 0 |
| `yaw` | 0,11 → 0,11 | 0,65 → 1,05 | 64 → 64 | 64/64 | 0 |
| `jointRamp` | 3,93 → 0,15 | 4,20 → 1,04 | 12 → 64 | 64/64 | 0 |
| `jointStep` | 4,85 → 0,69 | 3,53 → 1,18 | 3 → 62 | 62/64 | 0 |
| `recover` | 2,83 → 0,21 | 3,78 → 1,05 | 19 → 64 | 64/64 | 0 |
| `threeStable` | 3,93 → 0,18 | 4,44 → 1,11 | 12 → 64 | 64/64 | 0 |
| `movedNoBias` | 0,03 → 0,13 | 0,41 → 0,98 | 64 → 64 | 64/64 | 1 |
| `movedWithBias` | 3,93 → 0,18 | 4,44 → 1,11 | 12 → 64 | 64/64 | 1 |
| `threeOneMoved` | 0,03 → 0,03 | 0,41 → 0,41 | 64 → 64 | 64/64 | 0 |
| `twoMoved` | 0,03 → 0,03 | 0,41 → 0,41 | 64 → 64 | 64/64 | 0 |
| `referenceDropout` | 3,93 → 0,95 | 4,20 → 1,28 | 12 → 52 | 52/64 | 0 |
| `occludedOne` | 3,93 → 0,17 | 4,20 → 1,07 | 12 → 64 | 64/64 | 0 |
| `imuDropout` | 3,93 → 1,13 | 4,20 → 1,44 | 12 → 45 | 45/64 | 0 |
| `imuUnavailable` | 3,93 → 3,93 | 4,20 → 4,20 | 12 → 12 | 12/64 | 0 |
| `imuConflict` | 3,93 → 3,95 | 4,20 → 3,07 | 12 → 9 | 9/64 | 0 |
| `imuNoisy` | 3,93 → 0,30 | 4,20 → 1,43 | 12 → 64 | 64/64 | 0 |
| `nearCollinear` | 3,70 → 3,95 | 5,81 → 3,07 | 15 → 9 | 9/64 | 0 |
| `allMovedYaw` | 2,40 → 2,42 | 10,69 → 10,97 | 63 → 61 | 61/64 | 0 |
| `allMovedTilt` | 0,03 → 0,84 | 0,41 → 3,23 | 64 → 64 | 64/64 | 0 |
| `duplicates` | 3,93 → 0,17 | 4,44 → 1,08 | 12 → 64 | 64/64 | 0 |
| `oneBadFrame` | 0,56 → 0,56 | 1,39 → 1,48 | 63 → 63 | 63/64 | 0 |
| `reset` | 2,65 → 0,13 | 3,42 → 0,84 | 34 → 64 | 64/64 | 0 |

### Değerlendirme

- **Üç eksenli birleşik sapma:** `jointRamp` senaryosunda iki dizinin yönelim hataları 4,50 / 3,93° değerlerinden 0,18 / 0,15° değerlerine, kamera merkez hataları 11,62 / 4,20 cm değerlerinden 1,36 / 1,04 cm değerlerine düşer. 12 cm içinde güncel çöp kutusu ölçümü 8 / 12 kareden 64 / 64 kareye yükselir. Sağlanan yapay yukarı vektörleri, görsel çözüm ile uyumludur. Yalnızca eğim ve yalnızca yuvarlanma deneylerinde de düzeltme çalışır; ani birleşik sapmada ardışık kanıt ve sınırlı adım nedeniyle ilk karelerde düzeltme gecikir.

- **Referans doğrulaması:** `movedWithBias` deneyinde her iki dizide birer referans karantinaya alınır; ilk ret kareleri 18 / 29. Doğru eski konumun değişmiş olabileceğini belirten kare sayıları 64 / 53; yanlış kimlikle işaretlenen ve şüpheli/karantinadaki eski işaretin güncel veya onaya uygun kaldığı kare sayıları sıfır. Üç referanstan biri ya da dört referanstan ikisi değişirse sağlam geometrik çoğunluk kalmadığı için düzeltme bekletilir, kesin ret üretilmez. Tüm senaryolarda fazla işaret oluşan kare sayısı sıfırdır.

- **Kesinti:** İki referans gizlendiğinde 18 kare boyunca son dönüşüm değişmez; güncel kontrol nesnesi en çok 12 cm hatayla 49 / 52 karede gösterilir. Tek referans eksikken yeterli üç sağlam referans varsa düzeltme devam eder. IMU'nun 22 karelik kesintisinde de dönüş ve öteleme sabit kalır; `imuDropout` yönelim RMSE 1,12 / 1,13° ve doğru güncel kontrol nesnesi kapsamı 43/64 ve 45/64 olur. Hiç IMU kanıtı olmayan senaryo v0.21'in yalnız görsel yatay yön düzeltmesine geri döner. Sıfırlama öncesinden hiçbir dönüşüm/ofset/ret kaydı taşınmaz.

- **Zayıf veya çelişkili ölçüm:** `imuConflict` senaryosunda 0.22 yeni dönüşüm uygulamaz; yönelim hatası 4,65 / 3,95°, güncel kontrol nesnesi kapsamı yalnız 5/64 ve 9/64 olur. `nearCollinear` senaryosunda görsel geometri yeterli değildir; yeni dönüşüm uygulanmaz, doğru güncel kontrol nesnesi sayısı 5/64 ve 9/64. Daha gürültülü fakat büyük ölçüde uyumlu IMU ölçümü ile hata 0,44 / 0,30° değerlerine düşse de bekletme kareleri 36 / 32 olur. Geçersiz ve eski ham sensör örneklerinin reddi ayrı birim testlerinin konusudur.

- **Temel karşı örnekler:** Tüm referansların birlikte yatay dönüp taşınması (`allMovedYaw`) gerçek kamera sapması olmamasına rağmen 2,56 / 2,42° yönelim ve 11,42 / 10,97 cm konum RMSE üretir. Yerçekimi yatay yönü belirleyemez. Tüm referanslar beraber eğildiğinde (`allMovedTilt`) daha büyük görüntü/IMU çelişkisi düzeltmeyi durdurabilir (bekletme kareleri 58/64 ve 55/64), fakat erken küçük ortak hareketin ölçüm toleransı içinde kalması yanlış düzeltmeye yol açar: yönelim RMSE 1,07 / 0,84°, gerçek kamera yönelim hatasını 0,5°'den fazla artıran kare sayısı 58 / 56. Bu karşı örnek, sahne hareketi ile poz sapmasının her koşulda ayrıştırılamadığını gösterir.

- **Gerileme:** Normal hareket ve küçük ölçüm gürültüsünde 3B yönelim RMSE 0,03 / 0,03° değerlerinden 0,08 / 0,06° değerlerine, konum RMSE 0,40 / 0,41 cm değerlerinden 0,62 / 0,66 cm değerlerine çıkar. Saf yaw senaryosunda gelişim dizisinde küçük yönelim gerilemesi görülür (0.21 ve 0.22: 0,09° → 0,17°). Bunlar daha fazla serbestlik derecesi ve küçük sensör/derinlik gürültüsünün etkileridir; her senaryoda doğruluk kazancı olduğu söylenemez.

## Sınırlamalar

Bu sonuçlar gerçek cihazın doğruluğunu veya görme engelli kişilerin güvenli bağımsız yön bulma performansını göstermez. Üç boyutlu dönüş için görüş geometrisinin yeterli olması, doğru referans eşleştirmesi ve zaman uyumlu, kalibre edilmiş sensör kanıtı kritik önkoşullardır. Jiroskop ve ivmeölçerin gerçek cihazda izin, gürültü, titreşim, hareket ivmesi, eksen eşleştirmesi ve zaman tabanı sorunları ayrıca sınanmalıdır. Yerçekimi yönü yatay yönü (yaw) belirlemez; bütün referansların aynı yatay katı dönüşümle hareket etmesi veya aynı sistematik hatayla algılanması poz sapmasından kesin olarak ayrılamaz. Düşük veya çelişkili kanıt olduğunda düzeltmenin bekletilmesi ölçüm kapsamını azaltabilir. Fiziksel telefon testi yapılmadan yürüyüş ve engelden kaçınma amacıyla tek başına kullanılmamalıdır.
