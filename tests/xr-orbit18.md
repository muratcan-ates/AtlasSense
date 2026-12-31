# WebXR 0.18 · Koniyi farklı açılardan izleme

Telefon sabit bir koninin karşı tarafına geçtiğinde derinlik sensörü koninin başka bir yüzünü ölçer. Bu değişimin haritadaki işareti ne kadar kaydırdığını anlamak için her açıdan aynı fiziksel noktayı, koninin yarı yüksekliğindeki eksen merkezini izliyoruz.

**Tüm görüntü kutuları, koniler, pozlar ve derinlikler yapaydır.** [Betik](xr_orbit18.mjs) aynı gözlemleri [0.17](https://github.com/muratcan-ates/AtlasSense/commit/35605dec3a852b281f6cf57a5f464ade77706a64) ve 0.18 sürümlerinin gerçek `SemanticMap` koduyla işler. Renk, görünüm, özel kimlik ve doğru konum bilgisi izleyiciye verilmez. Bu karşılaştırma geometrik takibi sınar. Nesne algılama başarısı, telefondaki konum hassasiyeti veya güvenli geçiş hakkında sonuç vermez.

## Yeniden çalıştırma

Depo kökünde Node.js ile ağ bağlantısı veya ekran gerektirmeden çalışır. Geçmiş sürümün kaynakları da yerel Git geçmişinde varsa Bash ile iki sürümü yan yana çalıştırabilirsiniz. Betik belirtilen klasörden JavaScript modülü yükler. Yalnızca güvendiğiniz kaynakları kullanın.

```bash
base=$(mktemp -d)
git archive 35605dec3a852b281f6cf57a5f464ade77706a64 demo | tar -x -C "$base"
node tests/xr_orbit18.mjs "$base/demo"
node tests/xr_orbit18.mjs "$base/demo" --holdout
```

Yalnız mevcut sürüm için `node tests/xr_orbit18.mjs` ve `node tests/xr_orbit18.mjs --holdout` yeterlidir.

## Kamera ve derinlik

- Her dizide 11 sahne ve sahne başına 96 kare olmak üzere toplam 1.056 kare vardır. Kare aralığı 250 ms, işleme gecikmesi 30 ms’dir. Her sahne ayrı ve boş bir haritayla başlar.
- Geliştirme dizisinde telefon 2,35 m yarıçapla, 1,25 m yüksekte döner. İkinci dizide yatay hareket ters yönde ve 17°’den başlar. Yarıçap 2,77 ± 0,18 m, yükseklik 1,38 ± 0,045 m olur. Sabit kamera ve yerinde dönüşte yarıçap ve yükseklik değişmez. İkinci dizide gürültü dalgalarının fazı, hızı ve olay zamanları da değişir. İki dizi aynı üreteci kullandığından bağımsız saha örnekleri sayılamaz.
- Koni kesik bir dairesel konidir. Taban çapı 32 cm, tepe çapı 4 cm, yükseklik 56 cm’dir. Büyük koni için bunlar sırasıyla 40, 6 ve 75 cm’dir. Kutu eksen ortasına yerleştirilir. Görünür genişlik ve yükseklik, taban çapı ve fiziksel yükseklikten perspektifle yaklaşık olarak hesaplanır. Tam bir siluet veya piksel görüntüsü üretilmez.
- Derinlik için koni ekseninin ortasından kameraya uzanan doğruyla koni yan yüzeyinin kesişimi bulunur. Kameranın bu noktadan yatay uzaklığı `d`, düşey farkı `y`, koninin taban ve tepe çapları `B` ve `T`, yüksekliği `H` olsun. Yüzeyin eksenden kameraya doğru yol üzerinde bulunduğu oran `f = ((B + T) / 4) / (d + y × (B − T) / (2 × H))` olur. Eksen ortasının kamera doğrultusundaki derinliği `Z` ise ön yüzün derinliği `Z × (1 − f)` olur.
- Sensör alanında her koni için bu tek eksenel derinlik kullanılır. İki koni aynı anda görüldüğünde alan, görüntüdeki merkezlerin yatay orta noktasından ayrılır. Örtülme sırasında arkadaki koninin kutusu ve derinlik bölgesi kaldırılır. Bu yaklaşım gerçek sensörün kenarlardaki hatalarını, yüzey ayrıntılarını veya birbirine karışan pikselleri kapsamaz.
- Kayıtlı yatay kamera konumu en fazla 8 mm, bakış açıları 0,16° ve 0,12°, derinlik 12 mm, kutu merkezi her eksende kare boyunun %0,2’si kadar sapar. Hatalar belirlenimlidir. İki koninin skor sırası her karede tersine çevrilir.

## Sahneler

| Deney | Koşul |
| --- | --- |
| `still` | Telefon sabit, yüzey derinliği ölçülür. |
| `turnOnly` | Telefon yer değiştirmeden en fazla 11° sağa ve sola döner. |
| `centerDepth` | Tam turda sensör ön yüz yerine doğrudan eksenin derinliğini verir. |
| `orbit` | Telefon normal koni etrafında bir tam tur atar. |
| `large` | Tam tur büyük koniyle tekrarlanır. |
| `gap` | Normal turda 18 kare boyunca kutu verilmez. |
| `oppositeGap` | Büyük koni etrafında açısal hız 1,7 katına çıkar. 27 karelik kesintiden sonraki ilk kutu karşı yönden gelir. |
| `reverse` | Telefon neredeyse bir tam tur atar ve aynı yoldan geri döner. |
| `pair` | 58 cm aralıklı iki koninin görüntüdeki sırası değişir. |
| `closePair` | Aynı deney 40 cm aralıkla yapılır. |
| `move` | Tek koni bir anda yatay eksende 40 cm taşınır. |

İki koninin görüntüdeki yatay merkez farkı kutu genişlikleri toplamının %40’ından küçükken arkadaki koniye ait gözlem verilmez. Gözlem kesintilerinde kamera pozu ölçülmeye devam eder. Burada oturum sıfırlaması veya sekiz saniyeyi aşan kayıp yoktur.

## Ölçütler

- **Eşleşme** için işaretle gerçek eksen ortası arasındaki 3B uzaklık en fazla 15 cm olmalıdır. En yakın iki hedefin arası 40 cm olduğu için bir işaret iki hedefe atanamaz. Yalnızca yeni ölçümle güncellenen ve eşleşen işaretler doğru güncelleme sayılır. Bir koni görülmediğinde son bilinen konumunun korunması ayrıca sayılır.
- **Fazla işaret** gerçek koni sayısından fazla işaret bulunan kareyi ifade eder. **Eksik hedef** en az bir koninin eşleşmediği karedir. Her iki koni için de kutu verilen karelerde ikisinin de güncel olduğu kareler ayrıca sayılır. Eski bir numaranın farklı bir koniye atanması ve aynı koninin numara değiştirmesi ayrı ayrı denetlenir.
- **İlk karede dönüş** koninin kesintiden sonra sunulan ilk kutusunun daha önce eşleştiği numarayla ve geçerli bir güncel konumla eşleşmesidir. Aynı numarayla görünmek tek başına kalıcı fiziksel kimliği kanıtlamaz.
- **Konum hatası** ilk karede hedefe eşleşen harita numarasının doğru eksen noktasına 3B uzaklığının kareli ortalamasının kareköküdür (RMSE). Son bilinen konumlar ve 15 cm sınırını aşan konumlar da dahildir. **Adım** aynı numaranın ardışık iki karedeki 3B konum farkının aynı yöntemle hesaplanan büyüklüğüdür. Hedefin gerçekten yer değiştirdiği geçiş bu son hesaba girmez. Sonraki gecikmeli düzeltmenin etkisi hesaba girer. İki değer de santimetre cinsindendir.

## Ölçümler

Ham sayılar [geliştirme dizisi](xr-orbit18.json) ve [ikinci dizi](xr-orbit18-holdout.json) dosyalarında bulunur. İkinci dizi geometrik takip kuralları sabitlendikten sonra çalıştırıldı. Satırlardaki kareler birbirine bağlıdır. Bir kutu eksik olduğunda doğru bir son konum tutulabilir, ancak o konum güncel ölçüm sayılmaz.

| Ölçüm | Geliştirme 0.17 | Geliştirme 0.18 | İkinci dizi 0.17 | İkinci dizi 0.18 |
| --- | ---: | ---: | ---: | ---: |
| Doğru güncelleme / sunulan kutu | 1.131 / 1.133 | 1.132 / 1.133 | 1.132 / 1.133 | 1.132 / 1.133 |
| İki koni de güncel / ikisi de sunulan kare | 122 / 122 | 122 / 122 | 122 / 122 | 122 / 122 |
| İlk karede aynı numarayla eşleşme / yeniden görünme | 5 / 6 | 6 / 6 | 6 / 6 | 6 / 6 |
| Doğru son konum / koninin gözlenmediği kare | 115 / 115 | 115 / 115 | 115 / 115 | 115 / 115 |
| Fazladan işaret bulunan kare | 0 | 0 | 0 | 0 |
| Eksik hedef bulunan kare | 1 | 1 | 1 | 1 |
| Bir koninin numara değiştirmesi | 0 | 0 | 0 | 0 |
| Bir numaranın başka bir koniye geçmesi | 0 | 0 | 0 | 0 |

Aşağıdaki okların solunda 0.17, sağında 0.18 bulunur. Son sütun 0.18’de eksen tahminiyle konum verilen yeni gözlem sayısıdır.

### Geliştirme dizisi

| Sahne | Konum hatası (cm) | Adım (cm) | Doğru güncelleme | Sunulan kutu | Eksen tahmini |
| --- | ---: | ---: | ---: | ---: | ---: |
| `still` | 8,94 → 8,94 | 0 → 0 | 96 → 96 | 96 | 0 |
| `turnOnly` | 8,94 → 8,94 | 0 → 0 | 96 → 96 | 96 | 0 |
| `centerDepth` | 1,46 → 1,46 | 0 → 0 | 96 → 96 | 96 | 0 |
| `orbit` | 8,92 → 2,66 | 1,52 → 0,75 | 96 → 96 | 96 | 88 |
| `large` | 11,32 → 3,35 | 1,82 → 1,01 | 96 → 96 | 96 | 88 |
| `gap` | 8,97 → 2,66 | 1,82 → 0,75 | 78 → 78 | 78 | 70 |
| `oppositeGap` | 11,43 → 3,02 | 2,88 → 1,07 | 68 → 69 | 69 | 63 |
| `reverse` | 8,87 → 1,89 | 2,24 → 0,73 | 96 → 96 | 96 | 92 |
| `pair` | 8,53 → 2,72 | 1,65 → 0,74 | 164 → 164 | 164 | 147 |
| `closePair` | 8,51 → 2,63 | 1,73 → 0,72 | 150 → 150 | 150 | 134 |
| `move` | 9,36 → 5,38 | 3,7 → 4,24 | 95 → 95 | 96 | 79 |

### İkinci dizi

| Sahne | Konum hatası (cm) | Adım (cm) | Doğru güncelleme | Sunulan kutu | Eksen tahmini |
| --- | ---: | ---: | ---: | ---: | ---: |
| `still` | 8,19 → 8,19 | 0 → 0 | 96 → 96 | 96 | 0 |
| `turnOnly` | 8,14 → 8,14 | 0 → 0 | 96 → 96 | 96 | 0 |
| `centerDepth` | 1,6 → 1,6 | 0 → 0 | 96 → 96 | 96 | 0 |
| `orbit` | 8,75 → 2,47 | 1,49 → 1,02 | 96 → 96 | 96 | 88 |
| `large` | 10,93 → 3,24 | 1,86 → 1,45 | 96 → 96 | 96 | 88 |
| `gap` | 8,88 → 2,52 | 1,82 → 1,05 | 78 → 78 | 78 | 70 |
| `oppositeGap` | 10,99 → 2,86 | 2,91 → 1,49 | 69 → 69 | 69 | 63 |
| `reverse` | 8,71 → 1,73 | 2,1 → 1,03 | 96 → 96 | 96 | 92 |
| `pair` | 8,89 → 2,68 | 1,73 → 1,13 | 164 → 164 | 164 | 148 |
| `closePair` | 8,91 → 2,71 | 1,87 → 1,15 | 150 → 150 | 150 | 134 |
| `move` | 9,6 → 5,34 | 4,58 → 4,38 | 95 → 95 | 96 | 79 |

### Sonuçları yorumlama

- İkinci dizide telefon normal koninin çevresinde dönerken konum hatası 8,75 cm’den 2,47 cm’ye düştü. Kamera sabitken veya yerinde dönerken iki sürüm aynı sonucu verdi. Bu koşullarda koninin farklı yüzleri görülemediği için yeni sürüm eksen tahmini yapmadı.
- Büyük koni 27 kare boyunca gözlenmeyip karşı yönden yeniden göründüğünde ikinci dizide iki sürüm de ilk karede aynı numarayı güncelledi. Yalnız bu dönüş karesindeki hata 9,68 cm’den 1,18 cm’ye düştü. Tablodaki 10,99 ve 2,86 cm ise aynı deneydeki 96 karenin tamamını kapsar.
- İki koninin de kutusu geldiğinde iki sürüm de tüm karelerde ikisini ayrı tuttu. İkinci dizideki altı yeniden görünme olayında numara korunmuştu. Bu koşullarda v0.18’in kazanımı konum hatasındadır. Görünüm bilgisinin iki koniyi ayırt etme yeteneği bu deneyden çıkarılamaz.
- Koni gerçekten 40 cm taşındığında iki sürüm de bir kare boyunca eski konumu hatırladı. Düzeltme bir sonraki ölçümde geldi. Bu gecikme geliştirme dizisinde adım değerinin 3,70 cm’den 4,24 cm’ye yükselmesine katkıda bulundu. Bir koninin aniden hareket etmesiyle ölçüm hatasını tek karede güvenilir biçimde ayırt etmek hâlâ mümkün olmayabilir.

## Merkez tahmini ve konum değişikliği

[Hesaplama](../demo/cone-view.mjs) yalnızca geçerli derinliği olan konilere uygulanır. Ölçülen 3B yüzey noktası `p`, kameraya doğru yatay uzunluğu bire eşit doğrultu `s`, ortak merkez `c`, gözlenen yatay yarıçap `r` olsun. Yaklaşık ilişki `p = c + r × s` biçimindedir. Görüşlerin ortalamaları çıkarılır. Kalan konum ve doğrultu farklarının skaler çarpımları toplanır ve doğrultu farklarının kare normları toplamına bölünür. Bu değer `r` tahminidir. Merkez, ortalama ölçümden `r × ortalama doğrultu` çıkarılarak bulunur. Bu yöntem koninin tam geometrisini veya zemine değdiği noktayı çıkarmaz.

- En fazla on görüş kullanılır. Yeni görüşler önceki örneklerden en az 7° ayrılmalı, en az üç örnek bulunmalı ve toplam açısal açıklık en az 28° olmalıdır. Uygulama yüzeydeki ölçüm ile ilk merkez tahminini ayrı etiketler. Aynı yerde yalnız telefonu çevirmek yeterli değildir.
- Yarıçap 3,5–18,5 cm arasında ve her görüşün tahmini eninin %11–46’sı olmalıdır. Tek ölçümün modele uzaklığı 4,5 cm’yi, ölçümlerin kareli ortalamasının karekökü 2,5 cm’yi geçerse yeni merkez kabul edilmez. Kırpılmış veya yeterli boyutta olmayan kutular öğrenme için kullanılmaz.
- Bir merkezin tahmin ettiği yüzeyle yeni ölçüm arasında 6,5 cm’ye kadar fark varsa iz sürdürülebilir. Konum değişikliği şüphesinde iki uyumlu ölçüm beklenir. Aynı açıdan bakarken 4–6,5 cm aralığında kalıcı sapma varsa 1,5 saniyede gelen üç ardışık merkez önerisi 2 cm içinde uyuştuğunda öğrenilen yarıçapla merkez düzeltilir. Tek hatalı okumayı ayıklamak gerçek hareketin gösterimini de geciktirebilir. Uyumlu fakat hatalı derinlik kaymaları da düzeltmeyi etkileyebilir.
- Yakındaki bir işaretten ayrılarak ilk kez kendi numarasını alan koni, uygun iki görüş arasında en az 12° oluşana kadar **İkinci açı bekleniyor** etiketi taşır. Aynı yanlış konumun tekrar görülmesi hâlâ fazladan işaret üretebilir. Bu etiket ölçümün doğru olduğunu garanti etmez. [0.17’deki zorlayıcı komşu deneyi](xr-cones17.md) aynen korunmuştur.
- Geçici örnekler en fazla sekiz saniyelik geçmişten seçilir. Güncel ölçümler gelmeye devam ettikçe merkez tahmini korunabilir. Yeni tespit gelmediğinde son işaret en çok sekiz saniye saklanır. Harita sıfırlanınca bütün bilgiler gider. İlk konumu yeniden bulma ve telefon oturumları arasında kimlik eşleştirme yapılmaz.

## Gerçek video kutularında görünüm

[Görünüm kodu](../demo/cone-appearance.mjs) koni kutusunda boyanın renk tonunu, dört yatay bölgedeki açık şeritlerin oranını ve tabandaki koyu alan oranını altı tam sayı halinde özetler. [Eşleştirme kodu](../demo/semantic-map.mjs) renk yakınlığıyla yeni bir konum oluşturmaz. Önce geçerli derinlik, sınıf, konum ve bire bir eşleşme denetlenir.

İki veya daha fazla geometrik adayın uzaklığı en yakın adayınkinden 12 cm’den az farklıysa görünüm yardımcı olabilir. Seçilen adayın konum farkı en fazla 20 cm ve tüm yakın rakiplerin farkı en fazla 35 cm olmalıdır. Her adayın en az iki önceki görünümü gerekir. En fazla dört özetin en az ikisi yeni ölçümle benzer olmalı ve seçilen adayla belirgin bir çelişki olmamalıdır. Rakiplerin tüm özetleri belirgin biçimde farklı olmalıdır. Tek bir özellik eksikse veya iki taraf farklı eşleşme seçerse o belirsiz gözlem güncellenmez. Sayısal fark en fazla 0,20 ise benzer, en az 0,55 ise farklı kabul edilir. Bunlar olasılık değildir.

Canlı denemede en fazla 640 piksel kenarlı kamera tuvalinden uygun koni bölgeleri için tek bir geçici okuma yapılır. En az 8 × 16 piksel ve yeterli renk bilgisi gerekir. Koni başına en fazla 270 piksel örneklenir. Ham kopya temizlenir. Özetler işaretin kullanıcıya veya hafıza sarayına aktarılan verisinde bulunmaz. Görüntü alınamazsa geometrik kontrol sürer. İşleme süresi 1,2 saniyeyi aşan sonuçlar haritaya alınmaz.

### Ölçüm sonuçları

[Önceki altı gerçek videonun](../ml/video16.md) hem geliştirme hem test grubunu hazırlayın. Pillow ve Node.js kurulu ortamda depo kökünden `python tests/appearance18_smoke.py ml/data/video16` komutunu çalıştırın. [Betiğin](appearance18_smoke.py) [kaydedilen çıktısı](xr-appearance18.json) yalnız toplu sayıları içerir. Geliştirme ve testte gerçek RGB görüntülerdeki önceden etiketlenmiş kutular kullanıldı. Etiketleri yapay zekâ hazırladı. Bağımsız insan doğrulaması yapılmadı.

| Karşılaştırma | Tüm çiftler | Ölçülebilen | Benzer | Kararsız | Farklı |
| --- | ---: | ---: | ---: | ---: | ---: |
| Geliştirme · aynı koni, ardışık kareler | 55 | 48 | 28 | 16 | 4 |
| Geliştirme · farklı koniler, aynı kare | 28 | 14 | 4 | 2 | 8 |
| Test · aynı koni, ardışık kareler | 86 | 60 | 49 | 10 | 1 |
| Test · farklı koniler, aynı kare | 240 | 173 | 50 | 49 | 74 |

Geliştirme grubunda 59 kutunun 52’si, 46 karelik test grubunda 105 kutunun 83’ü özetlenebildi. Testte karşılaştırılabilir 173 farklı koni çiftinin 50’si benzer göründü. Aynı koninin karşılaştırılabilir 60 ardışık görünümünden biri farklı göründü. Kutuların başlangıç noktası, gölge, örtülme ve farklı konilerdeki aynı desen sonuçları değiştirebilir. Bu sayılar nesne tanıma başarısı veya uçtan uca 3B takip doğruluğu değildir. Videolarda cihazın gerçek kamera pozu veya metrik derinlik bulunmamaktadır.
