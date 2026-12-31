# AtlasSense sokak modeli 0.7

Bu sürüm [0.6 ağırlıklarını](v0.6.md) kullanır. Yeni işlemler küçük koniler için hedefli görüntü kırpma ve canlı mağaza adayları için ardışık gözlem denetimidir. Eğitim veri kümesi ve sınıflar değişmedi.

**Masa başı araştırma prototipi.** İşaret çıkmaması yolun açık olduğunu göstermez. Model konileri kaçırabilir, turuncu dikmeleri koni ve tabelaları işletme sanabilir. Bir vitrinin kimliğini, kapının erişilebilirliğini veya geçiş güvenliğini belirlemez. Yürürken yönlendirme veya engellerden kaçınma amacıyla kullanmayın.

## Küçük koniler

Modelin 32 × 32 hücredeki ham koni skorları yalnızca incelenecek bölgeyi seçer. En yüksek skorlu hücrenin çevresinde genişliği ve yüksekliği karenin ilgili kenarının %20’si olan bir bölge seçilir. Kenarlardaki bölgeler görüntünün içine kaydırılır. Komşu merkezlerde iki eksendeki fark da bölge boyutunun %60’ından azsa ikinci bölge atlanır. Seçilen bölge aynı kaynak kareden 224 × 224 piksele yeniden örneklenir.

- **Normal kamera** süresi yeterliyse en fazla bir ek geçiş yapar. Hücre skoru en az 0,36 olmalıdır. Tam kare analizi başlatıldıktan sonra 700 ms geçtiyse yeni bir taramaya başlanmaz. 2 saniyeden eski sonuçlar gösterilmez. Kamerayı durdurup son işlenen kareyi fotoğraf modunda da inceleyebilirsiniz.
- **Fotoğraf** tek görüntü ve dört örtüşen %57’lik bölgenin ardından en fazla dört küçük bölge işler. Ek tarama için hücre skoru en az 0,46 olmalıdır.
- **AR** ek kırpma çalıştırmaz. Bir XR görüntüsünü, pozu ve o kareye ait derinliği eşleştirmeye devam eder. 1.200 ms’den geç gelen sonuç haritaya alınmaz.

Ek geçişte yalnızca skoru en az 0,74 olan ve görüntüye geri taşındığında bir kenarı ilgili boyutun %8’inden kısa olan koniler kullanılır. Kırpmanın yapay kenarına %2’den yakın kutular elenir. Aynı sınıfta üst üste gelen kutulardan kesişim/birleşim oranı 0,35’i aşanlar en yüksek skorlu kutu lehine elenir. Diğer sınıfların kutuları ek taramadan gelmez. Skorlar olasılık olarak yorumlanmamalıdır.

### Karşılaştırma

0.6 testindeki 242 gerçek kareden yalnız koni sınıfı için incelenmiş 63 LVIS görüntüsü kullanıldı. Bu alt kümede 225 koni var. Bir kenarı karenin ilgili boyutunun %8’inden kısa 213 koni küçük sayılır. Her gerçek kutu en çok bir tahminle eşleşebilir. Sınıfın aynı ve kesişim/birleşim oranının en az 0,50 olması gerekir. Konum hataları ve yinelenen kutular yanlış işaretlere dâhildir.

| İşlem | Küçük koni | Tüm koniler | Yanlış işaret | Kesinlik | Yakalama |
| --- | ---: | ---: | ---: | ---: | ---: |
| Tek geçiş | 22/213 | 26/225 | 16 | %61,9 | %11,6 |
| Kamera, süre koşulu sağlandığında | 48/213 | 52/225 | 36 | %59,1 | %23,1 |
| Fotoğraf 0.6 | 33/213 | 40/225 | 42 | %48,8 | %17,8 |
| Fotoğraf 0.7 | 66/213 | 73/225 | 75 | %49,3 | %32,4 |

Küçük koni yakalama oranı, ek işleme süre olduğunda %10,3’ten %22,5’e, fotoğrafta %15,5’ten %31,0’a çıktı. Daha çok koni bulundu ve daha çok yanlış işaret üretildi. Büyük 12 konide tek geçişli sonuç 4, fotoğraf sonucu 7 doğru olarak kaldı.

[Ölçüm dosyası](focus-metrics.json) iki boyutlu tahminleri içerir. Süre koşulu sağlandığında 63 karenin 56’sında bir ek tarama seçildi. Fotoğraf modunda 50 kareye toplam 130 ek tarama yapıldı. Kamera süre sınırı, temel modelin kutuları, 20 sonuç sınırı, derinlik ve takip bu karşılaştırmaya dâhil değildir. Tarayıcıda görüntü ölçekleme ve sayısal hassasiyet de farklılık gösterebilir.

**Süre kontrolü.** Buluttaki Chromium üzerinde, küçük koni içeren ilk 10 test fotoğrafı sırayla sokak modeline verildi. Bir karede ek tarama çalıştı, 8 karede süre yetmedi, 1 karede aday seçilmedi. Bu kısa çalışma tek bir ortamı temsil eder. Fiziksel bir telefonun hızı ölçülmedi.

### Ayar seçimi

49 doğrulama karesinde 6 bölge boyutu, 4 aday eşiği ve 11 koni eşiği tarandı. Canlı için bir bölge, fotoğraf için 2, 4 veya 5 bölge denendi. 1.056 ayarın karşılaştırmasında F1 × kesinlik^0,35 ile birlikte işlem sayısını inceledik. Fotoğrafta en yüksek puanlı ayar 132 ek geçişle 60 doğru ve 36 yanlış işaret üretti. 93 ek geçişte 58 doğru ve 34 yanlış işaret veren dört bölgeli ayarı seçtik. Ayarlar sabitlendikten sonra ayrı test görüntüleri değerlendirildi. [Önceki ölçümler](detail-metrics.json) yeniden üretilmezse betik durur.

## Ardışık mağaza gözlemleri

Normal kamerada bir mağaza kutusu ancak önceki kabul edilmiş karedeki kutuyla eşleştiğinde görünür. Aralık en çok 2 saniyedir. Çözünürlük aynı olmalı, örtüşme en az 0,40 ve iki kenarın küçük/büyük oranları en az 2/3 olmalıdır. Bir kutu iki ayrı adayı doğrulayamaz. Önceki kareden yalnızca en fazla 20 mağaza kutusunun koordinatları karşılaştırma için tutulur. Geç gelen sonuç veya kamera kapatma bu durumu temizler. Koni ve girişler bu filtreyi beklemez.

AR’de ardışık iki analizde birbirine en yakın ve ayırt edilebilir 3B ölçümler aranır. Araları en fazla 1,5 saniye ve 20 cm olabilir. Derinlik yoksa, analiz gecikirse veya takip kesilirse doğrulama zinciri kırılır. Daha önce eşleşmiş bir işaret son ölçümünden sonra 30 saniyeye kadar eski konumunda kalabilir. Kesintiden sonra yeni bir çift gelmeden kayda izin verilmez. Hafıza sarayına yalnızca açık kullanıcı onayıyla durak eklenir.

### Yapay hareket deneyi

Türkiye testinden 11 ve CMP testinden kimlik sırasına göre ilk 20 kare kullanıldı. Her fotoğraftan beş görünüm üretildi. Tekrarlanan sabit görüntü ve hafif kaydırmayla yakınlaşan görüntü dizileri ayrı denendi. Aralık 500 ms olarak modellendi. Her karedeki kutular yeniden sayıldı. 31 kaynak fotoğrafa dayanır. Gerçek video, bağımsız 155 sahne veya saha deneyi olarak yorumlanamaz.

| Dizi | Kare | Etiket | Doğru, önce → sonra | Yanlış, önce → sonra |
| --- | ---: | ---: | ---: | ---: |
| Hareketli, ilk kareler dâhil | 155 | 550 | 103 → 70 | 115 → 64 |
| Hareketli, ilk kareler hariç | 124 | 438 | 84 → 70 | 81 → 64 |
| Sabit, ilk kareler dâhil | 155 | 560 | 95 → 76 | 170 → 136 |
| Sabit, ilk kareler hariç | 124 | 448 | 76 → 76 | 136 → 136 |

İlk gözlemde her mağaza bekletilir. Hareketli dizilerde ilk kareler hariç kesinlik %50,9’dan %52,2’ye yükselirken yakalama %19,2’den %16,0’a indi. Kalıcı yanlış işaretler aynı görüntü tekrarlanınca kaybolmadı. [Dizi ölçümleri](sequence-metrics.json) iki kaynağın sonuçlarını ayrıca verir. Bu deney 2B mağaza filtresini ölçer. AR eşleştirmesi sentetik derinlik ve konum testleriyle sınandı.

## Yeniden üretim

[0.5 ortamını](v0.5.md#yeniden-üretim) kurup LVIS ve CMP verilerini hazırlayın. Türkiye verisi için [0.6 hazırlığını](v0.6.md#yeniden-üretim) izleyin. Bu ölçümde yeniden eğitim gerekmez. Depodaki yarım hassasiyetli ağırlıklar ve sürümü sabitlenmiş DINOv2 q8 dosyası kullanılır. Node.js ve CPython gerekir.

```sh
mkdir -p ml/work
python ml/focus_eval.py --encoder ml/data/dino.onnx \
  --objects ml/data/objects/data.jsonl --output ml/work/focus-metrics.json --test
python ml/sequence_eval.py --encoder ml/data/dino.onnx \
  --turkiye ml/data/turkiye/data.jsonl --facades ml/data/facades/data.jsonl \
  --output ml/work/sequence-metrics.json
python -m unittest discover -s tests -p 'test_*.py'
node --test demo/*.test.*
```

Yalnızca doğrulama yapmak için koni ölçüm komutundaki `--test` seçeneğini çıkarın. Arama tablosu için aynı komuta `--sweep ml/work/search.json` ekleyin. Dizi testi Node içinde gerçek tarayıcı katmanını ve mağaza filtresini çalıştırır. [Tarayıcı ve cihaz test planı](../tests/README.md) ek denetimleri açıklar.

## Lisans ve atıf

Kod [MIT](../LICENSE) kapsamında paylaşılır. 0.7 aynı [0.6](v0.6.md#atıflar-ve-lisanslar) ve [0.5](v0.5.md#kaynaklar-ve-lisanslar) algılama ağırlıklarını kullanır. Ağırlıklar [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/) kapsamındadır. Atıfta AtlasSense, Muratcan Ateş, [proje ve model kartı](https://github.com/muratcan-ates/AtlasSense/tree/main/ml) ve iki sürümde belirtilen özgün veri kaynaklarını koruyun. Fotoğraflar ve ön eğitimli kodlayıcı ayrı lisanslara tabidir.
