# AtlasSense Mobil 0.13 · Sokak

Bu sürüm, mağaza bölgeleri, bina girişleri, trafik konileri ve çöp kutuları için yeniden eğitilmiş bir algılama katmanını denemeye açıyor. [Mobil 0.12](v0.12.md) ayrı bir seçenektir. Uygulamada deneysel sokak modeli başlangıçta kapalıdır. Açıldığında ilk seçenek [Ayrıntılı 0.7](v0.7.md) olarak kalır.

**Özet** · Masaüstü Chromium’da ortanca süre 93 ms’den 44,6 ms’ye indi. Buna karşılık 242 fotoğrafta toplam doğru tespit sayısı 15 azaldı ve 32 ek yanlış işaret oluştu. 11 Türkiye fotoğrafında bulunan mağaza sayısı 1’den 8’e, giriş sayısı 1’den 2’ye çıktı. Aynı grupta yanlış işaret sayısı 5’ten 15’e yükseldi. Ayrı sekiz Türkiye fotoğrafında yalnızca bir mağaza ve bir giriş bulundu. Bu nedenle 0.13 isteğe bağlı kalır.

**Kullanım sınırı** · İşaretsiz bir bölgeye güvenerek ilerlemeyin. Sistem çok sayıda nesneyi kaçırıyor. Bir kapının açık olup olmadığını, geçiş güvenliğini veya erişilebilirliği belirlemiyor. Marka ve tabela metni okumuyor. Mağaza ve giriş kutuları ancak kullanıcı doğrulamasıyla hafıza sarayına eklenebilir. Bu ölçümler gerçek telefon, yürüyüş, derinlik veya 3B konum doğruluğunu kapsamıyor.

## Eğitim verisi

[Örnek üreticisi](street_views.py) daha önce eğitim için ayrılmış 952 fotoğraftan 1.386 yeni görünüm hazırladı. Yeni bir sokak çekimi eklenmedi. Bu görünümler 3.863 eski eğitim örneğiyle birlikte her turda 5.249 örnek oluşturdu. Aşağıdaki kutu sayıları yalnızca yeni görünümlerdeki etiket tekrarlarını sayar. Aynı nesne birkaç kez görünebilir.

| Kaynak | Asıl fotoğraf | Yeni görünüm | Koni | Çöp kutusu | Mağaza | Giriş |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Türkiye | 62 | 496 | 8 | 0 | 1.538 | 222 |
| CMP Facade Database | 396 | 396 | 0 | 0 | 1.163 | 384 |
| LVIS v1 | 494 | 494 | 511 | 354 | 0 | 0 |

Türkiye grubunun asıl 62 fotoğrafında 214 mağaza, 29 giriş ve yalnızca bir koni etiketi bulunuyor. Sıfır, o tür için ek kutu olmadığını gösterir. Her kaynakta sadece kontrol edilen türler puanlanır. Türkiye’deki farklı koni ve çöp kutusu biçimleri için yeni, bağımsız görüntülere ihtiyaç var.

- Türkiye grubunda her fotoğraf için iki tam kare ve üç uzak görünüm oluşturuldu. Üç ek görünümde girişlere ve mağazalara öncelik verildi. Kutusuz fotoğraflarda son üç görünüm uzak ölçekten üretilir. Yeni görünümlerde Türkçe yazılar aynalanmaz.
- Diğer kaynaklarda küçük kenarı resmin ilgili boyutunun %4’ünden kısa olan bir koni varsa en küçüğü yakınlaştırıldı. Kalan fotoğraflarda geniş görüş kullanıldı. Bu üretim kuralı ile değerlendirmedeki %8 küçük nesne sınırı farklıdır.
- Pozlama, renk dengesi ve eğimli yumuşak gölge değiştirildi. Kırpımdan sonra kutuların en az %55’i görünür kalmalıdır. [Eğitim kodu](compact_train.py) kaynak, grup, görüntü özeti, kutular ve incelenen türleri ilk eğitim önbelleğiyle karşılaştırır. Dış test ve doğrulama görünümleri eğitime girmez.

## Eğitim ve model seçimi

[0.10](v0.10.md) algılama katmanından başlandı. MobileNetV3 Small omurgasının ilk 10 bloğu sabit kaldı. Yeni Türkiye görünümlerinin eğitim ağırlığı 1,6 olarak ayarlandı. AdamW, 32 örneklik gruplar, 0,00085 başlangıç öğrenme oranı, kosinüs çizelgesi ve hareketli ortalama kullanıldı. En yüksek doğrulama makro F1 değerine sahip tur saklandı. Bu değer dört sınıfın F1 puanlarının ortalamasıdır.

[Seçici](street13_select.py) dışa aktarılan ONNX ağını 256, 320 ve 384 pikselde tarar. Aynı 117 LVIS ve 100 CMP doğrulama karesi ile ayrıca beş Türkiye doğrulama fotoğrafı kullanılır. Test fotoğrafları bu aşamaya girmez.

1. Ana doğrulamada koni, çöp kutusu, mağaza ve giriş için sırasıyla en fazla 16, 10, 40 ve 10 yanlış işarete izin verilir. Hiç doğru üretmeyen ayar elenir.
2. Koni puanı, F1 ile `2 × bulunan küçük koni / (küçük koni etiketi + tüm koni tahminleri)` değerinin ortalamasıdır. Çöp kutusunda F1 kullanılır. Mağaza ve giriş için ana doğrulama F1 puanı %90, Türkiye doğrulama F1 puanı %10 ağırlık taşır.
3. Dört puan sırasıyla %30, %10, %30 ve %30 ağırlıkla birleştirilir. En iyi puana en fazla 0,005 uzaklıktaki en küçük boyut seçilir. Bu seçim puanı bir doğruluk yüzdesi değildir. Aynı doğrulama kümesi üzerinde çok sayıda ayar denendiğinden sonuçlar iyimser olabilir.

Altı turun [eğitim kaydında](street13-selection.json) en yüksek değer ilk turda 0,20204 oldu. Son turda değer 0,18080’e düştü. Uygulamaya ilk turdaki 46.212 eğitilebilir parametre ve 282.368 sabit parametre aktarıldı. ONNX dosyası 698.681 bayt. Dışa aktarım kontrolünde tek bir sabit girdide PyTorch ile ortalama mutlak fark 0,00084 oldu.

| Giriş boyutu | Seçim puanı | Sonuç |
| --- | ---: | --- |
| 256 × 256 | 0,20109 | Uygulamaya alındı |
| 320 × 320 | 0,20403 | Aday |
| 384 × 384 | 0,20489 | En yüksek puan |

En yüksek ve en düşük puan arasındaki fark 0,005’ten küçüktü. 256 pikselin seçilmesi, 0.12’ye göre doğruluğun arttığı anlamına gelmez. Seçim yalnızca 0.13 adayları arasında yapıldı.

### Çalışma kuralları

[Tarayıcı](../demo/street13.mjs) ve [Python](street13_policy.py) aynı 32 × 32 hücreli çıktıyı yorumlar. Tam kare eşikleri koni için 0,66, çöp kutusu için 0,76, mağaza için 0,64 ve giriş için 0,70’tir. Model skorları olasılık olarak yorumlanmamalı. Görüntü genişliğinin veya yüksekliğinin %8’inden küçük mağazalarda en az 0,70 skor gerekir. Girişte bir hücrenin desteği yeterlidir.

[Koni taraması](../demo/adaptive-focus.mjs), 0,60 üstü koni sinyallerini kullanarak sol, orta veya sağ yarıdan en çok birini seçer. Sinyal yoksa görüntü yeniden işlenmez. Kırpım skoru en az 0,68 olan küçük koniler tam kare koordinatlarına dönüştürülür. [0.12’deki](v0.12.md#nasıl-çalışır) sınırda kalan kutuları eleme ve eşleşen konileri birleştirme kuralları uygulanır. Normal kamerada ilk işlem 500 ms’yi aşarsa ek tarama atlanır. AR’de yalnızca tam kare kullanılır. Fotoğraf ölçümlerinde süre sınırı yoktur.

### Doğrulama

[Seçilen kurallarla tekrar yapılan doğrulama](street13-validation.json) adayın tüm sınıf sayılarını ve 37 ek taramasını aynen üretti. Ana doğrulama kümesinde 680 etiket vardı. Türkiye’deki beş doğrulama fotoğrafında 19 mağaza ve beş giriş etiketi vardı. Bu beş fotoğrafta iki modelin bulduğu üçer mağaza tamamen farklıydı.

| Doğrulama grubu | Mobil 0.12 doğru / yanlış | Mobil 0.13 doğru / yanlış |
| --- | ---: | ---: |
| LVIS · koni | 32 / 12 | 22 / 15 |
| LVIS · çöp kutusu | 8 / 6 | 6 / 8 |
| CMP · mağaza | 31 / 32 | 25 / 38 |
| CMP · giriş | 28 / 3 | 23 / 8 |
| Türkiye · mağaza | 3 / 1 | 3 / 3 |
| Türkiye · giriş | 0 / 0 | 0 / 0 |

## Ayrı tutulan fotoğraflarda sonuçlar

Ana test için 132 LVIS ve 110 CMP fotoğrafı kullanıldı. 11 Türkiye, bağımsız sekiz Türkiye ve yedi ROD fotoğrafı ayrı raporlanır. Bunlar önceki sürümlerin karşılaştırmalarında da kullanıldı. Görüntü ve etiket imzaları ile 0.12’nin kaydedilmiş sonuçları denetlendi. Sadece incelenen türler puanlanır. Aynı sınıfta kutuların kesişim alanı birleşimlerinin en az yarısıysa eşleşme mümkündür. En yüksek skorlu tahminden başlanır. Bir etikete tek bir doğru tespit atanabilir. Genişlik veya yükseklik oranı %8’in altındaysa nesne küçük sayılır.

### Tarayıcı sonuçları

[Çevrimdışı Chromium ölçümü](street13-browser.json) her iki modeli aynı fotoğrafta, uzun kenarı en fazla 640 piksel olan aynı görüntü üzerinde çalıştırır. Ana testte 0.12 toplam 43, 0.13 ise 39 ek bölge taradı.

| Fotoğraf grubu | Mobil 0.12 doğru / yanlış / kaçan | Mobil 0.13 doğru / yanlış / kaçan |
| --- | ---: | ---: |
| Trafik konisi | 33 / 22 / 192 | 31 / 33 / 194 |
| Çöp kutusu | 6 / 1 / 82 | 6 / 5 / 82 |
| Mağaza bölgesi | 35 / 44 / 283 | 33 / 52 / 285 |
| Bina girişi | 36 / 11 / 91 | 25 / 20 / 102 |
| Toplam | 110 / 78 / 648 | 95 / 110 / 663 |
| Türkiye · 11 fotoğraf | 2 / 5 / 43 | 10 / 15 / 35 |
| Türkiye · ayrı 8 fotoğraf | 0 / 2 / 68 | 2 / 6 / 66 |
| ROD · 7 fotoğraf | 4 / 3 / 3 | 5 / 1 / 2 |

Ana testte 758 etiketten 54 tanesini her iki model de buldu. 56 etiketi yalnız 0.12, 41 etiketi yalnız 0.13 buldu. İki model de aynı 607 etiketi kaçırdı. 213 küçük koniden 0.12 ile 30, 0.13 ile 27 tanesi bulundu. Fotoğraflar kendi kaynakları içinde 5.000 defa eşli yeniden örneklendi. 0.13 eksi 0.12 için %95 aralıklar doğru sayısında −35 ile 4, yanlış işaret sayısında 5 ile 59 olarak hesaplandı.

| Sokak modelinin süresi | Mobil 0.12 | Mobil 0.13 |
| --- | ---: | ---: |
| Ortanca | 93 ms | 44,6 ms |
| 90. yüzdelik | 214 ms | 103,5 ms |

Her grupta ilk çalışan model kareden kareye değiştirildi. Tarayıcı 12 karelik gruplar arasında yeniden açıldı. Her grubun ilk çifti ve ana test dışındaki gruplar süre hesabından çıkarıldı. 221 çiftin 200 tanesinde 0.13 daha kısa sürdü. Paylaşımlı masaüstü ortamının yükü süreyi etkiler. Bu sayılar kamera, indirme, dosyayı açma, genel algılayıcı, derinlik veya AR süresini içermez.

### Cihazdaki örnekle farkı

**Canlı tanıma → Kamerasız hız testi** altında 0.12 ve 0.13’ü sırayla ölçebilirsin. Aynı yapay görüntüdeki 10 sürenin ortancası ve yalnızca son denemenin doğru, yanlış ve kaçan sayıları birlikte gösterilir. Son denemeden alınan sayılar 10 ile çarpılmaz. Tek dosyalık sürümün Chromium kontrolünde bu sahnedeki iki mavi koniyi 0.12 buldu. 0.13 iki koniyi kaçırdı ve bir yanlış koni işareti üretti. Tek yapay sahne, ana testin veya gerçek cihaz ölçümünün yerine geçmez.

### Python sonuçları

[Python ölçümünde](street13-test.json) Pillow özgün fotoğrafı doğrudan model boyutuna indirir. Tarayıcının farklı yeniden boyutlandırma işlemi nedeniyle iki ölçümün sayıları değişebilir. Karşılaştırmalar her ortamın kendi içinde yapılmalıdır.

| Fotoğraf grubu | Mobil 0.12 doğru / yanlış / kaçan | Mobil 0.13 doğru / yanlış / kaçan |
| --- | ---: | ---: |
| Trafik konisi | 33 / 17 / 192 | 26 / 38 / 199 |
| Çöp kutusu | 4 / 1 / 84 | 5 / 5 / 83 |
| Mağaza bölgesi | 38 / 48 / 280 | 33 / 51 / 285 |
| Bina girişi | 36 / 10 / 91 | 24 / 20 / 103 |
| Ana test toplamı | 111 / 76 / 647 | 88 / 114 / 670 |
| Türkiye · 11 fotoğraf | 2 / 3 / 43 | 8 / 15 / 37 |
| Türkiye · ayrı 8 fotoğraf | 0 / 3 / 68 | 2 / 4 / 66 |
| ROD · 7 fotoğraf | 4 / 3 / 3 | 5 / 1 / 2 |

213 küçük konide doğru sayısı 29’dan 21’e düştü. Ana testte doğru işaret sayısındaki fark için eşli %95 aralık −43 ile −4, yanlış işaret farkı için +12 ile +64 oldu. Türkiye’de ilk 11 fotoğrafta Mobil 0.13 altı mağaza ve iki giriş buldu. Bu grupta yanlış işaretlerin 15’i de mağazaydı. Ayrı sekiz fotoğrafta bir mağaza ve bir giriş bulundu. Bu küçük gruplardaki sonuçlar farklı şehirleri, hava koşullarını ve telefonları temsil etmiyor.

## Hareket deneyi

[Kaydırma ve yakınlaştırma deneyi](street13-sequences.json) testteki 268 fotoğrafın her birini beş farklı kadraja dönüştürür. 1.340 karede [uygulamanın zaman filtresi](../demo/street-temporal.mjs) çalıştırılır. İki kare arasında 500 ms varsayılır. Mağazalar için iki tutarlı gözlem aranır. Zayıf küçük koni ve çöp kutusu adaylarında ikinci kareyi bekleme seçeneği bu ölçümde açıktır. Girişlerde bu filtre çalışmaz. [0.12 ölçümü](adaptive-sequences.json) ile aynı fotoğraflar ve dönüşümler kullanıldı.

| Sınıf ve sürüm | Filtre öncesi doğru / yanlış | Filtre sonrası doğru / yanlış | En az bir defa bulunan etiket |
| --- | ---: | ---: | ---: |
| Koni · 0.12 | 183 / 105 | 176 / 99 | 69 → 65 / 225 |
| Koni · 0.13 | 149 / 180 | 139 / 135 | 56 → 52 / 225 |
| Çöp kutusu · 0.12 | 22 / 14 | 22 / 14 | 7 → 7 / 88 |
| Çöp kutusu · 0.13 | 22 / 29 | 22 / 29 | 10 → 10 / 88 |
| Mağaza · 0.12 | 182 / 211 | 120 / 109 | 58 → 43 / 318 |
| Mağaza · 0.13 | 166 / 239 | 104 / 139 | 52 → 39 / 318 |
| Giriş · 0.12 | 124 / 40 | 124 / 40 | 40 → 40 / 127 |
| Giriş · 0.13 | 117 / 75 | 117 / 75 | 36 → 36 / 127 |

Kare toplamları aynı nesnenin tekrarlarını içerir. Son sütunda her fotoğraftaki etiket yalnız bir kez sayılır. 0.13’te filtre, önceden bulunan dört koniyi ve 13 mağazayı beş görünümün tamamında eledi. İki koni daha geç gösterildi. Küçük engeller için ikinci kare onayı başlangıçta kapalıdır. Bu deneyde gerçek video, kamera gecikmesi, derinlik, konum takibi veya harita ölçülmedi.

## Kendi fotoğrafların ve yeniden üretim

**Kamera ve fotoğraf → Fotoğrafı etiketle** altında yalnızca tüm kutularını denetlediğin türleri seç. **Mobil 0.13 ve Mobil 0.12** ile tek kareyi karşılaştır. Birden fazla etiketli fotoğraf için [yerel saha değerlendirmesini](field-set.md) kullanabilirsin. Fotoğraflar depoya gönderilmez ve bu işlem eğitim başlatmaz.

[0.10 veri ve ortam hazırlığını](v0.10.md#yeniden-üretim) tamamlayın. Komutlar Bash içindir. [Tarayıcı kurulumu](../tests/README.md) yerel ONNX Runtime Web 1.23.2 dosyalarını ve Chromium’u gerektirir. Hareket deneyi uygulamanın JavaScript filtresini Node.js ile çalıştırır.

Yayımlanan modelleri tekrar ölçmek için aşağıdaki komutlar yeterlidir. Veri imzaları, 0.12 sonuçları ve model dosyaları denetlenir.

```bash
main=(--objects ml/data/objects/data.jsonl --facades ml/data/facades/data.jsonl --turkiye ml/data/turkiye/data.jsonl)
extra=(--cones ml/data/cones/data.jsonl --external ml/data/turkiye/external.jsonl)
export PYTHONPATH="$PWD/ml${PYTHONPATH:+:$PYTHONPATH}"
ORT=ml/work/js/node_modules/onnxruntime-web/dist
python ml/street13_eval.py --validation "${main[@]}" --output ml/work/street13-validation.json
python ml/street13_eval.py "${main[@]}" "${extra[@]}" --output ml/work/street13-test.json
python tests/street13_browser.py "${main[@]}" "${extra[@]}" --ort "$ORT" --output ml/work/street13-browser.json
python tests/adaptive_sequences.py --street13 "${main[@]}" "${extra[@]}" --output ml/work/street13-sequences.json
```

Eğitimi tekrarlamak için aynı komut penceresinde [0.10 eğitiminden](v0.10.md#yeniden-üretim) gelen ilk ağırlıkları ve önbelleği kullanın. Farklı donanım ve kütüphanelerde sonuçlar değişebilir.

```bash
python ml/compact_train.py "${main[@]}" --cache ml/work/mobile-cache --initial ml/work/compact/mobile.pt \
  --backbone ml/data/mobilenet.pth --street --seed 1313 --epochs 6 --schedule-epochs 6 --threads 3 --output ml/work/street
python ml/street13_select.py "${main[@]}" --model ml/work/street --backbone ml/data/mobilenet.pth \
  --weights ml/work/street13-weights.mjs --work ml/work/grid --report ml/work/street13-selection.json
```

Çıktılar `ml/work` içinde kalır. Yayımlanmış modeli değiştirmeden önce tüm `policy` alanlarını, ONNX özetini ve seçilen adayın puanlarını [seçim raporuyla](street13-selection.json) karşılaştırın. Uygulama ve Python aynı ayarları kullanır. Yalnızca ağırlık dosyasını değiştirmek yeterli olmaz.

## Lisans ve atıf

AtlasSense kaynak kodu [MIT](../LICENSE), eğitilen [algılama katmanı](../demo/street13-weights.mjs) [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/) ile sunulur. Atıfta AtlasSense, Muratcan Ateş, [proje adresi](https://github.com/muratcan-ates/AtlasSense), bu model kartı, [0.9 kaynak ve atıfları](v0.9.md#lisans-ve-atıf), [0.10 lisans bilgisi](v0.10.md#lisans-ve-atıf) ve [TorchVision lisansı](torchvision-LICENSE) korunmalıdır. [Ek Türkiye fotoğraflarının kaynakları](turkiye-external.jsonl) ayrı listelenir. Eğitim fotoğrafları dağıtıma dahil edilmez.
