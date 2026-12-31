# AtlasSense Mobil 0.15 · Küçük koni

Bu sürüm, küçük trafik konilerini bulmak ve yanlış işaretleri azaltmak için görüntünün küçük parçalarını inceleyen bir sinir ağı ekler. [0.13’ün algılayıcısı](v0.13.md) ile [0.14’ün filtresi](v0.14.md) korunur. Yalnızca küçük koni adaylarının seçimi ve kutuları değişir. Sokak modeli başlangıçta kapalıdır.

**Kullanım sınırı** · Gerçek konilerin büyük bölümü gözden kaçıyor. İşaretin görünmemesi yolun açık olduğunu göstermez. Bu araştırma prototipi yürüme, yönlendirme veya geçiş güvenliği için doğrulanmadı. Ekrandaki skorlar güvenlik olasılığı değildir.

## Uygulamada deneme

1. **Kamera ve fotoğraf → Fotoğrafı etiketle** altında bir fotoğraftaki tüm konileri işaretleyin. Modeli çalıştırmadan önce kutuları belirlemek sonuca göre seçim yapma riskini azaltır.
2. **Mobil 0.15 ve Mobil 0.14** çiftini seçip **İki mobil modeli karşılaştır** düğmesine basın. İlk çalıştırmada ONNX Runtime Web yüklenir. Kullanıcının fotoğrafı cihazda işlenir.
3. Küçük koniler için iki sürümün de bulduğu, yalnız birinin bulduğu ve ikisinin de kaçırdığı kutuları inceleyin. Aynı fotoğrafı **Mobil 0.15 ve Mobil 0.13** çiftiyle de deneyebilirsiniz. Karşılaştırma sonucu hafıza sarayına otomatik eklenmez.

[Çok fotoğraflı yerel ölçüm](field-set.md) için `python ml/field_eval.py ml/work/field/data.jsonl --street15` komutunu kullanın.

## Koni kararı

- 256 × 256 tam kare ve en fazla bir ek alan önceki sürümle aynıdır. Normal kamerada ilk geçiş 500 ms’yi aşarsa ek alan atlanır. AR’de yalnız tam kare kullanılır. Bu süre bütün işlemin ne kadar süreceğini garanti etmez.
- [Aday üretimi](street15_candidates.py) tam kare ve varsa yakın tarama hücrelerinde 0,24’ten başlayan koni sinyallerini inceler. Yakın taramadaki yapay kenarlara değen parçalar elenir. Mevcut bir koniyle veya daha yüksek skorlu bir adayla kesişim / birleşim oranı (IoU) 0,35’i aşan kutular atılır. En çok 16 ek aday denenir. Tek başına zayıf sinyal ekranda işaret oluşturmaz.
- Kutu genişliği veya yüksekliği ilgili görüntü boyutunun %8’inden küçükse aday incelenir. Değerlendirmede aynı kural **gerçek etiket** boyutuna uygulanır. Küçük tahminler bazen daha büyük bir gerçek etikete eşleşebilir.
- [Yerel doğrulayıcı](../demo/cone15.mjs) orijinal 256 piksellik kareden kutunun iki katı genişlik ve yükseklikte bir alanı 24 × 24 piksele örnekler. Sınırda son piksel tekrarlanır. Görünüm ve yatay yansıması birlikte değerlendirilir. Yansımanın yatay konum düzeltmesi ters çevrilir. Kamera görüntüsü yeniden okunmaz. RGB kopyası 192 KiB, küçük modelin ana çalışma dizileri yaklaşık 17 KiB tutar. Bu diziler işlem sonunda temizlenir.
- [Tarayıcı](../demo/street15.mjs) ve [Python](street15_policy.py) için birleşik değer, ilk koni skorunun logit değeri ile ağın iki sınıflandırma çıktısının ortalamasının toplamıdır. 0.14’ün tuttuğu küçük konilerde alt sınır −2,5’tir. 0.14’ün elediği veya yeni önerilen küçük koniler için birleşik değer en az 2,0 olmalıdır.
- Ağ ayrıca dört konum düzeltmesi üretir. Her değer −0,45 ile 0,45 arasına sıkıştırılır. Merkez farkı kutu boyutuna göre, genişlik ve yükseklik farkı logaritmik ölçekte uygulanır. Mevcut konilerde düzeltmenin yarısı, diğerlerinde dörtte biri kullanılır. Mevcut bir kutudaki düzeltme başka bir koniyle 0,35’in üzerinde örtüşürse özgün kutu korunur. İkincil konilerde bu sınır aşılırsa yeni aday elenir. Geri kazanılan işaretler 0,60–0,65 aralığında ikincil skor alır. Mevcut işaretler önceliklidir. En fazla 20 sonuç döner.
- Çöp kutusu, mağaza ve girişler 0.14 ile aynı kurallardan geçer. Görüntüde bir koni bulmak, derinliğin veya 3B konumun doğru olduğunu kanıtlamaz.

## Eğitim ve seçim

[Öğrenme betiği](cone15_train.py) 220 LVIS ve 1 Türkiye eğitim görüntüsü kullandı. Bunlar daha önce eğitim için ayrılmış ve koniler yönünden incelenmiş görüntülerdir. [Temel model](../demo/street13-weights.mjs) değişmedi. Yeni [katsayı dosyası](../demo/cone15-weights.mjs) 31.496 bayttır.

| Eğitim | Görünüm | 24 × 24 parça | Tur | Üç doğrulama grubunda koşulları sağlayan ayar |
| --- | ---: | ---: | ---: | ---: |
| Standart | 663 | 13.493 | 20 | 62 / 720 |
| Genişletilmiş | 1.326 | 25.112 | 25 | 0 / 720 |

[Standart eğitimde](cone15-training.json) her orijinal kareye iki yakınlaştırma ve pozlama çeşidi eklendi. Hedef çevresinde kaydırılmış ve boyutu değiştirilmiş kutular ile gerçek ağ önerileri birlikte kullanıldı. Genişletilmiş eğitimde fotoğraf başına üç görünüm daha üretildi. Üç evrişim katmanından sonra iki tam bağlı katman çalışır. İki sınıflandırma hedefi en iyi IoU eşleşmesine göre belirlenir. Konum hatası nesne sinyaliyle ağırlıklandırılır. Ağırlıklar çıktı kanalı başına ölçekle işaretli 8 bit tam sayıya dönüştürülür. Hesaplama sırasında kayan noktalı değerler kullanılır.

[Ayar seçimi](street15-selection.json) için aynı 49 doğrulama fotoğrafının üç görünümü kullanıldı. Bunlar bağımsız üç veri kümesi sayılmaz. Test grubuna geçmeden önce eşikler ve katsayılar sabitlendi. Aday ayar her grupta 0.14’ün bulduğu bütün etiketleri korumalı ve daha az yanlış işaret üretmeliydi. Uygun ayarlar arasından orijinal gruba üç ağırlık, değiştirilen gruba bir ağırlık vererek doğru sayısı eksi yanlış sayısının 1,5 katı en yüksek olan seçildi. Tarayıcı boyutlandırması ayrı bir önkoşuldu.

| Doğrulama grubu | 0.14 doğru / yanlış | 0.15 doğru / yanlış | 0.14’ten kayıp |
| --- | ---: | ---: | ---: |
| 49 fotoğraf, Pillow | 19 / 8 | 27 / 7 | 0 |
| Aynı grubun 196 ışık ve kadraj çeşidi | 43 / 63 | 76 / 57 | 0 |
| 49 fotoğraf, Chromium boyutlandırması ve Python çıkarımı | 18 / 8 | 25 / 7 | 0 |

Bu tabloda sadece koniler değerlendirildi. [Tüm doğrulama sınıfları](street15-validation.json) için ana grupta 68 doğru ve 46 yanlış işaret, 76 doğru ve 45 yanlış işarete dönüştü. Doğrulama sonuçları geliştirme sırasında kullanıldı.

## İki farklı kabul kuralı

**Mobil 0.15 · Küçük koni** yukarıdaki seçimle sabitlenen ayardır. Tarayıcıda ana testin ilk sonuçlarında yanlış işaretler 87’den 89’a çıktı. Bunun ardından **Mobil 0.15 · Sıkı koni** seçeneğini ekledik. Sıkı seçeneğin aynı gruptaki sonuçları keşif amaçlıdır. Sonradan seçilmiş bir ayarın başarısını bağımsız olarak kanıtlamaz.

Sıkı seçenekte ek koni adayları için özgün parçanın ve yatay yansımasının her birinde nesne çıktısı en az ln(19), konum uyumu çıktısı en az sıfır olmalıdır. Bunlar ağın ham çıktılarıdır. Yansıma ikinci bir gözlem sayılmaz. Önceden kabul edilen kutulara uygulanan eleme ve düzeltme kuralları iki seçenekte de aynı kalır. Ek kontrol, örtüşen kutular elenmeden önce uygulandığı için iki sürüm her zaman iç içe sonuç kümeleri üretmeyebilir. [Sıkı doğrulama](strict15-validation.json) ana grupta 74 doğru, 45 yanlış işaret ve 0 kayıp verdi.

Canlı kamera, temel algılayıcı ve sokak modelinden gelen adayları birleştirir. [Birleştirme sırasında](../demo/live-models.mjs) 20 işaretlik liste sınırı aşılırsa ikincil koniler yalnızca diğer sonuçlardan kalan yerleri doldurur. Bu, yeni adayların mevcut bir mağazayı veya temel modelden gelen bir işareti sırf liste doluluğu yüzünden elemesini önler. Önceki aşamadaki koni elemesi, konum düzeltmesi ve zamana bağlı kontroller hâlâ kayba yol açabilir.

## Fotoğraf sonuçları

Ana grupta 132 LVIS ve 110 CMP fotoğrafında 758 etiket var. Trafik konisi için incelenmiş 63 fotoğrafta 225 koni bulunuyor. 213 tanesi küçük. Her fotoğrafta yalnız incelenmiş türler değerlendirilir. Tahminler skora göre sıralanır. Aynı türde, IoU en az 0,50 olan bir etiket en çok bir kez eşleştirilir. Yanlış işaretler, incelenen türlerde eşleşmeyen tahminlerdir. Her sürüm için aynı fotoğraftaki **aynı etiketleri** takip ediyoruz. [Eşleşme raporları](street15_metrics.py) bulunan ve kaybedilen nesnelerin satır ve kutu sıralarını da saklar.

### Masaüstü Chromium

| Sürüm | Küçük koni / 213 | Bulma oranı | Tüm koniler / 225 | Yanlış koni | Tüm doğru / 758 | Tüm yanlış |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 0.13 | 27 | %12,7 | 31 | 33 | 95 | 110 |
| 0.14 | 20 | %9,4 | 24 | 23 | 79 | 87 |
| [0.15](street15-browser.json) | 35 | %16,4 | 40 | 25 | 95 | 89 |
| [0.15 Sıkı](strict15-browser.json) | 28 | %13,1 | 33 | 22 | 88 | 86 |

**0.14’ün bulduğu 79 etiketin tamamı her iki seçenekte de korundu.** Standart seçenek 15’i küçük 16 koni, sıkı seçenek 8’i küçük 9 koni ekledi. Küçük konilerdeki artış sırasıyla 7,0 ve 3,8 yüzde puan. Ana testte hâlâ 178 ve 185 küçük koni kaçtı. Çöp kutusu, mağaza ve giriş işaretleri aynı kaldı.

**0.13 ile karşılaştırma** farklı bir soruyu yanıtlar. Standart seçenek 0.13’ün bulduğu 95 etiketin 82’sini korudu, 13’ünü kaybetti ve 13 başka etiket buldu. Önceki 27 küçük koninin 23’ü korundu, 4’ü kayboldu ve 12 yeni küçük koni bulundu. Sıkı seçenek 95 etiketten 80’ini ve 27 küçük koniden 21’ini korudu.

### Python ve ONNX Runtime

| Sürüm | Küçük koni / 213 | Tüm koniler / 225 | Yanlış koni | Tüm doğru / 758 | Tüm yanlış |
| --- | ---: | ---: | ---: | ---: | ---: |
| 0.13 | 21 | 26 | 38 | 88 | 114 |
| 0.14 | 17 | 22 | 28 | 75 | 93 |
| [0.15](street15-test.json) | 31 | 37 | 26 | 90 | 91 |
| [0.15 Sıkı](strict15-test.json) | 26 | 32 | 23 | 85 | 88 |

İki seçenek de 0.14’ün bulduğu 75 etiketi korudu. Python özgün fotoğrafı Pillow ile yeniden boyutlandırır. Tarayıcı önce uzun kenarı en çok 640 piksel olan bir tuval oluşturur, ardından modele uygun boyuta geçer. Küçük bir kutudaki birkaç piksel farkı eşleşmeyi değiştirebilir. İki ortamın sonuçlarını ayrı tutuyoruz.

### Değişimin belirsizliği ve süre

Her kaynaktaki fotoğraf çiftleri 5.000 kez yeniden örneklendi. Tabloda **yeni sayı eksi 0.14 sayısı** ve parantez içinde yaklaşık %95 aralık yer alır. Yanlışlar için eksi değer azalma gösterir. Sıkı sonuçların aralığı, ana testten sonra karar verilmesinin yaratabileceği yanlılığı hesaba katmaz.

| Ortam | Doğru farkı | Yanlış farkı | Yanlışın azaldığı / arttığı fotoğraf |
| --- | ---: | ---: | ---: |
| Tarayıcı · Standart | +16 (+7 … +27) | +2 (−3 … +8) | 3 / 5 |
| Tarayıcı · Sıkı | +9 (+3 … +17) | −1 (−5 … +3) | 3 / 2 |
| Python · Standart | +15 (+7 … +25) | −2 (−8 … +3) | 5 / 3 |
| Python · Sıkı | +10 (+4 … +18) | −5 (−10 … 0) | 6 / 1 |

Küçük koniler daha çok bulundu. **Yanlış işaretlerde tutarlı bir düşüş gösterilemedi.** Her iki tarayıcı koşusunda da 242 fotoğrafın 39’unda yakın tarama yapıldı. 0.13 ve 0.14 sonuçlarının arşivdeki sayılarla ve tarama bölgeleriyle eşleşmesi zorunlu tutuldu.

| Masaüstünde ayrı koşular | 0.14 ortanca | Yeni ortanca | 0.14 yüzde 90 | Yeni yüzde 90 | Yeni daha hızlı |
| --- | ---: | ---: | ---: | ---: | ---: |
| Standart | 31,1 ms | 41,6 ms | 65,9 ms | 88,5 ms | 45 / 221 |
| Sıkı | 46,0 ms | 64,4 ms | 101,6 ms | 135,4 ms | 56 / 221 |

[Çevrimdışı tarayıcı testi](../tests/street15_browser.py) aynı karede tarama sırasını değiştirir. Her partinin ilk çifti, model yükleme, fotoğraf çözme ve 0.13 kontrolü zamanlamaya girmez. Yüzde 90 sütunu ölçümlerin %90’ının altında kaldığı süreyi verir. Sistem yükü koşular arasında değişti. Her satırı kendi 0.14 ölçümüyle karşılaştırın. Telefonda hız, enerji tüketimi veya canlı kamera kare hızı ölçülmedi.

## Ayrı fotoğraflar

İki kabul kuralı belirlendikten sonra [14 yeni Commons fotoğrafı](traffic15.md) hazırlandı. Etiketler modelin tahminlerine bakılmadan yapay zekâ ile oluşturuldu. Bağımsız insan kontrolü yapılmadı. İki karede koni yok. Diğer 12 karede 25’i küçük 34 koni var. Bu küçük ve amaçlı örneklemle ülke veya sokak geneline ilişkin çıkarım yapılamaz. [Rapor](street15-fresh.json) yalnız konileri değerlendirir.

| Ortam | Sürüm | Küçük koni / 25 | Tüm koniler / 34 | Yanlış | 0.14’ten kayıp |
| --- | --- | ---: | ---: | ---: | ---: |
| Tarayıcı | 0.14 | 11 | 17 | 8 | — |
| Tarayıcı | 0.15 | 16 | 22 | 9 | 0 |
| Tarayıcı | 0.15 Sıkı | 13 | 19 | 9 | 0 |
| Python | 0.14 | 13 | 17 | 10 | — |
| Python | 0.15 | 16 | 22 | 9 | 0 |
| Python | 0.15 Sıkı | 15 | 21 | 8 | 0 |

Önceki sürümlerdeki 11, 8 ve [13 fotoğraflık](turkiye14.md) Türkiye grupları yalnız mağaza ve girişler için karşılaştırıldı. Tarayıcıda 0.14 ve iki 0.15 seçeneği 168 etiketten 20’sini buldu ve 19 yanlış işaret üretti. ROD v4 grubunda 7 büyük koninin 5’i bulundu, 1 yanlış işaret çıktı. Bu gruplar ana test ve hız sayılarının dışında kalır.

## Hareket deneyi

[Hareket deneyi](../tests/street15_sequences.py) her fotoğraftan kaydırma ve yakınlaştırma ile 500 ms arayla gösterilen beş görünüm üretir. Python tahminleri tarayıcıdaki gerçek takip kodundan geçirilir. Zayıf küçük engelleri bir sonraki karede doğrulama seçeneği bu deneyde açıktır. Uygulamada başlangıçta kapalıdır.

Aşağıda koni yönünden incelenmiş 63 LVIS sahnesinin sonuçları var. Farklı koni sayısı en az bir karede bulunan özgün etiketleri sayar. Son sütun aynı nesnenin farklı karelerdeki eşleşmelerini ayrı ayrı sayar.

| Sürüm | Takip öncesi farklı koni | Takip sonrası farklı koni | Takip sonrası korunan / kayıp / eklenen | 315 karede takip sonrası doğru / yanlış |
| --- | ---: | ---: | ---: | ---: |
| 0.14 | 48 | 47 | — | 124 / 108 |
| [0.15](street15-sequences.json) | 68 | 61 | 46 / 1 / 15 | 170 / 99 |
| [0.15 Sıkı](strict15-sequences.json) | 65 | 59 | 46 / 1 / 13 | 154 / 90 |

Her iki ayar da takipten önce ve sonra 0.14’e göre bir koniyi kaybetti. Sabit fotoğraflardaki kayıpsız sonuç hareket deneyine tam olarak taşınmadı. Aynı işlem ROD grubunda 5 etiketi korudu. Bunlar gerçek telefon videosunu, yürüme sırasında oluşan hareket bulanıklığını, derinliği veya 3B harita konumlarını sınamaz.

## Yeniden üretim

[Önceki sürümün veri ve ortam hazırlığını](v0.14.md#yeniden-üretim) tamamlayın. [Tarayıcı deneyi](../tests/README.md) için Chromium, Playwright ve yerel ONNX Runtime Web 1.23.2 dosyaları, hareket deneyi için Node.js gereklidir. Aşağıdaki komutlar depo kökünde Bash ile çalışır. Yeni görseller yalnız ilk indirmede ağ kullanır. Dosya özeti değişirse hazırlık durur.

```bash
export PYTHONPATH="$PWD/ml${PYTHONPATH:+:$PYTHONPATH}"
ORT=ml/work/js/node_modules/onnxruntime-web/dist
main=(--objects ml/data/objects/data.jsonl --facades ml/data/facades/data.jsonl --turkiye ml/data/turkiye/data.jsonl)
extra=(--cones ml/data/cones/data.jsonl --external ml/data/turkiye/external.jsonl --extra ml/data/turkiye14/external14.jsonl)
mkdir -p ml/work
for profile in street15 strict15; do
  flags=()
  if [[ "$profile" == strict15 ]]; then flags=(--strict); fi
  python ml/street15_eval.py "${flags[@]}" --validation "${main[@]}" --output "ml/work/$profile-validation.json"
  python ml/street15_eval.py "${flags[@]}" "${main[@]}" "${extra[@]}" --output "ml/work/$profile-test.json"
  python tests/street15_browser.py "${flags[@]}" "${main[@]}" "${extra[@]}" --ort "$ORT" --output "ml/work/$profile-browser.json"
  python tests/street15_sequences.py "${flags[@]}" "${main[@]}" "${extra[@]}" --output "ml/work/$profile-sequences.json"
done
python ml/traffic15.py ml/data/traffic15 --download
python tests/street15_fresh.py --manifest ml/data/traffic15/traffic15.jsonl --ort "$ORT" --output ml/work/street15-fresh.json
```

Paketle gelen katsayılarla ölçüm yapmak için eğitim gerekmez. Eğitimi ve standart ayar seçimini de tekrarlamak için aynı terminalde aşağıdaki komutları kullanın. Bu çalışmada standart ağın tekrar eğitiminden aynı baytlar elde edildi. İşlemci ve kütüphane sürümleri sonucu etkileyebilir.

```bash
python ml/cone15_train.py "${main[@]}" --module ml/work/cone15-weights.mjs --output ml/work/cone15-training.json
cmp demo/cone15-weights.mjs ml/work/cone15-weights.mjs
python ml/cone15_train.py --extended "${main[@]}" --module ml/work/extended.mjs --output ml/work/extended.json
python tests/cone15_calibrate.py --standard ml/work/cone15-weights.mjs --extended ml/work/extended.mjs "${main[@]}" --ort "$ORT" --output ml/work/street15-selection.json
cmp ml/street15-selection.json ml/work/street15-selection.json
```

## Lisans ve atıf

Kaynak kodu [MIT](../LICENSE) lisanslıdır. AtlasSense’in [koni ağı](../demo/cone15-weights.mjs), [0.14 filtresi](../demo/street14-filter.mjs) ve [0.13 algılama katmanı](../demo/street13-weights.mjs) [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/) ile sunulur. Atıfta AtlasSense, Muratcan Ateş, [proje](https://github.com/muratcan-ates/AtlasSense), bu kart, [önceki atıflar](v0.14.md#lisans-ve-atıf) ve [TorchVision lisansı](torchvision-LICENSE) korunmalıdır. [Ek koni fotoğraflarının kaynak ve lisansları](traffic15.md) ayrı tutulur. Fotoğraf dosyaları uygulamaya veya depoya eklenmez.
