# AtlasSense Mobil 0.9

AtlasSense’in deneysel sokak modeli tek karede **trafik konisi, çöp kutusu, mağaza bölgesi ve bina girişi** arar. Canlı kamera, AR ve fotoğraf için ayarlarda **Deneysel sokak modelini de kullan** kutusunu açıp **AtlasSense Mobil 0.9** seçin. **Mobil modeli bu cihazda ölç** ile kamera izni vermeden süreyi ve etiketli yapay örnek üzerindeki hataları inceleyebilirsiniz. Aynı sahne 10 kez işlense de son tahminler yalnızca bir kez sayılır.

**Kullanım sınırı** · Ekranda işaret olmaması yolun açık olduğu anlamına gelmez. İşaretler yanlış sınıfta veya yanlış konumda olabilir. Uygulama bağımsız yönlendirme, engelden kaçınma veya güvenli geçiş kararı için kullanılmamalıdır. Ölçümler masaüstünde ve kayıtlı görüntülerle yapıldı. Fiziksel telefon ve saha doğrulaması yapılmadı.

## Gerçek görüntüler

**242 kare, 758 etiket** · Önceki Mobil modelin kesinliği %40,8, yakalama oranı %12,0. Bu sürümün kesinliği %54,2, yakalama oranı %15,4.

| Sınıf | Etiket | 0.8 doğru / yanlış / kaçan | 0.9 doğru / yanlış / kaçan | Yeni bulunan | Artık bulunamayan |
| --- | ---: | ---: | ---: | ---: | ---: |
| Trafik konisi | 225 | 18 / 21 / 207 | 22 / 8 / 203 | 11 | 7 |
| Çöp kutusu | 88 | 7 / 16 / 81 | 9 / 6 / 79 | 6 | 4 |
| Mağaza bölgesi | 318 | 38 / 73 / 280 | 52 / 69 / 266 | 28 | 14 |
| Bina girişi | 127 | 28 / 22 / 99 | 34 / 16 / 93 | 14 | 8 |
| Toplam | 758 | 91 / 132 / 667 | 117 / 99 / 641 | 59 | 33 |

213 küçük koniden önceki sürüm 14, yeni sürüm 18 tanesini buldu. Dört sınıfta iki sürümün de kaçırdığı 608 nesne var. Her iki sürümün bulduğu nesne sayısı 58.

Sahne farklılıklarına duyarlılığı göstermek için LVIS ve CMP içinden görüntüleri eşli olarak 5.000 kez yeniden örnekledik. 0.9 eksi 0.8 değişimi için %95 yüzdelik aralık doğru işaret sayısında 5 ile 48, yanlış işaret sayısında -61 ile -4 arasında. Bu aralıklar yalnız bu veri üzerindeki değişkenliği gösterir.

[Karşılaştırma verisi](distill-metrics.json) aynı 132 LVIS ve 110 CMP karesinde iki sürümün de ONNX dosyasını yeniden çalıştırır. Yalnızca ilgili sınıf için incelenmiş kareler sayılır. Skor sırasıyla, bir tahmin aynı sınıftaki en fazla bir kullanılmamış etikete bağlanabilir. Kesişim/birleşim en az 0,50 olmalıdır. Fazladan kutular ve hatalı konumlar yanlış işaret sayılır. Bir kenarı karenin ilgili boyutunun %8’inden kısa olan nesneler küçüktür. Kesinlik, modelin ürettiği işaretlerin ne kadarının doğru olduğunu gösterir. Yakalama oranı, görüntülerdeki etiketli nesnelerin ne kadarının bulunduğunu gösterir.

Aynı 242 kare önceki geliştirme turlarında da incelendi. Bu sonuçlar yeni bir bağımsız saha deneyi olarak yorumlanamaz. Bu turda model ve eşikler seçimden sonra donduruldu. Deney tek tam kareye aittir. Temel algılayıcı, yakın tarama, ardışık mağaza denetimi, derinlik, AR ve katman birleştirme bu karşılaştırmanın dışında kalır.

### Ek kontroller

| Gerçek ek küme | 0.8 | 0.9 |
| --- | ---: | ---: |
| Türkiye, 11 fotoğraf, 38 mağaza bölgesi | 7 doğru, 17 yanlış | 1 doğru, 5 yanlış |
| Türkiye, 7 giriş | 1 doğru, 1 yanlış | 0 doğru, 0 yanlış |
| ROD v4, 7 büyük koni | 4 doğru, 2 yanlış | 4 doğru, 3 yanlış |

**Türkiye örneklerinde gerileme var.** Yeni sürüm 38 mağaza bölgesinden yalnız birini buldu ve yedi girişin tümünü kaçırdı. Yanlış işaretler azalırken doğru işaretler de azaldı. Bu 11 fotoğraf farklı semtleri, ışık koşullarını ve çekim açılarını temsil etmeye yetmez.

Ayrı yapay testte Türkçe tabelalı 65 sahnede 416 doğru, 102 yanlış → 377 doğru, 67 yanlış. Diğer 116 yapay sahnede 144 doğru, 56 yanlış → 127 doğru, 74 yanlış. Aynı üreticiden başka görüntüler eğitimde de yer aldı. Yapay sonuçlar gerçek karelere eklenmedi.

[Ek görüntü deneyi](distill-stress.json) eğitim, model seçimi ve ana test dışında bırakılmış beş Türkiye ve üç ROD karesini kullanır. Üç koni fotoğrafı aynı çekim grubundandır. Her iki modele aynı 256 × 256 kaynak pikseller verilir. Modelin kendi giriş boyutuna ölçekleme daha sonra yapılır. Bulanıklaştırma (1,5 piksel yarıçap), parlaklık azaltma (0,35 kat) ve gürültü (standart sapma 12/255) ayrı ayrı uygulanır. Aynı sekiz fotoğrafın türevleri bağımsız gözlem sayılmaz. Burada çöp kutusu etiketi yoktur.

| Koşul, 27 etiket | 0.8 doğru / yanlış / kaçan | 0.9 doğru / yanlış / kaçan |
| --- | ---: | ---: |
| Kaynak | 2 / 4 / 25 | 3 / 1 / 24 |
| Bulanıklık | 1 / 1 / 26 | 1 / 1 / 26 |
| Düşük ışık | 1 / 5 / 26 | 1 / 1 / 26 |
| Gürültü | 2 / 3 / 25 | 0 / 1 / 27 |

## Tarayıcı ve hız

| Masaüstü Chromium 158.0.8127.0 | Mobil 0.8 | Mobil 0.9 |
| --- | ---: | ---: |
| Model girişi | 256 × 256 | 384 × 384 |
| ONNX verisi, bayt | 698681 | 698681 |
| Ortanca süre, 30 ölçüm | 34,05 ms | 40,9 ms |
| 90. yüzdelik | 109,3 ms | 79,8 ms |
| Tarayıcıda 242 kare, doğru / yanlış / kaçan | 95 / 124 / 663 | 112 / 103 / 646 |

[Süre deneyi](distill-speed.json) iki sürümü ayrı Chromium bağlamlarında çalıştırır. Küçük koni içeren ilk on LVIS test karesi kimlik sırasına göre alınır. Her iki sürüm birer ısınmadan sonra aynı kareleri üç tur işler. Önce çalıştırılan sürüm değiştirilir. Süreye görüntü kodunun çözülmesi, modelin indirilmesi veya oturumun açılması girmez. Paylaşımlı işlemci yükü süreleri etkiler. Bu değerler telefonun kamerasındaki kare hızı değildir.

[Tarayıcı doğruluğu](distill-browser.json) için görüntünün uzun kenarı kamera akışındaki gibi 640 piksele sınırlandırılır. Ardından iki model tarayıcıda kendi boyutlarına yeniden örnekler. WebAssembly ve görüntü ölçekleme farkları nedeniyle bu sayılar Python ölçümlerinden farklı olabilir. Görüntü cihazda işlenir. İlk açılışta yaklaşık 12 MB ONNX Runtime Web dosyası gerekebilir. Temel algılayıcı ve derinlik dosyalarının boyutları ayrıca [ana sayfada](../README.md) açıklanmıştır.

## Bilgi aktarımı

[0.8 Mobil](v0.8.md) ile aynı MobileNetV3 Small omurgası ve aynı 46.212 parametreli algılama katmanı kullanıldı. Öğretmen [0.7 Ayrıntılı](v0.7.md) sürümünün DINOv2 özellikleri ve iki algılama katmanıdır. Öğretmen yalnızca eğitim sırasında gerekir. Mobil kullanımında DINOv2 indirilmez.

1. Eğitimdeki 2.161 görüntü ve bunlardan üretilen 1.702 kırpma, görüntü özeti ve kırpma kimliğiyle eşleştirildi. Kaynak, sınıf inceleme listesi ve kutular doğrulandı. Eksik veya yinelenen eşleşme işlemi durdurur. Öğretmen tahminleri yalnızca eğitim bölümünden gelir.
2. Öğretmenin 16 × 16 hücreli çöp kutusu ve giriş skorları çift doğrusal örneklemeyle 32 × 32 hücreye taşınır. Koni ve mağaza için 32 × 32 hücreli ayrıntı katmanı kullanılır. Her hücrede eşik uygulanmadan önceki dört skor saklanır.
3. Öğrenci, gerçek sınıf ve kutu etiketlerinden öğrenmeye devam eder. Öğretmenin yumuşatılmış sınıf skorlarından uzaklaştığında ek bir kayıp oluşur. Sıcaklık 1,35 ve Bernoulli KL kaybının katsayısı 16’dır. Öğretmen veya öğrencinin olası nesne gördüğü hücreler daha fazla ağırlık alır. Kutu hedefleri yalnızca etiketlerden gelir.
4. Kontrol eğitimi aynı v0.8 başlangıç ağırlıklarını, eğitim sırasını, tohumu ve sekiz turu kullanır. Tek değişiklik ek kaybın katsayısının sıfır olmasıdır. Her eğitimde en yüksek doğrulama makro F1 puanına sahip tur saklanır. Makro F1, dört sınıfın F1 puanlarının aritmetik ortalamasıdır.
5. Her sürüm için 256, 320 ve 384 piksellik sabit ONNX girişleri aynı 217 doğrulama karesinde ölçülür. Eğitim her zaman 256 pikseldir. Önbellekte ve dışa aktarımda doğrulama görüntülerinin kimlikleri, içerik özetleri ve etiketler aynı imzayla kontrol edilir. [0.8 hata sınırları](mobile-validation.json) korunur. Koni, çöp kutusu, mağaza ve giriş için en fazla sırasıyla 11, 17, 57 ve 13 yanlış işaret kabul edilir. Her sınıfın en az bir doğru eşleşmesi olmalıdır. Skor eşikleri 0,60–0,94 arasında 0,02 adımla seçilir. Öğrencinin en yüksek makro F1 puanına 0,005 kadar yakın en küçük giriş seçilir. Doğrulama sınırları başka bir veri kümesinde garanti vermez.

[Doğrulama ölçümleri](distill-validation.json) aynı sınırlar altında her iki eğitimin en iyi turundan elde edildi.

| Giriş | Kontrol makro F1 | Bilgi aktarımı makro F1 | Öğrenci doğru | Öğrenci yanlış |
| --- | ---: | ---: | ---: | ---: |
| 256 | %19,2 | %18,8 | 71 | 74 |
| 320 | %15,6 | %17,6 | 70 | 72 |
| 384 | %19,3 | %21,7 | 85 | 80 |

Kontrol için 7. tur, öğrenci için 5. tur seçildi. Seçilen giriş 384 × 384 piksel. Bu boyutta doğrulamada bilgi aktarımının kontrol eğitimine göre farkı 2,47 yüzde puan. Bu tek eğitim çifti, farklı başlangıçlarda aynı etkinin görüleceğini göstermez. Kullanılan eşikler sırasıyla 0,7, 0,68, 0,62, 0,66.

## Yeniden üretim

[0.8 eğitimini](v0.8.md#yeniden-üretim) `ml/work/mobile-final/mobile.pt` aşamasına kadar tamamlayın. Aynı yedi manifest ve mobil önbellek gerekir. [0.5](v0.5.md#yeniden-üretim) ile [0.6](v0.6.md#yeniden-üretim) adımlarındaki DINOv2 özelliklerini hazırlayın. `ml/work/objects`, `facades`, `synthetic`, `streets`, `turkiye`, `cones` ve `paste` dizinleri bu özellikleri içermelidir. Öğretmenin algılama ağırlıkları zaten depoda bulunur. İşlemci ve kitaplık farklılıkları eğitim sonucu üzerinde etkili olabilir.

```sh
python ml/distill_teacher.py --cache ml/work/mobile-cache --rgb ml/work/rgb \
  --data ml/data/objects/data.jsonl ml/work/objects \
  --data ml/data/facades/data.jsonl ml/work/facades \
  --data ml/data/synthetic/data.jsonl ml/work/synthetic \
  --data ml/data/streets/data.jsonl ml/work/streets \
  --data ml/data/turkiye/data.jsonl ml/work/turkiye \
  --data ml/data/cones/data.jsonl ml/work/cones \
  --data ml/data/paste/data.jsonl ml/work/paste --output ml/work/teacher.npz

for run in student control
do
  weight=16
  if [ "$run" = control ]; then weight=0; fi
  python ml/distill_train.py --cache ml/work/mobile-cache --teacher ml/work/teacher.npz \
    --initial ml/work/mobile-final/mobile.pt --weight "$weight" --epochs 8 --threads 3 \
    --output ml/work/"$run"
done
python ml/distill_select.py --student ml/work/student --control ml/work/control \
  --objects ml/data/objects/data.jsonl --facades ml/data/facades/data.jsonl \
  --backbone ml/data/mobilenet.pth --work ml/work/grid \
  --weights ml/work/candidate.mjs --report ml/work/distill-validation.json
```

Yayımlanmış modelleri tekrar eğitmeden sınamak için Git geçmişi ve hazırlanmış veriler yeterlidir. Aşağıdaki komutlar eski sürümü Git’ten ve yeni sürümü demodan alır. Kendi adayınızı değerlendirmek için `--weights ml/work/candidate.mjs` ekleyin. Yeni adaylar için önce doğrulama sonuçlarını inceleyip seçim sürecini bitirin.

```sh
mkdir -p ml/work
git show f0b16ad:demo/mobile-weights.mjs > ml/work/v08.mjs
python ml/distill_eval.py --baseline ml/work/v08.mjs \
  --objects ml/data/objects/data.jsonl --facades ml/data/facades/data.jsonl \
  --turkiye ml/data/turkiye/data.jsonl --cones ml/data/cones/data.jsonl \
  --streets ml/data/streets/data.jsonl --synthetic ml/data/synthetic/data.jsonl \
  --output ml/work/distill-metrics.json
python ml/distill_stress.py --baseline ml/work/v08.mjs \
  --turkiye ml/data/turkiye/data.jsonl --cones ml/data/cones/data.jsonl \
  --output ml/work/distill-stress.json
```

[Tarayıcı testleri ve cihaz kontrolü](../tests/README.md) ayrı adımlarla açıklanmıştır.

## Lisans ve atıf

AtlasSense kodu [MIT](../LICENSE) lisanslıdır. Eğitilmiş algılama katmanları [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/) ile sunulur. Dağıtımda AtlasSense, Muratcan Ateş, [proje](https://github.com/muratcan-ates/AtlasSense), bu kartı ve [0.8’in kaynak ve lisans bilgilerini](v0.8.md#kaynaklar-ve-lisanslar) koruyun. Veri kaynakları, ön eğitimli ağırlıklar ve çalışma ortamı kendi koşullarına tabidir. Eğitim görüntüleri ve ara özellik dosyaları bu pakette yer almaz.
