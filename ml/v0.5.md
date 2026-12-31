# AtlasSense sokak modeli 0.5

Bu sürüm, kontrollü masa başı denemeleri için dört sınıflı bir nesne algılayıcıdır. **Yürürken, rota seçerken, engel uyarısında veya bir geçidin açık olup olmadığına karar verirken kullanmayın.** Bir işaretin olmaması nesnenin olmadığı anlamına gelmez.

Tarayıcıda **Deneysel sokak modelini de kullan** seçeneği, temel modele ek olarak bu algılayıcıyı açar. Ham görüntü cihazda işlenir. Giriş ve mağaza tahminleri durak adayıdır. Kaydetmek için insan onayı gerekir. Marka, adres, yazı, erişilebilirlik veya geçiş izni belirlenmez. Unity paketi etiketleri kabul eder. Modeli çalıştıran uygulama bu sürümde tarayıcıdır.

## Hangi veriler kullanıldı?

| Kaynak | Eğitim | Doğrulama | Test | Hedefler |
| --- | ---: | ---: | ---: | --- |
| LVIS v1 ve COCO 2017 | 494 | 117 | 132 | Trafik konisi, çöp kutusu |
| CMP Facade Database | 396 | 100 | 110 | Vitrin, tabela veya reklam ve bina girişi |
| AtlasSense üretimi | 534 | 0 | 116 | Dört sınıf, yapay görüntüler |

Toplam 1.349 gerçek ve 650 yapay görüntü kullanıldı. Bunların 890 gerçek ve 534 yapay olanı eğitimdeydi. Yalnızca eğitimdeki gerçek fotoğraflara uygulanan nesne merkezli kırpmalarla eğitimde 2.982 görünüm elde edildi. Gerçek veri içinde koni veya kutu etiketi olmayan 41 LVIS karesi ve giriş veya vitrin etiketi olmayan 120 CMP karesi de var.

Bölümler özgün görüntü kimliğine göre sabit bir özet fonksiyonuyla kırpmadan önce ayrılır. LVIS’in eğitim ve doğrulama kümelerinden bir alt küme seçilerek AtlasSense için yeniden bölündü. Bu sonuçlar resmî LVIS kıyaslaması değildir. Aynı dosyanın yinelenmesi denetlenir. Farklı fotoğrafların aynı fiziksel yeri içerip içermediği, coğrafi bağımsızlık ve ön eğitim verileriyle örtüşme bilinmiyor. Eğitimden önce ayrılmış test görüntüleri eşik veya ağırlık seçiminde kullanılmadı.

## Test sonuçları

242 gerçek fotoğrafın tüm karelerinden elde edilen 2B algılamalar kullanıldı. Bir tahminin doğru sayılması için sınıfı tutmalı ve kutusunun etiketle kesişiminin birleşime oranı (IoU) en az 0,50 olmalıdır. Her etiket en fazla bir kez sayılır. Konum hataları ve aynı nesne için fazladan işaretler yanlış tahmin sayısına dâhildir.

| Tek geçiş, canlı mod | Etiket | Doğru | Yanlış | Kesinlik | Yakalama oranı |
| --- | ---: | ---: | ---: | ---: | ---: |
| Koni | 225 | 11 | 17 | %39,3 | %4,9 |
| Çöp kutusu | 88 | 25 | 30 | %45,5 | %28,4 |
| Mağaza bölgesi | 318 | 32 | 100 | %24,2 | %10,1 |
| Bina girişi | 127 | 27 | 18 | %60,0 | %21,3 |

| Fotoğraf modu | Etiket | Doğru | Yanlış | Kesinlik | Yakalama oranı |
| --- | ---: | ---: | ---: | ---: | ---: |
| Koni | 225 | 20 | 32 | %38,5 | %8,9 |
| Çöp kutusu | 88 | 25 | 30 | %45,5 | %28,4 |
| Mağaza bölgesi | 318 | 57 | 197 | %22,4 | %17,9 |
| Bina girişi | 127 | 33 | 11 | %75,0 | %26,0 |

Kesinlik doğru işaretlerin üretilen işaretlere oranıdır. Yakalama oranı doğru işaretlerin etiketli nesnelere oranıdır. LVIS’te yalnız ilgili sınıfı etiketli veya incelenip yok olarak bildirilmiş görüntüler o sınıf için sayılır. CMP’de yalnız giriş ve mağaza bölgeleri değerlendirilir. Eksik etiketler ölçümleri etkileyebilir. Sayılar [tek geçiş](metrics.json) ve [fotoğraf](photo.json) kayıtlarından gelir. Yapay görüntüler ayrı raporlanır. Görüntü ölçeklemesi ve tarayıcının çalışma ortamı sonuçları değiştirebilir.

- Koni test etiketlerinin yalnızca 12’si hem karenin genişliğinin hem de yüksekliğinin en az %8’ini kaplıyor. Bu 12 nesnenin tek geçişte 4’ü bulundu. Büyük koniler için de yeterli kanıt yok.
- CMP görüntüleri perspektifi düzeltilmiş cephelerdir. Etiketler çok parçalı olabilir. Vitrin ve tabelalar aynı mağazaya aitken birden fazla nokta oluşabilir. Cephe görüldüğünde işletmenin açık, aynı adreste veya aynı işletme olduğu çıkarılamaz.
- Bu sayılar yalnız özel algılayıcının kutularını değerlendirir. Temel modelle birleştirme, 20 işaret sınırı, sensör derinliği, 3B yerleştirme ve konum takibi başka aşamalardır. Fiziksel telefon, İstanbul sokakları ve görme engelli kullanıcılarla doğrulama yapılmadı.

## Model

Sabit bir [DINOv2 Small](https://huggingface.co/facebook/dinov2-small) görüntü kodlayıcısının [Xenova ONNX q8 sürümü](https://huggingface.co/Xenova/dinov2-small/tree/c2bb04a51fab207c420665f1946016107bffc701) kullanıldı. 224 × 224 giriş için sınıf belirteci atılır. 16 × 16 konumdaki 384 özellik eğitim kümesinden hesaplanan ortalama ve standart sapma ile ölçeklenir.

AtlasSense için öğrenilen katman 1 × 1 izdüşüm ve 3 × 3 komşuluk evrişiminin sonuçlarını birleştirir. Her sınıf için ayrı skor, merkez kayması ve kutu boyutları üretir. Sınıflar ayrı bastırılır, böylece vitrinin içindeki giriş korunabilir. Kayıp fonksiyonunda odaklı sınıflandırma kaybı ve kutu hatası için Smooth L1 kullanılır. Her sınıf için yalnız doğrulama görüntülerinde F0,5 ile eşik, sınıfların ortalama F1 değeriyle eğitim turu seçildi. 18 turdan 9. tur kaydedildi. Skorlar kalibre edilmiş olasılıklar değildir.

Canlı mod görüntünün tamamını tek geçişte inceler. Fotoğraf modunda tüm görüntüye ek olarak kenar uzunlukları görüntünün %57’si olan dört örtüşen bölge işlenir. Yapay kırpma kenarına değen tahminler elenir. Doğrulama kümesinde bölgesel tarama F1 değerini artırmadığı için çöp kutusu kararında tek geçiş korunur. Tarayıcı, yarım hassasiyetli ağırlıkları açıp yerel hesaplama yapar.

## Yeniden üretim

Aşağıdaki komutlar depo kökünden CPython 3.12 ve Linux CPU ortamı içindir. İlk çalıştırmada veri ve modelleri edinmek için ağ gerekir. Verileri kendi kullanım koşullarıyla indirin. Makine ve çalışma kitaplığındaki farklılıklar eğitim sonuçlarını değiştirebilir.

```sh
python -m venv ml/work/venv
. ml/work/venv/bin/activate
python -m pip install --index-url https://download.pytorch.org/whl/cpu torch==2.7.1
python -m pip install -r ml/requirements.txt
mkdir -p ml/data/objects ml/data/facades ml/work
curl -fL https://huggingface.co/Xenova/dinov2-small/resolve/c2bb04a51fab207c420665f1946016107bffc701/onnx/model_quantized.onnx -o ml/data/dino.onnx
```

1. [LVIS eğitim](https://dl.fbaipublicfiles.com/LVIS/lvis_v1_train.json.zip) ve [doğrulama](https://dl.fbaipublicfiles.com/LVIS/lvis_v1_val.json.zip) etiket arşivlerini özgün dosya adlarıyla `ml/data/objects/` içine koyun. Seçilen görüntüler için betik yalnız URL listesi verir. Aşağıdaki indirme adımı JPEG dosyalarını doğru alt dizine yerleştirir.
2. [CMP](https://cmp.felk.cvut.cz/~tylecr1/facade/) sayfasındaki base ve extended arşivlerini `ml/data/facades/` içinde `base/` ve `extended/` olacak şekilde açın. İki arşivin aynı adlı açıklama dosyalarını birleştirmeniz gerekmez.

```sh
python ml/prepare_objects.py ml/data/objects --list-urls > ml/work/images.txt
wget --no-host-directories --force-directories --cut-dirs=1 --directory-prefix=ml/data/objects --input-file=ml/work/images.txt
python ml/prepare_objects.py ml/data/objects
python ml/prepare_facades.py ml/data/facades
python ml/synthetic.py ml/data/synthetic --count 650 --seed 500
for name in objects facades synthetic
do
  python ml/features.py ml/data/$name/data.jsonl --encoder ml/data/dino.onnx --output ml/work/$name
done
python ml/train.py ml/work/objects ml/work/facades ml/work/synthetic --threads 5 --output ml/work/model --test
python ml/photo.py ml/data/objects/data.jsonl ml/data/facades/data.jsonl --encoder ml/data/dino.onnx --model ml/work/model --cache ml/work/tiles
python -m unittest discover -s tests -p 'test_*.py'
node --test demo/*.test.*
```

Eğitim çıktısı `ml/work/model/` altında kalır. Tarayıcıya aktarımda `street-weights.mjs` ve `street-photo.mjs` birlikte kullanılmalıdır. Değerlendirmeyi yenilerken metrik dosyalarını ve arayüzdeki sayıları birlikte güncelleyin. Eğitim dosyaları değişirse önbelleği ayrı bir klasörde yeniden üretin. Kendi verinizde her JSONL satırına benzersiz `id`, yerel `path`, `source`, sol üst başlangıçlı normalize `[x,y,w,h]` ve `label` içeren `boxes` verin. Aynı yerin farklı görüntülerine ortak `group` vererek aynı bölüme atayın. Kısmi etiketleme için `reviewed` alanında incelenen sınıfları listeleyin.

## Kaynaklar ve lisanslar

- AtlasSense yazılımı ve eğitim betikleri [MIT](../LICENSE). AtlasSense 0.5 algılama ağırlıkları [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/) ile ayrıca paylaşılır. Atıf için “AtlasSense 0.5, Muratcan Ateş, [proje ve model kartı](https://github.com/muratcan-ates/AtlasSense/tree/main/ml)” ve aşağıdaki veri kaynaklarını koruyun. Ön eğitimli kodlayıcı ayrı indirilir ve kendi lisansına tabidir.
- Radim Tyleček ve Radim Šára. *Spatial Pattern Templates for Recognition of Objects with Regular Structure*, GCPR 2013. [CMP Facade Database](https://cmp.felk.cvut.cz/~tylecr1/facade/), CC BY-SA. İki sınıfın XML kutuları normalize edilip yeniden adlandırıldı.
- Agrim Gupta, Piotr Dollár ve Ross Girshick. *LVIS, A Dataset for Large Vocabulary Instance Segmentation*, CVPR 2019. [LVIS v1](https://www.lvisdataset.org/dataset) etiketleri CC BY 4.0. İki sınıf seçildi, kutular görüntü sınırına kırpılıp normalize edildi.
- [COCO](https://cocodataset.org/) fotoğrafları kendi Flickr sahiplerine aittir. LVIS kaydındaki CC BY 2.0 ve CC BY-SA 2.0 görüntüleri seçildi. [Kaynak ve lisans bağlantıları](image-credits.csv) görüntü bazındadır. Fotoğraflar ve harici veri arşivleri depoya eklenmedi.
- Maxime Oquab ve diğerleri. [DINOv2](https://github.com/facebookresearch/dinov2), Apache 2.0. Ön eğitimli kodlayıcı değiştirilmedi.
