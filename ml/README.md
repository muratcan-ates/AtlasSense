# AtlasSense Mobil 0.8

**Deneysel sokak algılayıcısı.** Canlı kamera, AR ve fotoğrafta kullanıcı **AtlasSense Mobil** seçeneğini açabilir. Varsayılan tercih [0.7 Ayrıntılı](v0.7.md) olarak kaldı. İki modelden biri çalışır. Mobil, fotoğrafta da yalnız bir kez bakar. İki model de koni ve çöp kutusunu değişken, mağaza cephesi ve bina girişini sabit adayı olarak işaretler. Anlık yaya gibi sınıflar temel modelden gelir.

Bir işaretin eksik olması yolun açık olduğunu göstermez. Sabit durarak veya masa başında deneyin. Bu prototip yer, marka, yön, kapının kullanılabilirliği veya güvenli geçiş hakkında karar vermez. Fiziksel telefon ve saha doğrulaması yapılmadı.

## Sonuçlar

**242 gerçek karede tek geçiş.** [Ölçüm dosyası](mobile-metrics.json) her sınıfın kapsamını ve iki sürüm arasındaki farkları içerir. 0.7’de kesinlik %42,6, yakalama %17,5 düzeyindeydi. Mobil daha az yanlış işaretle birlikte daha az gerçek nesne buldu. Bu nedenle Ayrıntılı seçili gelir.

| Sınıf | Etiket | 0.7 doğru / yanlış / kaçan | Mobil doğru / yanlış / kaçan | Mobil kesinlik | Mobil yakalama |
| --- | ---: | ---: | ---: | ---: | ---: |
| Trafik konisi | 225 | 26 / 16 / 199 | 18 / 21 / 207 | %46,2 | %8,0 |
| Çöp kutusu | 88 | 25 / 30 / 63 | 7 / 16 / 81 | %30,4 | %8,0 |
| Mağaza cephesi | 318 | 55 / 115 / 263 | 38 / 73 / 280 | %34,2 | %11,9 |
| Bina girişi | 127 | 27 / 18 / 100 | 28 / 22 / 99 | %56,0 | %22,1 |
| Toplam | 758 | 133 / 179 / 625 | 91 / 132 / 667 | %40,8 | %12,0 |

Küçük konilerde 213 etiketin 22’si önceki tek geçişte, 14 tanesi Mobil’de yakalandı. v0.7’nin ek taramalı kamera deneyi 48 küçük koni buldu. Bu ek tarama süreye bağlıdır.

**Ek gerçek fotoğraflar.** 11 Türkiye karesindeki 38 mağaza bölgesinde 0.7 için 6 doğru, 5 yanlış, Mobil için 7 doğru, 17 yanlış ölçüldü. Türkiye’deki 7 girişte Mobil için 1 doğru, 1 yanlış var. Önceki raporda bu girişler yoktu. ROD v4’teki 7 büyük konide 0.7 için 4 doğru, 2 yanlış, Mobil için 4 doğru, 2 yanlış çıktı. Bunlar sınırlı örneklerdir.

**Deney geçmişi.** İlk 14 turun ardından toplam yanlış sayısına göre eşik seçilen ilk aday 242 karede 84 doğru ve 160 yanlış işaret verdi. Özellikle çöp kutusundaki 75 yanlış işareti gördükten sonra kutu örtüşmesini hesaba katan ek eğitim ve sınıf başına hata sınırı uygulandı. Eşikler yalnızca doğrulamada hesaplandı. Gerçek görüntüler yeniden kullanıldığından bu karşılaştırma tamamen bağımsız bir son test sayılmamalı.

**Ayrı yapay sahne deneyi.** [Yapay test](mobile-synthetic.json) yalnızca son karşılaştırmada çalıştırıldı. 65 Türkçe tabelalı sokak sahnesinde 0.7 → Mobil sonuçları 372 doğru, 70 yanlış → 416 doğru, 102 yanlış. Diğer 116 yapay görüntüde 172 doğru, 25 yanlış → 144 doğru, 56 yanlış. Eğitimde aynı üreticilerden farklı sahneler bulunur. Bu sonuçları gerçek karelere katmadık.

**Karşılaştırma yöntemi.** [0.7](v0.7.md) için aynı karelerde arşivlenmiş [0.5 çöp kutusu ve giriş](metrics.json) ile [0.6 koni ve mağaza](detail-metrics.json) sonuçları kullanılır. Her iki sürüm de Python’da tam karede bir geçiş yapar. LVIS 132 ve CMP 110 gerçek kare içerir. Her sınıfta yalnız o sınıfın incelendiği kareler sayılır. En yüksek skordan başlayarak her tahmin aynı sınıftaki tek bir kullanılmamış etikete eşlenir. Kesişim/birleşim en az 0,50 olmalıdır. Fazla kutular ve yanlış konumlanan kutular da yanlış tespittir. Küçük nesnelerde genişlik veya yükseklik, görüntünün ilgili boyutunun %8’inden azdır.

Kesinlik doğru işaretlerin tüm tahminlere, yakalama ise doğru işaretlerin tüm etiketlere oranıdır. Toplamlar dört sınıfın sayıları toplanarak hesaplanır. Bir fotoğrafta birden fazla hedef bulunabilir. Yakın tarama, temel algılayıcı, 20 sonuçlu ortak kamera listesi, ardışık kare denetimi, derinlik ve AR takibi bu sayılara girmez. [Ayrıntılı ek tarama sonuçları](focus-metrics.json) ayrı bir deneydir.

### Tarayıcı ve performans

[Chromium doğruluk deneyi](mobile-browser.json) yalnız Mobil’i çalıştırdı. Kamera hazırlığını taklit etmek için fotoğrafın uzun kenarı en fazla 640 piksele indirildi. Aynı 242 kareyi WebAssembly ile işleyen model 95 doğru ve 124 yanlış işaret üretti, 663 nesneyi kaçırdı. Kesinlik %43,4, yakalama %12,5. Tarayıcının yeniden boyutlandırması ve sayısal farklar Python sonuçlarını değiştirebilir.

[Hız deneyi](mobile-speed.json) masaüstü Chromium 158.0.8127.0 üzerinde, ayrı tarayıcı bağlamlarında ve yerel çalışma dosyalarıyla yapıldı. LVIS test kareleri kimliğe göre sıralandı. Küçük koni içeren ilk 10 kare seçildi. Her karede modellerin çalışma sırası değişti. İndirme, model yükleme ve birer ısınma karesi süreye girmez. Ölçülen süre yalnız sokak algılayıcısının bir tam karedeki çalışmasıdır.

| Ölçü | 0.7 Ayrıntılı, tek geçiş | Mobil |
| --- | ---: | ---: |
| Ortanca süre | 443,85 ms | 29,1 ms |
| 90. yüzdelik | 501,3 ms | 56,3 ms |

Ortanca sürelerin oranı 15,25. Sunucudaki işlemci yükü sonuçları etkiler. Bu oran telefonun, tam uygulamanın veya kamera kare hızının değişimini ifade etmez. Eski DINOv2 kodlayıcısı tek başına 24.451.943 bayt. Mobil’in ONNX modeli 698.681 bayt, Base64 kodlu modül yaklaşık 0,93 MB. WebAssembly çalışma dosyaları ayrıca yaklaşık 12 MB. Bunlar diskteki boyutlar, ağda sıkıştırılmış aktarım ölçülmedi.

**Kendi cihazınızda** Canlı tanıma sekmesinde **Mobil modeli bu cihazda ölç** düğmesine basın. Kamera izni vermeniz gerekmez. Tek bir yapay sahneyle bir ısınma ve 10 ölçüm yapar. İndirme, görüntünün ilk açılışı, temel model ve derinlik ölçüm dışındadır. Ağ üzerinden sonuç gönderilmez. Canlı kamera başlatıldığında veya sayfadan ayrıldığınızda ölçüm durur. Sekme görünürken çalışan yerel HTML, WebAssembly’yi ana iş parçacığında çalıştırır. HTTP(S) üzerinden destek varsa Worker kullanılır. Tam kamera akışında arayüzde gösterilen süre diğer modelleri de içerir.

## Eğitim ve model seçimi

[0.6 veri dökümü](v0.6.md#veri) ve sahne grupları korundu. 2.161 eğitim görüntüsünün 494’ü LVIS, 396’sı CMP, 62’si Türkiye, 40’ı ROD, 919’u yapay, 250’si kompozit. Yalnız eğitimde 1.702 ek kırpma var. 3.863 eğitim görünümü ve 217 ayrı doğrulama karesi kullanıldı. Yeni saha çekimi yapılmadı. Eğitim, ayar ve test bölümleri kırpmadan önce ayrılır. Ek Türkiye ve ROD testleri eşik seçiminde kullanılmaz.

- 256 × 256 RGB bayt görüntü modelin içinde normalize edilir. ImageNet ağırlıklı MobileNetV3 Small modelinin ilk 10 bloğu donduruldu. 4, 8, 16 ve 32 piksel aralıklı özellikler birleştirildi. 282.368 sabit ve 46.212 eğitilmiş parametre var.
- 32 × 32 hücrede dört bağımsız sınıfın her biri için skor, iki merkez kayması ve iki logaritmik boyut tahmin edilir. Focal loss ve kutu boyutuna göre ağırlıklandırılmış Smooth L1 kullanılır. İncelenmemiş sınıfların negatif örnek ağırlığı 0,025’tir. Yapay sahnelerin katkısı 0,25, kompozitlerin 0,60 ile çarpılır.
- Her turda 0,60 ile 0,94 arasında 0,02 adımla her sınıf için eşik aranır. Tur puanı, dört sınıfın F1 × √kesinlik ölçüsünün ortalamasıdır. Seçilen model ONNX’e çevrilir. Çok boyutlu ağırlıklar FP16 saklanır ve hesaplama FP32 yapılır.
- **Yanlış işaret sınırı.** 0.7’nin 217 doğrulama karesindeki 125 yanlış işareti (14 koni, 22 çöp kutusu, 72 mağaza, 17 giriş) temel alındı. Son ONNX modeli üzerinde her sınıfta önceki yanlış sayısının en fazla %80’ine izin veren (sırayla 11, 17, 57, 13) ve her sınıfta en az bir doğru tespit yapan eşik bileşimi seçilir. Bu sınır doğrulama kümesine aittir. Test sonuçlarına veya gerçek kullanıma garanti vermez.
- İlk aşama 0,60 ve üzerindeki aynı sınıf kutularında örtüşme 0,35’i aştığında en yüksek skoru tutar. Sınıf eşiklerinden önce 20 aday sınırı uygulanır. Kalabalık sahnelerde bu sınır başka bir sınıftaki geçerli adayı dışarıda bırakabilir. Koniler dışında örtüşmesi en az 0,35 olan komşu kutuların konumları skorun küpüyle ağırlıklandırılır. Sınıf eşiğinden sonra bir kez daha yinelenen kutular elenir. Skorlar kalibre edilmiş olasılıklar değildir.

İlk 14 turda en yüksek doğrulama puanını 10. tur aldı. Eğitime bu turdaki ağırlıklarla devam edildi. Yedi ek turda kutuların kesişim/birleşim hatası kayba eklendi. Pozitif sınıflandırma kaybı zayıf örtüşen kutularda azaltıldı. Ağırlıkların üstel hareketli ortalaması kullanıldı. Sınıf başına hata sınırı altında en yüksek tur puanını 5. ek tur aldı. Son ONNX çıktısında sınıf sınırları korunarak makro F1 en yükseğe çıkarıldı.

[Doğrulama ve eşikler](mobile-validation.json) toplam 77 doğru ve 89 yanlış işaret içerir. Trafik konisi 0,7 · Çöp kutusu 0,74 · Mağaza cephesi 0,64 · Bina girişi 0,7.

### Yeniden üretim

CPython 3.12, Linux CPU ve Node.js 22.7 veya üzeri kullanın. [0.5](v0.5.md#yeniden-üretim) ve [0.6](v0.6.md#yeniden-üretim) veri hazırlama adımlarıyla aşağıdaki yedi manifesti oluşturun. Mobil eğitim DINOv2 veya önceki turların eğitimini gerektirmez. Veriler, başlangıç modeli ve ara dosyalar Git kapsamı dışında kalır.

```sh
python -m venv ml/work/venv
. ml/work/venv/bin/activate
python -m pip install --index-url https://download.pytorch.org/whl/cpu torch==2.7.1 torchvision==0.22.1
python -m pip install -r ml/requirements.txt
mkdir -p ml/data
curl -fL https://download.pytorch.org/models/mobilenet_v3_small-047dcff4.pth -o ml/data/mobilenet.pth

python ml/mobile_data.py ml/data/objects/data.jsonl ml/data/facades/data.jsonl \
  ml/data/synthetic/data.jsonl ml/data/streets/data.jsonl ml/data/turkiye/data.jsonl \
  ml/data/cones/data.jsonl ml/data/paste/data.jsonl --backbone ml/data/mobilenet.pth \
  --output ml/work/mobile-cache --threads 5
python ml/mobile_train.py --cache ml/work/mobile-cache --output ml/work/mobile --threads 3 --epochs 14
python ml/mobile_train.py --cache ml/work/mobile-cache --refine ml/work/mobile \
  --output ml/work/mobile-final --threads 2 --epochs 7
python ml/mobile_export.py --objects ml/data/objects/data.jsonl --facades ml/data/facades/data.jsonl \
  --backbone ml/data/mobilenet.pth --model ml/work/mobile-final --weights ml/work/mobile-weights.mjs \
  --report ml/work/mobile-validation.json
```

Önbellek yaklaşık 1 GB tutar. Aynı tohum farklı işlemcilerde birebir aynı ağırlıkları garanti etmez. Depodaki modeli yeniden eğitmeden ölçmek için aşağıdaki komutu çalıştırın. Kendi modelinizi değerlendirmek isterseniz `--weights ml/work/mobile-weights.mjs` ekleyin. Testi model ve eşik seçimi tamamlandıktan sonra çalıştırın.

```sh
python ml/mobile_eval.py --objects ml/data/objects/data.jsonl --facades ml/data/facades/data.jsonl \
  --turkiye ml/data/turkiye/data.jsonl --cones ml/data/cones/data.jsonl \
  --output ml/work/mobile-metrics.json
```

Ayrı yapay karşılaştırma için 0.5 ortamındaki DINOv2 dosyasını ve iki yapay veri manifestini kullanın.

```sh
python ml/mobile_synthetic.py --synthetic ml/data/synthetic/data.jsonl --streets ml/data/streets/data.jsonl \
  --encoder ml/data/dino.onnx --output ml/work/mobile-synthetic.json
```

[Tarayıcı, cihaz ve hız testleri](../tests/README.md) gerçek modelin çalıştırılması ile simülasyon testlerini ayrı ayrı açıklar.

## Kaynaklar ve lisanslar

AtlasSense kodu [MIT](../LICENSE) lisanslıdır. AtlasSense Mobil’in eğitilmiş algılama katmanı [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/) ile sunulur. Atıfta AtlasSense, Muratcan Ateş, [proje](https://github.com/muratcan-ates/AtlasSense), bu model kartı ile [0.5](v0.5.md#kaynaklar-ve-lisanslar) ve [0.6](v0.6.md#atıflar-ve-lisanslar) sürümlerindeki veri kaynaklarını koruyun. Eğitim fotoğrafları depoya eklenmedi.

[Tarayıcı modülü](../demo/mobile-weights.mjs) ön eğitimli [TorchVision MobileNetV3 Small](https://download.pytorch.org/models/mobilenet_v3_small-047dcff4.pth) modelinin ilk 10 bloğunun dönüştürülmüş ağırlıklarını da içerir. [TorchVision kod lisansı](torchvision-LICENSE) ve [ön eğitimli modeller hakkındaki açıklama](https://github.com/pytorch/vision/tree/v0.22.1#models) ayrı değerlendirilmelidir. Üçüncü taraf ağırlıkları ve veri kaynakları için ilgili koşullar geçerlidir. Tarayıcı çalışma ortamı [ONNX Runtime Web 1.23.2](https://www.npmjs.com/package/onnxruntime-web/v/1.23.2) sürümüne sabittir.
