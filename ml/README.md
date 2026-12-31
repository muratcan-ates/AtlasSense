# AtlasSense Mobil 0.10

Canlı kamera, AR ve fotoğrafta **Deneysel sokak modelini de kullan** seçeneği açıldığında üç model arasından seçim yapılabilir. Mobil 0.10, 256 × 256 piksellik girişle çalışır. [Mobil 0.9](v0.9.md) 384 × 384 piksel kullanır. [Ayrıntılı 0.7](v0.7.md) desteklenen akışlarda kırpmalarla ek tarama yapar ve varsayılan seçenektir. Sokak tanıma başlangıçta kapalıdır.

**Kullanım sınırı** · Model çok sayıda nesneyi kaçırabilir. Bir mağaza bölgesi işareti tabela veya vitrin olabilir. İşletmenin kimliği, kapının açık olup olmadığı veya geçiş güvenliği belirlenmez. Bu çalışma görme engelli kullanıcılarla yürüyüşte ya da fiziksel telefonda doğrulanmadı. Bağımsız yönlendirme amacıyla kullanılmamalıdır.

## Gerçek fotoğraflarda Python sonuçları

| Tür | Mobil 0.9 doğru / yanlış / kaçan | Mobil 0.10 doğru / yanlış / kaçan |
| --- | ---: | ---: |
| Trafik konisi | 22 / 8 / 203 | 21 / 19 / 204 |
| Çöp kutusu | 9 / 6 / 79 | 9 / 12 / 79 |
| Mağaza bölgesi | 52 / 69 / 266 | 38 / 63 / 280 |
| Bina girişi | 34 / 16 / 93 | 28 / 27 / 99 |
| Toplam | 117 / 99 / 641 | 96 / 121 / 662 |

Mobil 0.9 için kesinlik %54,2, yakalama oranı %15,4. Mobil 0.10 için kesinlik %44,2, yakalama oranı %12,7. Mobil 0.10 önceki modelin kaçırdığı 34 etiketi buldu. Eski modelin bulduğu 55 etiketi kaçırdı. 213 küçük koni içinde Mobil 0.9 ile 18, Mobil 0.10 ile 17 eşleşme var.

**Model seçimi** · Mobil 0.9 ana testte Mobil 0.10’a göre 21 fazla nesne buldu ve 22 daha az yanlış işaret üretti. Türkiye örneklerinde Mobil 0.10 daha fazla mağaza bölgesi ve giriş buldu. Ancak sekiz yeni fotoğraftaki 68 etiketten 66’sı kaçtı. Mobil 0.10 ayrı bir deneysel seçenek olarak sunuluyor. Uygulama cihazın konumuna göre model seçmez.

[Python değerlendirmesi](compact-metrics.json) eski 132 LVIS ve 110 CMP test karesini birer kez işler. Önceki modelin çıktıları [0.9 arşiviyle](distill-metrics.json) eşleşmezse deney durur. Her tahmin skor sırasına göre, aynı sınıftan henüz eşleşmemiş bir kutuyla en az 0,50 kesişim/birleşim oranında eşleşmelidir. Yalnızca kontrol edilen türler puanlanır. Doğru işaretlerin tüm tahminlere oranı kesinlik, tüm etiketlere oranı yakalama oranıdır. Genişliği veya yüksekliği görüntünün ilgili boyutunun %8’inden az olan nesneler küçük sayılır.

Bu kareler geçmiş sürümlerin değerlendirmelerinde de kullanılmıştır. Sonuçlar tek geçişte nesne tespitini kapsar. Kameradaki temel model, art arda ölçüm koşulu, yakın tarama, 3B konum ve hafıza sarayı bu ölçüme girmez. Rapordaki değişim, 0.10 eksi 0.9’dur. Eşli yeniden örnekleme aralıkları yalnızca bu karelerdeki değişkenliği gösterir.

## Türkiye ve ek testler

| Örnek | Mobil 0.9 doğru / yanlış / kaçan | Mobil 0.10 doğru / yanlış / kaçan |
| --- | ---: | ---: |
| Türkiye · önceki 11 kare · Mağaza bölgesi | 1 / 5 / 37 | 7 / 16 / 31 |
| Türkiye · önceki 11 kare · Bina girişi | 0 / 0 / 7 | 2 / 0 / 5 |
| Türkiye · 8 yeni kare · Mağaza bölgesi | 0 / 3 / 60 | 1 / 5 / 59 |
| Türkiye · 8 yeni kare · Bina girişi | 0 / 0 / 8 | 1 / 1 / 7 |
| ROD v4 · 7 kare · Trafik konisi | 4 / 3 / 3 | 4 / 2 / 3 |

**Yapay sahneler** · Sonuçlar gerçek testten ayrı tutuldu. Bu sahnelerle aynı üreticilerden farklı örnekler eğitimde kullanıldı.

| Kaynak | Mobil 0.9 doğru / yanlış / kaçan | Mobil 0.10 doğru / yanlış / kaçan |
| --- | ---: | ---: |
| 65 Türkçe tabelalı sahne | 377 / 67 / 312 | 417 / 92 / 272 |
| 116 diğer sahne | 127 / 74 / 117 | 148 / 49 / 96 |

[Yeni Türkiye test kümesi](turkiye-external.jsonl) İstanbul’dan altı, Belek ve Bergama’dan birer fotoğraf içerir. Sekiz fotoğrafın yedisinde mağaza, altısında giriş kontrol edildi. Aynı fotoğraf iki tür için de değerlendirilmiş olabilir. Bir kareden birden fazla etiket gelir. Bunlar ayrı sokak gözlemleri sayılamaz. Eski 78 Türkiye kaydıyla ortak dosya özeti, Commons kimliği veya çekim grubu yoktur. Konumların birbirine uzaklığı GPS ile doğrulanmadı. Elle çizilmiş kutularda özellikle kalabalık sahnelerde eksikler olabilir. İzin ve kaynak bilgisi bulunan bu küçük örnekler Türkiye geneline ilişkin performans tahmini vermez.

Kontrol edilen 8 yeni kare yalnızca son değerlendirmede kullanıldı. [Hazırlama aracı](prepare_turkiye.py) bu kayıtları ayrı bir dosyaya yazar. Eğitim verisi okuyucusu bu dosyadaki kareleri test bölümüne zorlar. Karşılaştırmada her dosya ve etiket, sürümdeki denetim özetiyle tekrar doğrulanır.

## Cihaz ve tarayıcı

| Masaüstü Chromium 158.0.8127.0 | Mobil 0.9 | Mobil 0.10 |
| --- | ---: | ---: |
| Giriş | 384 × 384 | 256 × 256 |
| ONNX verisi, bayt | 698681 | 698681 |
| Ayrı oturumlar · 30 ölçümün ortancası | 204,2 ms | 279,75 ms |
| Ayrı oturumlar · 90. yüzdelik | 440,1 ms | 605,9 ms |
| Aynı karede peş peşe · 30 ölçümün ortancası | 167,3 ms | 94,4 ms |
| Aynı karede peş peşe · 90. yüzdelik | 251,8 ms | 187,8 ms |
| 242 gerçek kare · doğru / yanlış / kaçan | 112 / 103 / 646 | 98 / 119 / 660 |
| Türkiye, önceki 11 kare · doğru / yanlış / kaçan | 1 / 7 / 44 | 11 / 15 / 34 |
| Türkiye, yeni 8 kare · doğru / yanlış / kaçan | 0 / 2 / 68 | 2 / 6 / 66 |

[Tarayıcıdaki doğruluk deneyi](compact-browser.json) ayrı Chromium bağlamlarında her iki modele aynı sabit görüntüleri verir. 24 karede bir tarayıcı bağlamını kapatıp bellek kullanımını sınırlarız. Mobil 0.9 sonuçları [önceki ölçümle](distill-browser.json) eşleşti. Uzun kenarı 640 piksele sınırladıktan sonra her model kendi boyutuna yeniden örnekler. [Süre deneyi](compact-speed.json) kimlik sırasıyla küçük koni içeren ilk on LVIS test karesini üçer kez işler. Her turda ilk çalışan model değiştirilir. Aynı anda tek model açık tutulur. Süreye her oturumun ısınma karesi, görüntü dosyası çözme, dosya indirme ve oturum açma dahil edilmez. Paylaşımlı bulut makinesinin yükü süreleri etkiler. Bu ölçüm fiziksel telefon performansını, pil tüketimini veya toplam kamera gecikmesini göstermez.

[Eşli süre deneyinde](compact-paired-speed.json) aynı iki model tek tarayıcı oturumunda hazır tutuldu. Her görüntüyü bir kez açtık, iki modeli aynı kare üzerinde sırayla çalıştırdık. İlk çalışan modeli görüntüye ve tura göre değiştirdik. Mobil 0.10, 30 çiftin 28’inde daha kısa sürdü. Eşleştirilmiş süre farkının ortancası −69,1 ms oldu. Ayrı oturumlarda ortanca süreler ters yöndeydi. Örneğin Mobil 0.10’un üç ayrı turdaki ortancaları 505,75 ms, 249,55 ms ve 109,7 ms idi. Bu değişkenlikle telefonda hız artışı sonucuna varamayız.

Kendi cihazınızda **Canlı tanıma → Kamerasız hız testi** altında iki modeli sırayla ölçebilirsiniz. Isınma sonrası on tekrarın ortancası ve en uzun süre gösterilir. **Mobil model örnekte neleri buldu?** bölümünde son tahminler etiketlerle karşılaştırılır. Bir yapay sahnenin on kez işlenmesi on farklı fotoğraf anlamına gelmez.

### Aynı örnekte küçük koniler

[Tarayıcı testi](../tests/mobile_device_smoke.py) aynı yapay sokak görselini iki yoldan işler. Kamerasız hız testi görüntünün uzun kenarını 640 piksele, yerel fotoğraf incelemesi 768 piksele indirir. Her iki akışta da modelin kendi girişine ikinci kez ölçekleme yapılır. Chromium 158 üzerinde kaynak uygulama ve tek HTML dosyası aynı sonuçları verdi.

| İki konili sahne | Mobil 0.9 doğru / yanlış / kaçan | Mobil 0.10 doğru / yanlış / kaçan |
| --- | ---: | ---: |
| Kamerasız test, 640 piksel | 2 / 0 / 0 | 0 / 0 / 2 |
| Fotoğraf, 768 piksel | 1 / 0 / 1 | 0 / 1 / 2 |

Küçük nesnelerde görüntünün nasıl hazırlandığı sonucu etkileyebilir. Daha büyük bir ara görüntü tek başına güvenilirlik sağlamaz. Bu iki satır aynı yapay sahneyi anlatır ve gerçek fotoğraf sonuçlarına dahil edilmez.

## Eğitim

[0.9 öğrencisinin](v0.9.md#bilgi-aktarımı) seçilmiş algılama katmanından başladık. MobileNetV3 Small omurgasını sabit tuttuk. İlk önbellekte 3.863 eğitim örneği var. Görüntü özetini, grup bölümünü, sınıf incelemesini ve kutuları doğruladıktan sonra 62 Türkiye eğitim karesinden beşer, 396 CMP ve 494 LVIS eğitim karesinden birer yeni görünüm ürettik. 1.200 ek görünümün hiçbirinde nesneler kırpılmadı. Sınırlar, yatay çevirme ve yeniden ölçeklemeye göre taşındı. Parlaklık ve renk kanalları değiştirildi, çevreye görüntünün ortalama rengiyle dolgu eklendi. Ek Türkiye örneklerinde kayıp ağırlığı 1,35 ile çarpıldı.

Toplam 5.063 görünümle iki tur tamamlandı. İlk eğitim bellek baskısı nedeniyle ikinci turdan sonra kesildi. Yeniden denemede ek özellikleri diske taşıdık. O deneme tamamlanmadan durduruldu. Dağıtılan model ilk çalışmanın kaydedilmiş en iyi turudur. Sekiz turluk kosinüs öğrenme oranı planının ilk iki adımı kullanıldı. [Doğrulama raporu](compact-validation.json) sonuçları ve başlangıç ağırlıklarının kimliğini içerir. Girdi boyutu eğitimden önce 256 piksel olarak belirlendi. Seçim ve skor eşikleri yalnızca önceden belirlenmiş 217 LVIS ve CMP doğrulama görüntüsüne dayanır. Dört sınıfın ortalama F1 puanı kullanılır. Doğrulamada yanlış işaret üst sınırları sırasıyla koni için 11, çöp kutusu için 17, mağaza için 57 ve giriş için 13’tür. Aynı sınırlar farklı görüntülerde garanti edilemez.

İlk turun makro F1 puanı %17,2, ikinci turun puanı %20,3. Seçilen ikinci turun ONNX dışa aktarımı için sınıf sırasıyla kullanılan eşikler 0,68, 0,72, 0,64, 0,68. Yeni model daha küçük giriş ve ek eğitim verisini birlikte kullanıyor. Tek bir değişikliğin etkisini bu karşılaştırma ile ayırmak mümkün değil.

## Yeniden üretim

[0.9 kurulumunu](v0.9.md#yeniden-üretim) tamamlayın. Eğitim için `ml/work/student/mobile.pt`, `ml/work/mobile-cache` ve aynı kaynaklar gerekir. Farklı donanım ve kütüphaneler eğitim sonucunu etkileyebilir. Ek önbellek, çıktı dizininde geçici dosyalar kullanır.

```sh
python ml/compact_train.py --initial ml/work/student/mobile.pt --cache ml/work/mobile-cache \
  --objects ml/data/objects/data.jsonl --facades ml/data/facades/data.jsonl \
  --turkiye ml/data/turkiye/data.jsonl --backbone ml/data/mobilenet.pth \
  --epochs 2 --schedule-epochs 8 --threads 4 --output ml/work/compact
python ml/mobile_export.py --side 256 --backbone ml/data/mobilenet.pth \
  --objects ml/data/objects/data.jsonl --facades ml/data/facades/data.jsonl \
  --model ml/work/compact --weights ml/work/compact.mjs --report ml/work/compact-validation.json
```

Yayımlanan modelleri ölçmek için eğitim gerekmez. Eski veri hazırlığına ek olarak bağımsız kareleri aşağıdaki komutla indirin. Mevcut fotoğrafları doğrulamak için `--download` seçeneğini kaldırın. Kendi modelinizi ölçmek için karşılaştırma komutuna `--weights ml/work/compact.mjs` ekleyin.

```sh
python ml/prepare_turkiye.py ml/data/turkiye --external --download
python ml/compact_eval.py --objects ml/data/objects/data.jsonl --facades ml/data/facades/data.jsonl \
  --turkiye ml/data/turkiye/data.jsonl --cones ml/data/cones/data.jsonl \
  --external ml/data/turkiye/external.jsonl --streets ml/data/streets/data.jsonl \
  --synthetic ml/data/synthetic/data.jsonl --output ml/work/compact-metrics.json
```

[Tarayıcı ve fotoğraf denetimleri](../tests/README.md) ayrı olarak açıklanmıştır.

## Kişisel fotoğraf kontrolü

Uygulamada kendi fotoğrafınızı seçin ve **Fotoğrafı etiketle** bölümünü açın. Bir türü yalnızca tüm fotoğrafı o tür için incelediyseniz işaretleyin. Bir türün hiç bulunmadığını belirtmek için kutu eklemeden o türü seçin. Kontrol etmediğiniz türleri boş bırakın. Önerileri onaylamak yanlılık oluşturabileceğinden bağımsız bir ölçüm için önce tahminleri görmeden etiketleyin.

**İki mobil modeli karşılaştır** her iki modeli fotoğrafınız üzerinde sırayla çalıştırır. **Etiketleri indir (JSON)** ile kutular ve kontrol edilen türler kaydedilir. Koordinatlar sol, üst, genişlik ve yükseklik sırasındadır ve 0 ile 1 arasındadır. Dosya fotoğrafı, görüntü kimliğini ve çekim bilgilerini içermez. Fotoğrafı değiştirince düzenlemeler temizlenir. Görüntü ve etiket eşleşmesini kendiniz koruyun. İsterseniz aynı ölçümü yerel Python ortamında çalıştırabilirsiniz.

```sh
python ml/review_eval.py --photo kare.jpg --annotations AtlasSense-etiketler.json
```

Python aracı tek kareli JPEG, PNG veya WebP alır. EXIF yönünü düzeltir ve uzun kenarı en fazla 768 piksele indirir. Tarayıcı ve Pillow örneklemeleri farklı sonuçlar verebilir. Fotoğraf eğitime eklenmez. Yerel çıktı yalnızca seçilen türlere ait doğru, yanlış ve kaçan sayıları içerir.

## Lisans ve atıf

AtlasSense kodu [MIT](../LICENSE), eğitilen algılama katmanları [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/) ile sunulur. Atıfta AtlasSense, Muratcan Ateş, [proje adresi](https://github.com/muratcan-ates/AtlasSense), bu kart, [önceki model ve kaynaklar](v0.9.md#lisans-ve-atıf) ve [TorchVision lisansı](torchvision-LICENSE) korunmalıdır. [Ek görüntülerin](turkiye-external.jsonl) yazarları, lisansları ve özgün dosya bağlantıları her kayıtta ayrıca belirtilmiştir. Fotoğraflar dağıtıma dahil edilmez.
