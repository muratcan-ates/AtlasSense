# AtlasSense Mobil 0.11

Mobil 0.11, [Mobil 0.9](v0.9.md) ile aynı 384 × 384 MobileNetV3 Small ağırlıklarını kullanır. Değişiklik küçük koniler için ek görüntü taraması ve iki sınıfın kabul eşiğidir. Yeni ağ eğitilmedi. [Mobil 0.10](v0.10.md) ve [Ayrıntılı 0.7](v0.7.md) ayrı seçenekler olarak korunur.

**Kullanım sınırı** · Küçük konilerin çoğu kaçıyor. Yakın tarama yanlış koni işaretlerini artırıyor. Mağaza bölgesi bir vitrin veya tabela olabilir. İşletme adı, kapı durumu, açık yol ve güvenli geçiş belirlenemez. Gerçek telefonda hareket hâlinde doğrulanmadı. Bağımsız yönlendirme için kullanmayın.

## Nasıl çalışır?

1. [Tam kare](../demo/mobile-detector.mjs) üzerinde mevcut model çalışır. Koni, çöp kutusu, mağaza bölgesi ve giriş için 0,70 / 0,72 / 0,64 / 0,66 altındaki kutular elenir. Önceki çöp kutusu ve mağaza eşikleri 0,68 ve 0,62 idi.
2. [Ek tarama](../demo/mobile-cones.mjs) görüntünün yüksekliğinin %30’u ile %80’i arasındaki bandın sol ve sağ yarılarını ayrı ayrı 384 × 384 piksele ölçekler. Yeni bir koni için en az 0,74 model skoru gerekir. Model skoru kalibre edilmiş olasılık değildir.
3. Yalnız tam görüntüye dönüştürüldüğünde genişliği veya yüksekliği %8’in altında kalan koniler eklenir. Yapay kesim kenarına %2’den yakın kutular kabul edilmez. Tam ortayı kesen koniler ek taramada kaçabilir. Mevcut bir koniyle kesişim / birleşim oranı 0,35’ten büyük olan yeni kutu elenir. Tam kare kutuları korunur. Sonuç en fazla 20 kutudur.
4. Fotoğraf ve kamerasız hız testi iki bölgeyi de tarar. Normal kamerada tam kareden sonra 500 ms geçtiyse ek tarama başlamaz. İkinci bölge için başlangıç sınırı 1.000 ms’dir. Yalnız bir bölge tarandıysa sonraki karede diğer taraftan başlanır. İki saniyeyi aşan sonuç gösterilmez. AR yalnız tam kareyi ve yeni eşikleri kullanır.

## Tarayıcı ölçümü

[Çevrimdışı Chromium 158 raporu](cone-browser.json) 640 piksele kadar küçültülmüş tek kareler üzerinde çalışır. Birinci sütun tek geçiş, ikinci sütun iki bölgenin de taranabildiği koşuldur. Tüm gruplarda 0.9 sonuçları [önceki ölçümle](compact-browser.json) aynıdır.

| Ölçüm | Mobil 0.9 doğru / yanlış / kaçan | Mobil 0.11 doğru / yanlış / kaçan |
| --- | ---: | ---: |
| Trafik konisi | 20 / 13 / 205 | 35 / 26 / 190 |
| Çöp kutusu | 8 / 7 / 80 | 6 / 1 / 82 |
| Mağaza bölgesi | 50 / 67 / 268 | 41 / 48 / 277 |
| Bina girişi | 34 / 16 / 93 | 34 / 16 / 93 |
| Toplam | 112 / 103 / 646 | 116 / 91 / 642 |
| Türkiye · önceki 11 kare | 1 / 7 / 44 | 1 / 4 / 44 |
| Türkiye · diğer 8 kare | 0 / 2 / 68 | 0 / 0 / 68 |
| ROD v4 · 7 kare | 4 / 3 / 3 | 4 / 3 / 3 |

Küçük konilerde 213 etiketin 17’si yerine 32’si bulundu. Yanlış koni işareti sayısı 13’ten 26’ya çıktı. Toplam yanlış işaretlerdeki düşüş ağırlıklı olarak mağaza eşiğinden gelir. Bulunan mağaza bölgesi sayısı da 50’den 41’e indi. Ayrı sekiz Türkiye fotoğrafında tüm mağaza ve giriş etiketleri kaçtı. Sıfır yanlış işaret, bu grupta hiç tespit yapılamadığını gösterir.

Aynı görüntü üzerinde sırası değiştirilen 231 çiftte ortanca süre 72,3 ms ve 224,7 ms oldu. Her 24 görüntüden sonra bellek için tarayıcı bağlamı yenilendi. Her bağlamın ilk çifti süreye alınmadı. Paylaşımlı masaüstü ortamında yalnızca sokak modelinin çalışma süresi ölçüldü. İndirme, dosya çözme, temel model, derinlik ve AR dahil değildir.

## Doğrulama ve Python ölçümü

[Doğrulama](cone-validation.json) için LVIS ve CMP’den 217 sabit kare kullanıldı. Dört bölge yerleşimi ve yedi ek skor eşiği değerlendirildi. Ek taramada 0,74 eşiğini kullanarak küçük koni yakalamayı artıran ve doğrulamada en fazla 18 yanlış koni işareti üreten bir yerleşim seçtik. Çöp kutusu ve mağaza eşiklerini yanlış işaretleri azaltmak için yükselttik. Bu kararlar test sonuçlarına bakmadan önce verildi. Eşikler doğrulama verisine özgü olabilir. Doğrulamadaki yanlış işaret sayıları yeni veride garanti edilmez.

[Python raporu](cone-test.json) özgün fotoğraftan doğrudan modele ölçekleme yapar. Bu nedenle sonuçlar tarayıcıyla farklılaşır. Referans tahminler [Mobil 0.9 sonuçlarıyla](compact-metrics.json) karşılaştırılır. Ana test 132 LVIS ve 110 CMP fotoğrafıdır. Sadece incelenmiş sınıflar puanlanır. Aynı sınıftaki her kutu, en az 0,50 kesişim / birleşim oranıyla en fazla bir etiketle eşleşir. Ek bölgeler yalnız koni etiketleri incelenmiş sahnelerde çalıştırılır, diğer sınıflara katkı yapamaz.

| Ölçüm | Mobil 0.9 doğru / yanlış / kaçan | Mobil 0.11 doğru / yanlış / kaçan |
| --- | ---: | ---: |
| Trafik konisi | 22 / 8 / 203 | 38 / 20 / 187 |
| Çöp kutusu | 9 / 6 / 79 | 4 / 1 / 84 |
| Mağaza bölgesi | 52 / 69 / 266 | 39 / 44 / 279 |
| Bina girişi | 34 / 16 / 93 | 34 / 16 / 93 |
| Toplam | 117 / 99 / 641 | 115 / 81 / 643 |
| Türkiye · önceki 11 kare | 1 / 5 / 44 | 1 / 4 / 44 |
| Türkiye · diğer 8 kare | 0 / 3 / 68 | 0 / 1 / 68 |
| ROD v4 · 7 kare | 4 / 3 / 3 | 4 / 3 / 3 |

Python ölçümünde küçük konilerde 18 doğru tespit 34’e yükseldi. Yanlış koni işaretleri 8’den 20’ye yükseldi. Tüm sınıflarda doğru tespit farkı −2 oldu. Kaynak bazında fotoğrafların eşli yeniden örneklenmesiyle hesaplanan %95 aralık, doğru tespit farkı için −16 ile +12, yanlış işaret farkı için −33 ile −3 arasındadır. Geçmiş sürümlerin de ölçüldüğü bu kareler Türkiye’deki sokakları temsil etmez.

## İkinci kare deneyi

[İsteğe bağlı filtre](../demo/street-temporal.mjs), normal kamerada düşük skorlu küçük koni ve çöp kutusu adaylarının sayısını bildirir. İşareti listeye geçirmek için önceki işlenmiş karede aynı sınıfla tutarlı konum gerekir. Filtre skoru 0,72’nin altında, kısa kenarı görüntünün %8’inden, uzun kenarı %16’sından küçük ve alt sınırı görüntü yüksekliğinin %90’ından yukarıda olan kutular içindir. Göreli ters derinlik 0,75 ve üzerindeyse bekleme yapılmaz. Kare aralığı en fazla 750 ms, örtüşme en az 0,30, boyut oranı her eksende en az 2/3 olmalıdır.

[Hareket deneyi](temporal-obstacles.json) aynı 132 LVIS fotoğrafını beşer kez kaydırıp ölçekler. Analizler arası süre 500 ms kabul edilir. Gerçek video, derinlik veya hız bütçesi kullanılmaz. İki tarama eksiksizdir. Aşağıdaki doğru ve yanlışlar koni ve çöp kutusu için 660 karedeki toplam işaret sayılarıdır. Son sütun aynı koniyi bir kere sayar.

| Profil | Doğru, kapalı → açık | Yanlış, kapalı → açık | En az bir kez bulunan farklı koniler |
| --- | ---: | ---: | ---: |
| Mobil 0.9 | 150 → 142 | 116 → 111 | 43 → 38 |
| Mobil 0.10 | 147 → 139 | 169 → 150 | 38 → 36 |
| Mobil 0.11 | 211 → 205 | 140 → 135 | 71 → 68 |

Mobil 0.11’de üç koni tamamen kaçtı ve üçü daha geç işaretlendi. Sabit görüntüde tekrar eden yanlış işaretler filtreyi geçebilir. Bu nedenle filtre varsayılan olarak kapalıdır.

## Yeniden üretim

[Ortamı ve verileri](v0.10.md#yeniden-üretim) hazırlayın. Yeni ağırlık eğitmek gerekmez. [Tarayıcı kontrolleri](../tests/README.md) için yerel ONNX Runtime dosyaları gerekir.

```sh
python ml/cone_eval.py --validation --objects ml/data/objects/data.jsonl \
  --facades ml/data/facades/data.jsonl --output ml/work/cone-validation.json
python ml/cone_eval.py --objects ml/data/objects/data.jsonl --facades ml/data/facades/data.jsonl \
  --turkiye ml/data/turkiye/data.jsonl --cones ml/data/cones/data.jsonl \
  --external ml/data/turkiye/external.jsonl --output ml/work/cone-test.json
python tests/obstacle_sequences.py --objects ml/data/objects/data.jsonl \
  --output ml/work/temporal-obstacles.json
```

## Lisans ve atıf

Kaynak kod [MIT](../LICENSE). [Mobil ağırlıklar](../demo/mobile-weights.mjs) içinde AtlasSense’in eğitilmiş algılama katmanı [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/) kapsamındadır. [TorchVision lisansı](torchvision-LICENSE), [önceki model, veri ve atıflar](v0.9.md#lisans-ve-atıf), [ek Türkiye fotoğraflarının kaynakları](turkiye-external.jsonl) ve [0.10 lisans bilgisi](v0.10.md#lisans-ve-atıf) geçerliliğini korur.
