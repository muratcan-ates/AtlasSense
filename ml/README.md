# AtlasSense Mobil 0.14 · Filtreli sokak

Mobil 0.14, [Mobil 0.13’ün](v0.13.md) bulduğu işaretlerden bazılarını eleyen dört küçük sınıflandırıcı ekler. Amaç, yanlış işaretleri azaltırken işlem süresini kısa tutmaktır. Eleme doğru tespitleri de kaldırabilir. Bu yüzden filtre isteğe bağlıdır. Başlangıçta deneysel sokak modeli kapalıdır.

**Kullanım sınırı** · Çok sayıda gerçek nesne kaçıyor. Görüntüde veya radarda boşluk olması yoldan geçilebileceğini göstermez. Kapının açık veya erişilebilir olduğu, mağazanın adı ve fiziksel mesafeler bu modelden çıkarılamaz. Yürüyüş, yönlendirme ve engelden kaçınma için doğrulanmadı.

## Neler değişti?

- **Tek ağ** · 256 × 256 girişli MobileNetV3 Small tabanlı [ağırlıklar](../demo/street13-weights.mjs) aynı kaldı. ONNX ağı 698.681 bayt, yeni [katsayı dosyası](../demo/street14-filter.mjs) 974 bayt. Hesaplama cihazda yapılır.
- **Aynı tarama** · [Tam kare ve koni taraması](../demo/street13.mjs) hiç değişmedi. Tam kareden sonra fotoğrafta en fazla bir ek bölge taranır. Normal kamerada ilk işlem 500 ms’yi aşarsa bu adım atlanır. AR’de sadece tam kare işlenir.
- **Kutu başına bir karar** · [Tarayıcı](../demo/street14.mjs) ve [Python](street14_policy.py) aynı girdileri kullanır. Filtre bir kutuyu korur veya eler. Yeni kutu ekleyemez, bir tahminin konumunu, sınıfını ya da skorunu değiştiremez. Kesinlik değeri üretmez.
- **Zaman ve 3B konum** · Sonraki kamera karelerindeki tekrar kontrolü ayrıdır. [3B takip deneyi](../tests/xr-recovery.md) yapay derinlik ve hazır kutular kullanır. Aşağıdaki görsel algılama deneyleri 3B konum hatasını ölçmez.

## Eğitim ve doğrulama

[Filtrenin eğitimi](street14_fit.py) için önceki eğitim grubundaki 494 LVIS, 396 CMP ve 62 Türkiye fotoğrafı kullanıldı. Kaynakların piksel dosyası özetleri, etiketleri ve incelenen sınıfları denetlendi. Yeni 13 Türkiye fotoğrafı, önceki test fotoğrafları ve doğrulama grubu eğitime dahil edilmedi.

İki eğitim seçeneği denendi. Birinde 952 fotoğraf doğrudan kullanıldı. Diğerinde her fotoğrafın iki farklı yakınlaştırma ve pozlama değişikliğiyle üretilen görünümleri de eklendi. Böylece 2.856 görünüm elde edildi. Fotoğraflar yatay çevrilmedi. Bir kutunun en az %55’i görünür kalmalıydı. 0.13’ün yüksek skordan düşük skora sıralanmış tahminleri, henüz kullanılmamış aynı türdeki etiketlerle eşleştirildi. En yüksek kesişim / birleşim oranı (IoU) en az 0,50 olanlar olumlu örnek sayıldı. Sadece incelenen türler puanlandı. Bunlar 0.13’ün de eğitiminde gördüğü görüntüler olduğundan eğitim sayıları sahadaki başarıyı ölçmez.

[Seçim kaydı](street14-selection.json) her sınıfın doğrulama alternatiflerini saklar. Algılayıcı skoru tek başına bir adaydı. Diğer adaylar için L2 cezasının katsayısını 12 alarak lojistik regresyon uyguladık. Sabit terime ceza uygulanmadı. Özelliklerin standartlaştırılması son katsayılara katıldı. Sınıfa özgü doğrusal toplam eşiğe eşitse kutu tutulur.

| Tür | Seçilen eğitim | Girdi | Karar eşiği |
| --- | --- | --- | ---: |
| Trafik konisi | 2.856 görünüm | Kutu ve çevre sinyali | −0,5 |
| Çöp kutusu | 2.856 görünüm | Kutu | 1,0 |
| Mağaza bölgesi | 952 görünüm | Kutu | −0,2 |
| Dış giriş | 952 görünüm | Kutu ve çevre sinyali | −0,5 |

Kutu özellikleri algılayıcı skoru, logaritmik alan, genişliğin yüksekliğe oranının logaritması, bu değerin mutlak büyüklüğü ve %1 kenar sınırıdır. Çevre sinyali için 32 × 32 tam kare çıktısındaki aynı türün en yüksek iki hücre değeri, iç ortalama ve bir hücre kalınlığındaki dış şeritle ortalama farkı kullanılır. Çevre sinyali yalnızca tam kareden alınır. Tam karenin geçici sinyal dizisi 16 KiB tutar ve taramadan sonra temizlenir.

### Eşikler nasıl seçildi?

Ana doğrulama kümesi 117 LVIS ve 100 CMP fotoğrafından oluştu. Beş Türkiye doğrulama fotoğrafı ayrıca kullanıldı. Her türde ve o türün küçük alt grubunda 0.13’ün bulduğu etiketlerin en az %80’i, Türkiye doğrulamasında ise en az %66’sı korunmalıydı. Adaylar `4 × doğru − 3 × yanlış` ile sıralandı. Eşitlikte önce ana doğru sayısı, ardından Türkiye’de doğru eksi yanlış sayısı ve daha az özellik tercih edildi. Bunlar deney için seçilmiş ölçütlerdir. Aynı doğrulama karelerinde çeşitli eşikler ve yöntemler denendi. Bu kararlar test sonuçları açılmadan sabitlendi.

[Doğrulama ölçümü](street14-validation.json) seçilen ayarların sayılarıyla eşleşti. Küçük kutu için genişlik veya yükseklik ilgili görüntü boyutunun %8’inden kısa olmalıydı.

| Tür | 0.13 doğru / yanlış | 0.14 doğru / yanlış |
| --- | ---: | ---: |
| Koni | 22 / 15 | 19 / 8 |
| Çöp kutusu | 6 / 8 | 5 / 4 |
| Mağaza | 25 / 38 | 21 / 27 |
| Giriş | 23 / 8 | 23 / 7 |
| Ana doğrulama | 76 / 69 | 68 / 46 |
| Türkiye doğrulama | 3 / 3 | 3 / 3 |

## Ayrı tutulan fotoğraflar

Ana testte 132 LVIS ve 110 CMP fotoğrafı, 758 etiket var. 11 ve 8 fotoğraftan oluşan iki Türkiye grubu ile 7 ROD fotoğrafı da daha önce kullanılmıştı. [Yeni 13 Türkiye fotoğrafı](turkiye14.md) bu sürüm için bir yapay zekâ ajanı tarafından etiketlendi. Bu kutular bağımsız bir insan değerlendirici tarafından doğrulanmadı. Dokuz dükkân veya vitrin sahnesi ve dört kapı fotoğrafında 42 mağaza bölgesi ve 13 dış giriş kutusu bulunuyor. Beş kare eczane içeriyor. Bir işletmenin tabelası ve vitrini ayrı kutular olabilir. Bu yüzden mağaza bölgesi sayısı işletme sayısı değildir. Bu yeni grup, koni veya çöp kutusu başarısını ölçmez ve ülke genelini temsil etmez.

Her deneyde 0.13 önceki sayıları ve tarama bölgelerini tekrar üretmek zorundadır. Yeni 13 fotoğraf için ilk referans bu çalışmada ölçüldü. Her iki sürüm aynı kırpımı kullanır. Ayrıca her 0.14 çıktısının sırası, konumu ve skoruyla birlikte 0.13 çıktısının alt kümesi olduğu denetlenir. Her etikete en çok bir tahmin atanır. %95 aralıklar, her kaynak içindeki fotoğraf çiftlerini 5.000 kere yeniden örnekleyerek hesaplandı.

### Tarayıcı sonuçları

[Chromium raporu](street14-browser.json) iki modeli aynı fotoğrafta sırayla çalıştırır. 242 kareden 39’unda ek tarama yapıldı. Aşağıdaki son sütun, küçük etiketlerden kaçının bulunduğunu gösterir.

| Tür | Etiket | 0.13 doğru / yanlış / kaçan | 0.14 doğru / yanlış / kaçan | 0.13 → 0.14 küçüklerde doğru |
| --- | ---: | ---: | ---: | ---: |
| Koni | 225 | 31 / 33 / 194 | 24 / 23 / 201 | 27 → 20 / 213 |
| Çöp kutusu | 88 | 6 / 5 / 82 | 5 / 4 / 83 | 1 → 1 / 47 |
| Mağaza bölgesi | 318 | 33 / 52 / 285 | 26 / 40 / 292 | 8 → 5 / 238 |
| Giriş | 127 | 25 / 20 / 102 | 24 / 20 / 103 | 11 → 10 / 85 |
| Toplam | 758 | 95 / 110 / 663 | 79 / 87 / 679 | 47 → 36 / 583 |

**Filtre 23 yanlış işaretle birlikte 16 doğru tespiti kaldırdı.** İşaretlerin doğru çıkma oranı %46,34’ten %47,59’a çıktı. Etiketlerin bulunma oranı %12,53’ten %10,42’ye düştü. 213 küçük koniden 20’si bulundu. Küçük konilerde doğrulama grubundaki koruma oranı ana teste taşınmadı. Ana testte 0.14 eksi 0.13 farkının %95 aralığı doğru tespitler için −26 ile −8, yanlış işaretler için −34 ile −13 oldu.

| Grup | Fotoğraf | Etiket | 0.13 doğru / yanlış / kaçan | 0.14 doğru / yanlış / kaçan |
| --- | ---: | ---: | ---: | ---: |
| Türkiye, önceki test | 11 | 45 | 10 / 15 / 35 | 10 / 10 / 35 |
| Türkiye, önceki ek grup | 8 | 68 | 2 / 6 / 66 | 2 / 4 / 66 |
| Türkiye, yeni test | 13 | 55 | 8 / 7 / 47 | 8 / 5 / 47 |
| ROD, koni | 7 | 7 | 5 / 1 / 2 | 5 / 1 / 2 |

Yeni Türkiye grubunda iki sürüm de 42 mağaza bölgesinin 5’ini, 13 girişin 3’ünü buldu. Filtre iki yanlış mağaza işaretini kaldırdı. Yeni gruptaki 12 küçük etiketin hiçbiri bulunmadı. Türkiye’nin üç grubunda toplam 32 fotoğrafın 168 etiketinden 20’si bulundu. Yanlış işaret sayısı 28’den 19’a düştü. Bu gruplar aynı dağılımdan rastgele seçilmedi.

### Çalışma süresi

Chromium 158.0.8127.0 üzerinde ONNX Runtime Web 1.23.2 ve WASM CPU kullanıldı. 640 piksellik çizim yüzeyinde fotoğraf tarama süresi ölçüldü. Model yüklemesi ve görüntü çözme süresi dahil edilmedi. 12 fotoğrafta bir tarayıcı yenilendi. Her fotoğrafta sıra ters çevrildi, her grubun ilk çifti süre hesabından çıkarıldı. Yeniden denenen grup sayısı 0 oldu.

| Ölçüm | Mobil 0.13 | Mobil 0.14 |
| --- | ---: | ---: |
| Ortanca | 100 ms | 94,5 ms |
| 90. yüzdelik | 183,3 ms | 211,3 ms |

0.14, 221 çiftin 105’inde daha kısa sürdü. Ortanca düştü, yavaş örnekleri yansıtan 90. yüzdelik yükseldi. Paylaşımlı masaüstünde yapılan tek çalışmadan hız artışı sonucu çıkarılamaz. Telefon, gerçek kamera, temel nesne modeli, derinlik ve AR süreleri bu ölçüme dahil değildir.

### Python sonuçları

[Python raporunda](street14-test.json) görüntüler Pillow ile boyutlandırıldı. Tarayıcı ve Python piksel işleme adımları farklıdır. İki çalışma kendi içinde karşılaştırılmalıdır. 37 ana test fotoğrafında ek tarama yapıldı.

| Tür | Etiket | 0.13 doğru / yanlış / kaçan | 0.14 doğru / yanlış / kaçan | 0.13 → 0.14 küçüklerde doğru |
| --- | ---: | ---: | ---: | ---: |
| Koni | 225 | 26 / 38 / 199 | 22 / 28 / 203 | 21 → 17 / 213 |
| Çöp kutusu | 88 | 5 / 5 / 83 | 3 / 3 / 85 | 2 → 1 / 47 |
| Mağaza bölgesi | 318 | 33 / 51 / 285 | 26 / 42 / 292 | 7 → 5 / 238 |
| Giriş | 127 | 24 / 20 / 103 | 24 / 20 / 103 | 9 → 9 / 85 |
| Toplam | 758 | 88 / 114 / 670 | 75 / 93 / 683 | 39 → 32 / 583 |

Ana testte 0.14 eksi 0.13 farkının %95 aralığı doğru tespitler için −21 ile −6, yanlış işaretler için −30 ile −13 oldu.

| Grup | Fotoğraf | Etiket | 0.13 doğru / yanlış / kaçan | 0.14 doğru / yanlış / kaçan |
| --- | ---: | ---: | ---: | ---: |
| Türkiye, önceki test | 11 | 45 | 8 / 15 / 37 | 8 / 12 / 37 |
| Türkiye, önceki ek grup | 8 | 68 | 2 / 4 / 66 | 2 / 3 / 66 |
| Türkiye, yeni test | 13 | 55 | 8 / 6 / 47 | 8 / 5 / 47 |
| ROD, koni | 7 | 7 | 5 / 1 / 2 | 5 / 1 / 2 |

## Hareket deneyi

[0.13](street13-sequences.json) ve [0.14](street14-sequences.json) için aynı 268 fotoğrafın beşer görünümüyle 1.340 kare üretildi. Yeni 13 fotoğraf bu deneyin dışında tutuldu. Fotoğraflar kaydırılıp yakınlaştırıldı. 500 ms aralıklı kareler tarayıcıdaki tekrar denetiminden geçirildi. Mağaza tekrarı ve isteğe bağlı zayıf küçük engel doğrulaması açıktı. Bu deneyde gerçek video, canlı süre sınırı, AR veya derinlik yoktur.

Tablo ana testteki her etiketi beş karede en fazla bir kez sayar. Önce ve sonra sütunları aynı modelin tekrar denetiminden önceki ve sonraki durumudur. Son sütun aynı nesneyi birden çok karede sayabilir.

| Model | Tür | Etiket | Önce bulunan | Sonra bulunan | Sonra tüm karelerde doğru / yanlış |
| --- | --- | ---: | ---: | ---: | ---: |
| 0.13 | Koni | 225 | 56 | 52 | 139 / 135 |
| 0.13 | Çöp kutusu | 88 | 10 | 10 | 22 / 29 |
| 0.13 | Mağaza bölgesi | 318 | 52 | 39 | 104 / 139 |
| 0.13 | Giriş | 127 | 36 | 36 | 117 / 75 |
| 0.14 | Koni | 225 | 48 | 47 | 124 / 108 |
| 0.14 | Çöp kutusu | 88 | 8 | 8 | 16 / 20 |
| 0.14 | Mağaza bölgesi | 318 | 47 | 36 | 93 / 109 |
| 0.14 | Giriş | 127 | 36 | 36 | 117 / 75 |

Örneğin 0.14 ile en az bir karede görülen 47 mağaza bölgesinin 36’sı tekrar denetiminden geçti. Hareketli görüntüde bir nesnenin kısa süre görünmesi, tanınsa bile haritada görünmesine yetmeyebilir.

## Kendi fotoğraflarınla karşılaştırma

Uygulamada **Kamera ve fotoğraf → Fotoğrafı etiketle** altında elle etiketleri ekle. Kontrol ettiğin türleri işaretle. **Mobil 0.14 ve Mobil 0.13** seçip **İki mobil modeli karşılaştır** düğmesini kullan. Bu fotoğrafta hangi kutuların elendiğini incele. Sonuçlar otomatik olarak haritaya gitmez.

[Birden fazla fotoğrafla yerel ölçüm](field-set.md) için `python ml/field_eval.py ml/work/field/data.jsonl --street14` komutu aynı taramayı iki sürüme uygular. Bu komut eğitim yapmaz. Fotoğraf, etiket ve görüntüdeki kişilerin mahremiyetiyle ilgili sınırları okumadan veri toplama.

## Yeniden üretim

[Önceki verileri ve ortamı](v0.10.md#yeniden-üretim) hazırlayın. Tarayıcı testi için [yerel ONNX Runtime Web ve Chromium](../tests/README.md), hareket deneyi için Node.js gerekiyor. Komutlar depo kökünde Bash ile çalışır. Yeni görüntülerin ilk indirmesinden sonra deneyler çevrimdışı tekrarlanabilir. Wikimedia Commons bir dosyayı değiştirirse indirme komutu durur.

```bash
python ml/turkiye14.py ml/data/turkiye14 --download
main=(--objects ml/data/objects/data.jsonl --facades ml/data/facades/data.jsonl --turkiye ml/data/turkiye/data.jsonl)
extra=(--cones ml/data/cones/data.jsonl --external ml/data/turkiye/external.jsonl)
tr14=(--extra ml/data/turkiye14/external14.jsonl)
export PYTHONPATH="$PWD/ml${PYTHONPATH:+:$PYTHONPATH}"
ORT=ml/work/js/node_modules/onnxruntime-web/dist

python ml/street14_eval.py --validation "${main[@]}" --output ml/work/street14-validation.json
python ml/street14_eval.py "${main[@]}" "${extra[@]}" "${tr14[@]}" --output ml/work/street14-test.json
python tests/street14_browser.py "${main[@]}" "${extra[@]}" "${tr14[@]}" --ort "$ORT" --output ml/work/street14-browser.json
python tests/adaptive_sequences.py --street14 "${main[@]}" "${extra[@]}" --output ml/work/street14-sequences.json
```

Yayımlanan katsayılarla ölçüm yapmak için eğitim gerekmez. Filtreyi yeniden eğitmek isterseniz aynı terminalde aşağıdaki komutları kullanın. Farklı işlemci ve kütüphaneler sayısal farklılıklara yol açabilir.

```bash
python ml/street14_fit.py "${main[@]}" --module ml/work/street14-filter.mjs --output ml/work/street14-selection.json
cmp demo/street14-filter.mjs ml/work/street14-filter.mjs
```

## Lisans ve atıf

Kaynak kodu [MIT](../LICENSE) lisanslıdır. AtlasSense’in eğittiği [katsayılar](../demo/street14-filter.mjs) ve [0.13 algılama katmanı](../demo/street13-weights.mjs) [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/) ile sunulur. Atıfta AtlasSense, Muratcan Ateş, [proje](https://github.com/muratcan-ates/AtlasSense), bu kart, [önceki atıflar](v0.13.md#lisans-ve-atıf) ve [TorchVision lisansı](torchvision-LICENSE) korunmalıdır. Yeni [fotoğraf listesi ve atıfları](turkiye14.md) ayrı tutulur. Fotoğraflar depoya veya uygulamaya dahil edilmez.
