# AR konum takibi · Mobil 0.14

**Bu deney yapay konumlar, hazır kutular ve yapay derinlik kullanır.** Telefon hassasiyetini, nesne tanıma oranını veya yürüyüş güvenliğini ölçmez. Önceki ve yeni takip kodu aynı ölçümleri işler. Her dizide sanal kamera 120 kare boyunca her 250 ms’de bir yer değiştirir, döner ve eğilir.

## Ne değişti?

- **Yakın iki nesne** · Bir işaretin eşleştirme alanında aynı türden ikinci bir gözlem kalırsa yeni işaret açılmadan önce ayrım iki ardışık ölçümde sınanır. Asıl nesne kendi işaretinin açık ara en yakın eşleşmesi olmalıdır. İkinci gözlemin kutusu aynı türün diğer kutularıyla kesişmemeli, 3B konumlar arasında en az 25 cm olmalı ve kameradan bakış yönleri en az 4° ayrılmalıdır. İkinci gözlem iki ölçümde 10 cm içinde kalmalıdır. Tek işarete iki eşit aday veya birden fazla eski işarete eşleşebilen bir aday varsa ayrım yapılmaz.
- **Kısa kesinti** · Giriş ve benzeri sabit adaylar ile koni, çöp kutusu ve bariyer için son 1,5 saniyede tutarlılık sağlandıysa eski gösterim konumu korunabilir. Yeni ölçüm hem son ham konuma hem de gösterilen konuma en fazla 10 cm uzak olmalıdır. İşaretin numarası korunur. Eski onay düğmesi geçersiz olur. Onay için iki yeni tutarlı ölçüm gerekir. Mağazaların kendi ardışık gözlem kontrolü devam eder. Bu kurallar insanları kalıcı olarak izlemek için kullanılmaz.
- **Geciken görüntü** · Kamera görüntüsü alınamayan bir kareyle aynı anda veya daha önce kaydedilmiş sonuçlar geri dönse bile işlenmez. Daha yeni bir görüntü hemen denenebilir. Takip oturumu sıfırlanırsa işaretler ve bekleyen eşleştirmeler temizlenir.

## Sonuçlar

[Ölçüm betiği](xr_recovery.mjs) ve [sayılar](xr-recovery.json) yeni kodu [0.13 sürümüyle](https://github.com/muratcan-ates/AtlasSense/commit/4e8f380b74fcab89bd4286bff7c2b083c918b0f7) karşılaştırır.

| Deney | Ölçüt | 0.13 | 0.14 |
| --- | --- | ---: | ---: |
| Giriş, 10 tek karelik kesinti | Güncellenen kare | 110 / 120 | 110 / 120 |
| Aynı giriş | Gösterilen noktanın gerçek konuma göre hatası, RMSE | 2,62 cm | 1,20 cm |
| Aynı giriş | Ardışık karelerde konum değişimi, RMS | 2,19 cm | 0 cm |
| Aynı giriş | Kesintiden hemen sonra erken onay | 0 / 10 | 0 / 10 |
| 36 cm aralıklı iki koni | İki koniyi de güncelleyen kare | 0 / 108 | 107 / 108 |
| 10 ayrı tek karelik yanlış koni | Fazladan işaret gösterilen kare | 0 / 120 | 0 / 120 |

İlk dizide her 12 karede bir tespit çıkarıldı. İlk dönüşte derinliğe ayrıca 4,2 cm hata eklendi. Konum hatası hesaplanırken son görülen konumun gösterildiği kareler de sayıldı. Bu örnekte ilk sabit noktanın 1,20 cm hatası sürdü. Titremenin sıfır çıkması doğru konumun kesin olarak bulunduğu anlamına gelmez.

İkinci dizide ilk 12 karede yalnız bir koni bulunur. Kalan 108 karede iki kutunun geliş sırası her karede değişir. Her gerçek koninin 15 cm yakınında o karede güncellenmiş bir işaret aranır. Yeni sürüm ikinci koniyi bir kare bekletti. Üçüncü dizide ikinci kutu her 12 karede yalnız bir kez görünür. İki karede aynı yanlış kutu ve tutarlı arka plan derinliği oluşursa fazladan işaret çıkabilir. Kutular örtüştüğünde veya iki nesne birbirine çok yakın olduğunda gerçek ikinci nesne kaçabilir. Kesinti sonrası küçük bir gerçek yer değişikliği kısa süre görünmeyebilir.

## İki kareye yayılan yanlış işaret

Tek bir hatalı koni kutusu 7. ve 8. karede aynı konumda yinelendi. İki tutarlı ölçümden sonra gerçek bir komşu ile aynı kanıt oluştu. 0.13 bu deneyde ikinci işareti hiç açmadı. 0.14’ün geliştirme sırasında denenen ilk halinde bu yanlış işaret geçmiş konumu dahil 32 karede kaldı. Bu deneyi gördükten sonra, son sürümde yeni ayrılan bir koni için üçüncü uyumlu ölçüme kadar konumun sonraki karelere taşınmasını kapattık. Ölçüm kesildiğinde veya 1,2 saniyeyi aştığında bu geçici işaret silinir. Mağazalarda ayrıca ardışık gözlem denetimi vardır.

Son sürümde yanlış işaret **1 / 120 karede** göründü, takip eden ilk boş gözlemde kayboldu. Daha uzun yanlış tespitler hâlâ iz bırakabilir. İşaret numarası oturum içinde tekrar kullanılabilir.

## Kamera uzaklığı ve dar kutular

Sanal koni merkezleri arası 36 cm olarak kaldı. Uzaklık arttıkça kutu boyutları ters orantılı küçültüldü. 120 karenin ilk 12’sinde yalnızca bir koni bulunuyor. Tablodaki koni sütunları, kalan 108 karenin kaçında her iki koninin de ayrı ve güncel bir konumu olduğunu gösteriyor.

| Başlangıç düzleminden uzaklık | 0.13 ek okumayla | 0.14 yalnız ana ızgara | 0.14 ek okumayla | Derinlik alınamayan kare / 120 |
| --- | ---: | ---: | ---: | ---: |
| 1,8 m | 0 | 107 | 107 | 0 |
| 2,6 m | 0 | 107 | 107 | 0 |
| 3,5 m | 0 | 27 | 106 | 0 |
| 4,5 m | 0 | 0 | 106 | 0 |
| 5,0 m | 0 | 0 | 49 | 54 |
| 5,5 m | 0 | 0 | 0 | 120 |

Görüntü hareket ettiğinde dar bir kutuya 48 × 48 ızgaranın üç hücresi bazen sığar, bazen sığmaz. Önceki yöntem yalnız sığmadığı anda sonraki kare için daha sık örnekleme istiyordu. Bu sürüm, henüz ölçülemeyen kutulara öncelik verir. Yer kalırsa genişliği veya yüksekliği üç hücreden küçük kutular için de bir sonraki karede ölçüm ister. Toplam en fazla dört adet 11 × 11 bölge okunur. Kullanılan bütün derinlikler güncel kareye aittir. Ana ızgarada ölçümün yapılabildiği bir bölgede hatalı derinliğin yerine ek bölgelerden değer seçilmez.

Bu diziler geliştirmede kullanıldı. 3,5 m deneyinde 0.14’ün dar kutu düzenlemesi öncesindeki ek okuma mantığı 60, son hali 106 karede iki koniyi birlikte güncelledi. 4,5 m’de daha çok kare güncellenmesi, sistemin genel olarak uzak nesnelerde daha iyi çalıştığını göstermez. Örnekleme konumu ve hareket yolu sonuçları etkiler. Okumalar 5 m’nin üzerinde reddedilir. Kamera öne ve arkaya kaydığı için 5,0 m dizisinde bazı kareler bu sınırın dışında kalır. Yapay sensör iki ayrı derinlik bölgesi verir. Gerçek kamera, çevredeki nesneler, sensör gürültüsü ve tespit hataları farklı sonuçlar verebilir.

## Yeniden çalıştırma

Depo kökünde Node.js ve Git ile çalıştırın. İlk komutlar karşılaştırma için 0.13 kaynaklarını geçici bir dizine açar. Deney için fiziksel kamera ve model indirmesi gerekmez.

```bash
base=$(mktemp -d)
git archive 4e8f380b74fcab89bd4286bff7c2b083c918b0f7 demo | tar -xf - -C "$base"
node tests/xr_recovery.mjs "$base/demo"
node tests/xr_stability.mjs "$base/demo"
node --test demo/semantic-map.test.mjs demo/live-pipeline.test.mjs
```

[Önceki 100 karelik deney](xr_stability.mjs) tekrarlandığında ek hatalı dizide giriş ve koni için ortalama karesel hatanın karekökü 3,26 cm’den 2,27 cm’ye, ardışık kareler arası konum değişiminin kareli ortalamasının karekökü 2,46 cm’den 0,58 cm’ye düştü. İki sürümde de 88 karede güncelleme yapıldı. [Eski sonuç dosyası](xr-stability.json) kendi dönemindeki karşılaştırmayı saklar.
