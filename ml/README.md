# AtlasSense sokak modeli 0.6

**Masa başı araştırma prototipi.** Model bazı konileri kaçırır ve tabela ya da reklamları mağaza sanabilir. İşaret çıkmaması yolun açık olduğunu göstermez. Yürürken, engelden kaçınırken veya geçiş kararı verirken kullanmayın.

Tarayıcının **Kamera ve fotoğraf** bölümünde **Türkçe tabelalı örneği aç** ile iki mavi koni içeren bir sahne yükleyebilirsiniz. **Deneysel sokak modelini de kullan** seçeneğiyle analiz edin. Bu sabit test görseli eğitimden ayrılmıştır. Tarayıcıya görüntüyle birlikte hazır tahmin veya etiket verilmez. Kamera izni gerekmez. İlk analizde model dosyaları indirilir.

## Neyin başarısını ölçüyoruz?

Bir kutunun sınıfı doğruysa ve etiketle kesişim alanının birleşim alanına oranı en az 0,50 ise eşleşme kabul edilir. Her etiket en fazla bir kez sayılır. Yanlış işaretlere hatalı konumlar ve yinelenen kutular da girer. **Küçük koni**, genişliği kare genişliğinin %8’inden veya yüksekliği kare yüksekliğinin %8’inden az olan konidir. Bir uzaklık ölçümü yapılmaz.

### 0.5 ile aynı 242 gerçek test fotoğrafı

| Mod ve sınıf | Etiket | 0.5 doğru | 0.6 doğru | 0.5 yanlış | 0.6 yanlış | 0.6 yakalama | 0.6 kesinlik |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Canlı, küçük koni | 213 | 7 | 22 | — | — | %10,3 | — |
| Canlı, tüm koniler | 225 | 11 | 26 | 17 | 16 | %11,6 | %61,9 |
| Canlı, mağaza bölgesi | 318 | 32 | 55 | 100 | 115 | %17,3 | %32,4 |
| Fotoğraf, küçük koni | 213 | 15 | 33 | — | — | %15,5 | — |
| Fotoğraf, tüm koniler | 225 | 20 | 40 | 32 | 42 | %17,8 | %48,8 |
| Fotoğraf, mağaza bölgesi | 318 | 57 | 91 | 197 | 161 | %28,6 | %36,1 |

Küçük koniler tüm konilere dâhildir. Tek geçişte 213 küçük koninin 191’i hâlâ kaçıyor. Mağaza bölgelerinde aynı modda 23 ek doğru ve 15 ek yanlış işaret var. Fotoğraflarda doğru mağaza işaretleri 34 artarken yanlışlar 36 azaldı. Fotoğraf modunda konilerde 10 ek yanlış işaret oluştu.

Çöp kutusunda iki modda da 88 etiketten 25 doğru, 30 yanlış işaret var. Girişte 127 etiketten canlı modda 27 doğru, 18 yanlış, fotoğraf modunda 33 doğru, 11 yanlış işaret var. Bu iki sınıfın ağırlıkları ve seçim kuralları değişmedi.

**Yakalama oranı** bulunan etiketlerin tüm etiketlere oranıdır. **Kesinlik** doğru çıkan işaretlerin üretilen işaretlere oranıdır. Yanlış işaretlere hangi gerçek nesnenin ait olduğu bilinmediğinden küçük koniler için ayrı bir yanlış işaret sayısı vermiyoruz.

LVIS’te yalnız ilgili sınıfın incelendiği kareler, CMP’de yalnız giriş ve mağaza bölgeleri sayılır. CMP’nin perspektifi düzeltilmiş görüntülerindeki vitrin, tabela ve reklamlar ayrı kutulardır. Tek işletme birden fazla kez görünebilir. Bir işletmenin kimliği, açık olup olmadığı veya kapının erişilebilirliği belirlenmez. Eski ölçümler [canlı](metrics.json) ve [fotoğraf](photo.json), yeni ölçümler [ayrıntı modeli](detail-metrics.json) dosyalarındadır.

### Yeni fotoğraflardaki bağımsız kontrol

| Tek geçiş | Kare | Etiket | 0.5 doğru | 0.6 doğru | 0.5 yanlış | 0.6 yanlış |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Türkiye, mağaza bölgesi | 11 | 38 | 1 | 6 | 4 | 5 |
| ROD, büyük koni | 7 | 7 | 6 | 4 | 0 | 2 |

ROD örneklerinde performans düştü. Ana karşılaştırmadaki 12 büyük konide her iki sürüm de tek geçişte 4 doğru sonuç verdi.

Bu küçük gruplar eşik seçimine katılmadı. Aynı sokaktaki veya çekim dizisindeki benzer görüntüleri tek grupta tuttuk. Örnekler tüm Türkiye’yi, geceyi, yağmuru veya farklı telefonları temsil etmez. Türkiye testinde koni için incelenmiş kare yok. ROD testinde koniler büyük. Türkiye’deki küçük koniler için gerçek saha verisi toplamak gerekiyor.

Bu ölçümler Python’da aynı ağırlıklarla alınan **2B kutuları** karşılaştırır. Canlı mod burada tek geçişli çıkarım anlamına gelir. Tarayıcıda yeniden boyutlandırma, sayısal hassasiyet, temel modelle birleştirme ve 20 sonuç sınırı çıktıları değiştirebilir. Fiziksel telefon, derinlik doğruluğu, 3B takip ve görme engelli katılımcılarla saha doğrulaması bu ölçüme dâhil değildir. Sabit yer adayı kayıtlarında kişi onayı korunur.

## Veri

| Kaynak | Eğitim | Doğrulama için ayrılan | Test için ayrılan |
| --- | ---: | ---: | ---: |
| LVIS v1 ve COCO 2017 | 494 | 117 | 132 |
| CMP Facade Database | 396 | 100 | 110 |
| İlk yapay sahneler | 534 | 0 | 116 |
| Türkiye, Wikimedia Commons | 62 | 5 | 11 |
| ROD v4, koni | 40 | 3 | 7 |
| Türkçe tabelalı yapay sahneler | 385 | 0 | 65 |
| LVIS eğitim görüntülerinden kompozitler | 250 | 0 | 0 |

- 2.827 farklı dosyanın 1.477’si gerçek, 1.100’ü yapay ve 250’si kompozit. 828 yeni dosyadan 737’si eğitimde. Eğitimdeki 2.161 görüntü ve 1.702 ek kırpma toplam 3.863 görünüm sağlar. 217 eski gerçek doğrulama karesi seçimi belirler. Yeni kaynaklardan ayrılan 8 doğrulama görüntüsü bu seçimde kullanılmaz. Yapay sahneler gerçek performans hesabına girmez.
- Türkiye’deki 60 gruptan 78 fotoğrafta 271 vitrin veya tabela bölgesi, 41 giriş ve 1 koni işaretlendi. 75 kare mağaza sınıfı için incelendi, 12’sinde bu sınıf yok. Kutular önizlemelerden elle çizildi. İkinci bir insan etiketleyiciyle uzlaşma ölçülmedi.
- ROD alt kümesi 14 çekim grubunda 50 farklı koni fotoğrafı içerir. Türkçe tabelalı 450 yapay sahnede 790 koni var. 752’sinin genişliği kare genişliğinin %2–8’i arasında. 41 sahnede hedef yok. Vitrinlerin yanı sıra kepenkler, apartman pencereleri ve koniyle karışabilecek dikmeler var.
- 67 eğitim arka planı ve 81 koni maskesinden 250 kompozit üretildi. Eklenen 488 koni önceden etiketli nesnelerle örtüşmeyecek şekilde ölçeklendi. Donörler ve arka planlar eğitim bölümünden gelir. Bu görüntülerde fiziksel perspektif ve zemin temasında hata olabilir.
- Bölümler kırpmadan önce kimlik veya grup özetiyle belirlenir. Dosya özeti ve kimlik tekrarları denetlenir. Farklı fotoğraflardaki tüm ortak yerler veya kodlayıcının ön eğitim verileriyle örtüşme bilinmiyor.

## Model ve seçim

0.5’in sabit [DINOv2 Small q8 kodlayıcısı](https://huggingface.co/Xenova/dinov2-small/tree/c2bb04a51fab207c420665f1946016107bffc701) her 224 × 224 görüntüyü yalnız bir kez işler. 16 × 16 yama ızgarası 24 kanala indirgenip iki kat büyütülür. Aynı görüntünün 7 × 7 RGB bloklarından gelen 24 kanal eklenir. İki 3 × 3 evrişim katmanı 32 × 32 hücrede koni ve mağaza için ayrı skor, merkez ve boyut üretir. Giriş ve çöp kutusu için [0.5 katmanının](v0.5.md) sonuçları kullanılır. İki algılayıcı da aynı ana ait görüntüyü kullanır.

Küçük konilerde merkez hatasının etkisi kutu küçüldükçe artar. Eğitimde en küçük kenar 0,24 hücre, en küçük alan 0,14 hücre karedir. İncelenmemiş sınıflara negatif örnek olarak 0,025 ağırlık verilir. Yapay çizimlerde kayıp 0,32 ile çarpılır. Kompozitler bu indirimden yararlanmaz.

16 tur eğitimin 9. turu seçildi. Her sınıf için 0,60–0,94 arasında 0,02 adımlı eşikler tarandı. Ölçüt F1 × kesinlik^0,35, tur puanı iki sınıfın ortalamasıdır. Canlı mod eşikleri koni için 0,72 ve vitrin için 0,68. Seçimden sonra vitrin kutularının sınırları, aynı sınıftan en az 0,33 örtüşen kutuların skorlarının küpüyle ağırlıklandırılır. En yüksek skor korunur ve yinelenen kutular tekrar elenir. Bu işlem doğrulamada doğru sayısını 48’den 49’a çıkardı ve yanlış sayısını 83’ten 72’ye düşürdü. Koni kutuları kaydırılmaz. Fotoğrafta koni eşiği 0,74 ve vitrin eşiği 0,68 olarak belirlendi.

Fotoğraf modunda tam kareye ek olarak dört örtüşen %57’lik bölge kullanılır. İç kırpma kenarına değen kutular elenir. Doğrulamada F1 değerini artıran sınıflarda bölgesel taramalar tutulur. Canlı modda bu dört ek geçiş yoktur. Skorlar güvenli geçiş olasılığı vermez.

## Yeniden üretim

Önce [0.5 ortam ve veri hazırlığını](v0.5.md#yeniden-üretim) izleyin. 0.5 eğitimini ve fotoğraf değerlendirmesini tamamlayın. Bu işlemler karşılaştırma için `ml/work/model` ve `ml/work/tiles` dizinlerini oluşturur. CPython 3.12, Linux CPU ve DejaVu Sans Bold 2.37 kullanıldı. Kütüphane, yazı tipi veya işlemci değişiklikleri sonuçları etkileyebilir.

[ROD v4](https://www.kaggle.com/datasets/abtinzandi/obstacle-detection-dataset/versions/4) arşivini `ml/data/cones/ROD-Dataset/dataset/rename_map.csv` oluşacak şekilde açın. Wikimedia dosyalarının özeti değişirse görüntü ile kutuları tekrar kontrol edin. Arşivleri projeye eklemeyin.

```sh
python ml/prepare_turkiye.py ml/data/turkiye --download
python ml/prepare_cones.py ml/data/cones
python ml/prepare_cones.py ml/data/objects --paste-to ml/data/paste
python ml/turkiye_scenes.py ml/data/streets --count 450 --seed 600 --sample-module ml/work/street-sample.mjs

for pair in streets:0 turkiye:2 cones:1 paste:0
do
  name=${pair%:*}
  python ml/features.py ml/data/$name/data.jsonl --encoder ml/data/dino.onnx \
    --output ml/work/$name --crops ${pair#*:}
done

python ml/detail_train.py --threads 5 --epochs 16 --cache ml/work/rgb --output ml/work/detail \
  --data ml/data/objects/data.jsonl ml/work/objects \
  --data ml/data/facades/data.jsonl ml/work/facades \
  --data ml/data/synthetic/data.jsonl ml/work/synthetic \
  --data ml/data/streets/data.jsonl ml/work/streets \
  --data ml/data/turkiye/data.jsonl ml/work/turkiye \
  --data ml/data/cones/data.jsonl ml/work/cones \
  --data ml/data/paste/data.jsonl ml/work/paste

python ml/detail_eval.py --model ml/work/detail --cache ml/work/rgb --tiles ml/work/tiles \
  --data ml/data/objects/data.jsonl ml/work/objects \
  --data ml/data/facades/data.jsonl ml/work/facades \
  --baseline ml/work/model --extra ml/data/turkiye/data.jsonl ml/work/turkiye \
  --extra ml/data/cones/data.jsonl ml/work/cones --test
```

Geliştirme sırasında `--test` seçeneğini çıkarın. Son dağıtımda `detail-weights.mjs` ve `detail-photo.mjs` birlikte `demo/` dizinine, `detail-metrics.json` ise `ml/` dizinine alınır. Arayüzdeki değerleri de güncelleyin. PyTorch ve tarayıcı eşliği için [test planını](../tests/README.md) izleyin.

## Atıflar ve lisanslar

- Kaynak kod [MIT](../LICENSE). [Ayrıntı ağırlıkları](../demo/detail-weights.mjs) [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/) kapsamında paylaşılır. Atıfta “AtlasSense 0.6, Muratcan Ateş, [proje ve model kartı](https://github.com/muratcan-ates/AtlasSense/tree/main/ml)” ile bu sayfadaki ve [önceki sürümdeki kaynakları](v0.5.md#kaynaklar-ve-lisanslar) koruyun.
- [Türkiye fotoğraflarının atıfları ve kutuları](turkiye.jsonl) her görüntünün yazarını, Commons sayfasını, lisansını ve dosya özetini içerir. Özgün fotoğrafların lisansları CC BY, CC BY-SA ve CC0’dır. Yeni kutular normalize edilmiş koordinatlardır. Harici fotoğraflar dağıtıma eklenmedi.
- Abtin Zandi, [Traffic Cone](https://universe.roboflow.com/abtin-zandi-fsruj/traffic-cone-cg3c7), [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Zandi ve diğerlerinin [ROD v4](https://www.kaggle.com/datasets/abtinzandi/obstacle-detection-dataset/versions/4) derlemesinden seçilen çekimlerde sınıf 18’in koordinatları dönüştürüldü.
- Kompozitler [LVIS v1](https://www.lvisdataset.org/dataset) etiketlerinden ve [COCO fotoğraflarından](image-credits.csv) üretilir. Her üretim kaydında arka plan ve koni kaynakları bulunur. Yapay örnek `tr06-600-000024`, AtlasSense’in kendi çizim betiğinden gelir.
