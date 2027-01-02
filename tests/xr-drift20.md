# WebXR 0.20 · Telefon konumundaki sapmanın düzeltilmesi

Sabit bir giriş ve mağazanın ölçülen konumu, telefonun konum tahmini kaydığı için birlikte hareket edebilir. Bu deney, iki sınıfın yerel referans olarak kullanılmasının **öteleme hatasına** etkisini ölçer. Dönme hatası düzeltme, GPS doğruluğu, gerçek nesne tanıma başarısı veya yürüyüş güvenliği hakkında bir doğrulama sunmaz.

## Yeniden çalıştırma

Depo kökünde Node.js kullanın. Bu sürüme özgü betik kamera dönüşünün değişmediğini doğrular; 0.21 ve sonrası yatay dönüşü de değiştirebilir. Eski sonuçları yeniden üretmek için iki sürümü de sabit commit'lerinden çalıştırın.

```sh
base=$(mktemp -d)
v20=$(mktemp -d)
git archive e9e49720c219149d09948d484954f581d4bfe948 demo | tar -x -C "$base"
git archive 973efdd85a3308d407eb1b41dfc3631926e9468a demo tests/xr_drift20.mjs | tar -x -C "$v20"
node "$v20/tests/xr_drift20.mjs" "$base/demo"
```

İkinci argüman güvenilir bir yerel JavaScript kodu klasörü olmalıdır. Argüman olmadan mevcut sürümün sonuçları üretilir.

[Betik](xr_drift20.mjs) aynı girdileri iki sürüme verir. [Sayısal sonuçlar](xr-drift20.json) kamera ve nesne ölçülerini ayrı ayrı içerir. Girdilerin özet imzası, iki sürümün sonuçları görülmeden önce sabitlendi. Geliştirme ve alternatif dizilerdeki yönler, aşama zamanları, gürültünün evresi ve sapma genliği farklıdır. İkisi de aynı sentetik üreticiye aittir. Alternatif dizi bağımsız saha doğrulaması sayılmaz.

## Deney düzeni

- Her sahnede 80 kare, referansların süresi dolan sahnede 132 kare bulunur. Her kare 250 ms aralıkla çekilir. İlk 16 kare değerlendirme dışında bırakılır, saklanan referansların oluşması için yeterli zaman verilir.
- Giriş ve mağaza yüzeyleri dünya koordinatında kameraya yaklaşık 3,9 m uzaktadır. Giriş ve mağaza arasında yatayda 3,15 m vardır. Ayrımın yetersizliğini sınayan özel senaryolar ayrıdır. Bir çöp kutusu 2,8 m uzaktadır. Çöp kutusu sapma düzeltmesine referans olarak katılmaz.
- Kamera yatayda ±38 cm, düşeyde ±2,7 cm ve ileri geri ±12 cm hareket eder. Yerel dünya ekseninde ±0,08 radyan döner.
- Gerçek kamera pozundan analitik projeksiyonla kutu merkezleri ve yaklaşık boyutları oluşturulur. Derinlik, ışının ilgili dünya düzlemiyle kesişiminden hesaplanır. Çöp kutusunun kutu bölgesi içinde daha yakın derinliğe öncelik verilir. Örtülme ve yüzey şekli tam bir görüntü üreticisinin ayrıntısında modellenmez.
- Kamera pozuna yatay eksenlerde en fazla 4 mm, düşeyde en fazla 2 mm gürültü eklenir. Ölçüm derinliği ve kutu merkezinde ayrıca en fazla 4 mm deterministik gürültü vardır.
- Yalnız bildirilen kamera matrisinin ötelemesine kasıtlı hata eklenir. Kamera görüntü kutuları ve derinlik gerçek pozdan üretilmeye devam eder. Dönme hatası kontrolünde bildirilen dönüş değiştirilir. Bütün kutular yapaydır. Model, kamera, gerçek WebXR cihazı veya kişi verisi kullanılmaz.

## Sahneler

| Senaryo | Katılan hata |
| --- | --- |
| `steady` | Normal kamera ve ölçüm gürültüsü. |
| `ramp` | Yatay konum hatası yaklaşık sıfırdan 27 cm’ye yükselir. |
| `step` | Kamera konumu bir adımda 23 cm sapar. |
| `diagonal` | Yatay, düşey ve ileri-geri eksenlerinde birlikte öteleme hatası. |
| `recover` | Sapma yaklaşık 27 cm’ye yükselir ve sonra sıfıra döner. |
| `dropout` | Sapma sürerken iki referansın 15 karelik yokluğu. |
| `single` | Yalnız bir giriş referansı vardır. |
| `coincident` | Giriş ve mağaza merkezleri birbirine yaklaşık 28 cm yakın. Bunlar bağımsız iki referans kabul edilmemelidir. |
| `moved` | Kamera hatası yokken mağaza gerçekten 30 cm hareket eder. Diğer referans sabit kalır. |
| `outlier` | Kamera sapması ve gerçek mağaza hareketi birlikte. Ek sabit bir giriş de görünür. |
| `oneBadFrame` | Yalnız bir karede kamera 24 cm sapar. |
| `duplicates` | Mağaza için 15 cm kaymış ikinci kutu verilir, puan sırası dönüşümlüdür. |
| `partial` | Sapma başladığında mağaza kutusu kadraja tam sığmaz. |
| `reset` | Sapma sırasında oturum silinir. Yeni oturumun kamera matrisi eskisiyle aynı sapmayı içermez. |
| `expired` | Referanslar bir süre sonra kaybolur ve 24 saniyeden sonra yeniden görünür. |
| `yaw` | Kameranın ötelemesi doğru, dönüşü 0,05 radyana kadar hatalıdır. |
| `movingTogether` | Kameranın konumu doğrudur. Her iki fiziksel referans da aynı miktarda aynı yönde hareket eder. |

## Ölçüler

- **Kamera RMSE** · Düzeltilen yerel kamera ötelemesi ile bilinen gerçek öteleme arasındaki 3B uzaklığın ortalama karesel hatasının kareköküdür. İlk 16 kare hariç tüm kareler kullanılır. V0.19'da bildirilen kamera ötelemesi kullanılır, çünkü ayrı bir düzeltme API'si yoktur.
- **Çöp kutusu RMSE** · Çöp kutusu, düzeltme hesabında kullanılmayan bağımsız bir kontrol hedefidir. İlgili karede ölçümü güncel işaretin bilinen merkezine uzaklığı ölçülür. Güncel işaret yoksa bu kare RMSE paydasına girmez. Bu nedenle güncel işaret sayısı, 12 cm içindeki işaret sayısı ve kayıp kare sayısı ayrıca raporlanır. Eski işareti de kapsayan RMSE ayrıdır.
- **Düzeltme büyüklüğü ve gecikme** · Uygulamanın bildirdiği kamera ötelemesine eklediği vektörün uzunluğu ve kareler arasındaki değişim ölçülür. Düzeltmenin ilk çalıştığı kare raporlanır. Kasıtlı hata bulunmayan fakat 5 cm'den büyük düzeltme görülen kareler ve düzeltmenin kamera hatasını 5 cm'den fazla artırdığı kareler ayrıca sayılır.
- **Güncel işaretler** · Diğer sınıfları da içeren güncel işaretler için 12 cm uzaklık sınırı uygulanır. Ek fazladan işaret bulunan kare ve çöp kutusunun numarası değişen kare ayrı sayılır. Çöp kutusunun görülebilirliği sabittir, referansların örtülme durumu ayrıdır. İşaret numaraları oturuma özgüdür.
- **Kesinti ve sıfırlama** · Referanslar yokken uygulanan ofsetin değişimi ölçülür. Sıfırlamada ilk yeni ölçümden önce eski düzeltmenin tutulmadığı doğrulanır. Özel asenkron kamera oturumunun eski nesil kareleri reddetme davranışı bu betikte taklit edilmez.

## Sınırlar

Sabit kabul edilen iki fiziksel nesnenin birlikte taşınması ile kameranın ters yönde konum sapması sadece bu nesnelerin ölçümlerinden kesin ayırt edilemez. `movingTogether` senaryosu bu temel belirsizliği gösterir. Üçüncü bağımsız referans, değişen sahnenin algılanmasına yardımcı olabilir. Kasıtlı olarak oluşturulan sapma dışında referansların mutlak dünya koordinatları da bilinemez. Bu deney referansların oluşturulduğu yerel koordinat sistemine göre yapılır. Oluşturuluşundan önce var olan kamera hatasının otomatik olarak düzeltilmesi beklenmemelidir. Gerçek saha başarısı için cihaz pozu, yer doğrusu ve bağımsız ölçümlerle ayrı doğrulama gerekir.

## Sonuçlar

### Geliştirme dizisi

| Senaryo | Kamera RMSE (cm) 0.19 → 0.20 | Gösterilen çöp kutusu RMSE (cm) 0.19 → 0.20 | Güncel çöp kutusu / değerlendirilen kare 0.20 | 12 cm içindeki güncel çöp kutusu 0.19 → 0.20 |
| --- | ---: | ---: | ---: | ---: |
| `steady` | 0,42 → 0,42 | 0,43 → 0,43 | 64/64 | 64 → 64 |
| `ramp` | 22,26 → 2,11 | 21,05 → 0,43 | 59/64 | 17 → 59 |
| `step` | 23,01 → 3,12 | 22,90 → 0,43 | 62/64 | 0 → 62 |
| `diagonal` | 26,07 → 1,91 | 24,87 → 0,43 | 61/64 | 14 → 61 |
| `recover` | 17,02 → 2,35 | 16,83 → 0,43 | 56/64 | 29 → 56 |
| `dropout` | 22,26 → 4,87 | 21,05 → 3,87 | 61/64 | 17 → 61 |
| `single` | 22,26 → 22,26 | 21,05 → 21,05 | 64/64 | 17 → 17 |
| `coincident` | 22,26 → 22,26 | 21,05 → 21,05 | 64/64 | 17 → 17 |
| `moved` | 0,42 → 0,42 | 0,43 → 0,43 | 64/64 | 64 → 64 |
| `outlier` | 22,26 → 22,26 | 21,05 → 0,43 | 4/64 | 17 → 4 |
| `oneBadFrame` | 2,99 → 2,99 | 0,43 → 0,43 | 63/64 | 63 → 63 |
| `duplicates` | 22,26 → 16,79 | 21,05 → 3,18 | 28/64 | 17 → 28 |
| `partial` | 22,26 → 22,26 | 21,05 → 3,80 | 10/64 | 17 → 10 |
| `reset` | 13,29 → 1,75 | 11,29 → 0,51 | 59/64 | 45 → 59 |
| `expired` | 24,50 → 24,50 | 23,84 → 23,84 | 116/116 | 17 → 17 |
| `yaw` | 0,42 → 0,42 | 9,61 → 0,43 | 8/64 | 49 → 8 |
| `movingTogether` | 0,42 → 20,81 | 0,43 → 20,35 | 64/64 | 64 → 19 |

### Alternatif dizi

| Senaryo | Kamera RMSE (cm) 0.19 → 0.20 | Gösterilen çöp kutusu RMSE (cm) 0.19 → 0.20 | Güncel çöp kutusu / değerlendirilen kare 0.20 | 12 cm içindeki güncel çöp kutusu 0.19 → 0.20 |
| --- | ---: | ---: | ---: | ---: |
| `steady` | 0,43 → 0,43 | 0,75 → 0,75 | 64/64 | 64 → 64 |
| `ramp` | 16,62 → 1,81 | 14,89 → 0,75 | 59/64 | 24 → 59 |
| `step` | 22,64 → 3,15 | 22,70 → 0,75 | 62/64 | 2 → 62 |
| `diagonal` | 20,04 → 2,14 | 18,81 → 0,75 | 59/64 | 23 → 59 |
| `recover` | 12,61 → 2,20 | 12,08 → 0,75 | 57/64 | 38 → 57 |
| `dropout` | 16,62 → 4,92 | 14,89 → 4,12 | 61/64 | 24 → 61 |
| `single` | 16,62 → 16,62 | 14,89 → 14,89 | 64/64 | 24 → 24 |
| `coincident` | 16,62 → 16,62 | 14,89 → 14,89 | 64/64 | 24 → 24 |
| `moved` | 0,43 → 0,43 | 0,75 → 0,75 | 64/64 | 64 → 64 |
| `outlier` | 16,62 → 16,62 | 14,89 → 0,75 | 7/64 | 24 → 7 |
| `oneBadFrame` | 2,99 → 2,99 | 0,75 → 0,75 | 63/64 | 63 → 63 |
| `duplicates` | 16,62 → 12,27 | 14,89 → 3,53 | 31/64 | 24 → 31 |
| `partial` | 16,62 → 16,62 | 14,89 → 4,17 | 13/64 | 24 → 13 |
| `reset` | 9,50 → 1,60 | 7,65 → 0,60 | 59/64 | 52 → 59 |
| `expired` | 18,53 → 18,53 | 17,02 → 17,02 | 116/116 | 24 → 24 |
| `yaw` | 0,43 → 0,43 | 7,83 → 0,75 | 13/64 | 64 → 13 |
| `movingTogether` | 0,43 → 17,95 | 0,75 → 17,33 | 64/64 | 64 → 21 |

Normal izleme ve tek referans denetimlerinde yeni bir kamera düzeltmesi üretilmedi. Yatay sapma, tek adımlı sıçrama, üç eksenli kayma ve geri dönüş senaryolarının her iki halinde kamera hatası 6 cm altında kaldı. Bu deneylerde düzeltilmiş 3B konum tek başına tüm karelerde güncel nesne tespiti sağlamadı. Belirsizlik durumlarında ölçümün bekletilmesi de sayıldı.

Referansların birlikte kaybolduğu 15 karede uygulanan ofset her iki dizide de 0,00 cm değişti. Referanslar süre aşımından sonra görünür olduğunda eski düzeltme verileriyle yeni bir düzeltme yapılmadı. Sıfırlama sonrası önceki düzeltme kaldırıldı. Her iki dizide de fazla işaret bulunan kare sayısı 0.

**Belirsizlik ve gerilemeler.** Giriş ve mağaza uyuşmadığında güncel ölçümler sınırlanabilir. Sabit çöp kutusu konumu diğer referanslarla çelişmeyen taze derinlik verisiyle doğrulandığında güncellenebilir. Gerçek mağaza hareketinde çöp kutusu 64/64 ve 64/64 karede güncellenebildi. Dönme hatası kontrolünde kamera ötelemesinde yanlış düzeltme uygulanmadı, ancak çöp kutusunun yalnız 8/64 ve 13/64 karede güncel ölçümü vardı. Üç referanstan biri gerçekten taşındığında da doğru güncel ölçümlerin kapsamı düştü. İki farklı türden ve birbirinden yeterince uzak referans gerekir. Bu politika aynı sınıftan referanslar güvenilir olsa bile düzeltmeyi erteleyebilir. Hatırlanan eski işaretin konumu güncel ölçümle karıştırılmamalıdır.

Her iki referans birlikte hareket ettiğinde gerçek kamera ötelemesi hatasız olmasına rağmen kamera RMSE geliştirme dizisinde 20,81 cm ve alternatif dizide 17,95 cm oldu. Bu durum sırasıyla 57 ve 51 karede kamera hatasını 5 cm’den fazla artırdı. Birden fazla referansın aynı anda değişmesi ya da yanlış algılanması, düzeltmenin hatalı uygulanmasına yol açabilir.
