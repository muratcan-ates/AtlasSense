# AtlasSense 0.16 · Hareketli görüntüde küçük koniler

AtlasSense 0.16, [Mobil 0.15’in](v0.15.md) bulduğu trafik konilerinden hangilerinin o karede gösterileceğine karar veren isteğe bağlı bir takip filtresi içerir. Telefon kamerasındaki görüntüyü yeniden taramaz. Tek fotoğrafın, çöp kutularının, mağazaların, girişlerin ve AR derinlik ölçümlerinin tanıma kuralları değişmedi.

**Kullanım sınırı** · Gerçek koniler gözden kaçabilir, geç görünebilir veya yanlış işaretlenebilir. İşaret bulunmaması yolun açık olduğunu göstermez. Testler yürüyüş, güvenli geçiş veya metrik 3B konum doğruluğunu ölçmez.

## Uygulamada deneme

- **Kamera izni vermeden** · **Canlı tanıma → Videoda konileri karşılaştır → Video seç → Karşılaştırmayı başlat**. Cihazın desteklediği, yarım saniyeden uzun bir MP4 veya WebM kullanın. En fazla 64 MiB ve ilk sekiz saniye işlenir. Her 500 ms’de bir, toplam en fazla 16 kare alınır. Mobil 0.15 standart tarama, her karede bir kez çalışır. Her iki takip kuralı aynı çıktıyı alır.
- **Sonucu okuma** · **0.15 ham** takip öncesi, **0.15 tekrar** eski ikinci kare kontrolü, **0.16 takip** yeni filtre sonucudur. Aynı koni farklı karelerde tekrar sayılabilir. Düz çizgi gösterilen, kesik çizgi o karede elenen adayı belirtir. Metin listesi konumu ve gösterim durumunu da belirtir. Etiketsiz videonun işaret sayısından doğruluk hesaplanmaz.
- **Normal kamera** · **Deneysel sokak modelini de kullan** seçeneğini açın. **Mobil 0.15 · Küçük koni** veya **Mobil 0.15 · Sıkı koni** seçip **0.16 · Küçük koniler için uyarlamalı takibi dene** kutusunu işaretleyin. Bu işlem genel kareler arası kontrolü de açar. Genel kontrolü kapatmak yeni seçeneği de kapatır. Yeni özellik varsayılan olarak kapalıdır.
- **Gizlilik** · İlk kullanımda çalışma dosyaları indirilir. Video cihazda çözülür, oynatılmaz ve sunucuya gönderilmez. Kareler ve işaretler yalnızca inceleme sırasında bellekte bulunur. Temizle düğmesi, pencereyi gizleme, inceleme bölümünü kapatma, başka sekmeye geçme ve kamera başlatma incelemeyi sonlandırır. Sonuçlar hafıza sarayına aktarılmaz.

## Nasıl çalışır?

1. [Önceki algılayıcı](../demo/street15.mjs) tam karede ve varsa bir ek bölgede koni arar. Takip istendiğinde koni doğrulama ağının zaten hesapladığı iki ham değer, nesne ve konum uyumu, o kare için saklanır. Kutuların koordinatları ve skorları değişmez.
2. [Eşleştirme](../demo/cone-track.mjs) yalnızca koniler arasında yapılır. Kutu genişlikleri ve yükseklikleri ayrı ayrı en az 2/3 oranında benzemelidir. Önceki kare en çok 750 ms eski olabilir. Adaylar kesişim / birleşim oranı (IoU) büyükten küçüğe sıralanır. 0,15’in altındaki örtüşme kullanılmaz. Eski ve yeni kutular en fazla bir kez eşleştirilir.
3. Önceki eşleştirmede kullanılmamış kutular bir kare daha tutulabilir. Aradaki iki adımın her biri en çok 750 ms, toplam süre en çok 1.100 ms olmalı. Bir kare aralıklı eşleşme en az 0,45 IoU gerektirir. Geçmişteki kutu ekrana yeniden çizilmez. Geçerli bir yeni tespit yoksa gösterim de yoktur.
4. [Kamera belleği](../demo/street-temporal.mjs) yalnızca kutu geometrisi, çerçeve boyutları, sınıf ve zaman tutar. Zamanın geri gitmesi, aynı zamanın tekrarı, boyut değişimi, sürenin aşılması ve oturumun sonlandırılması eşleştirme geçmişini keser. Birbirine yakın koniler karışabilir. Bu işlem sürekli fiziksel kimlik atamaz.
5. Skoru en az 0,78 olanlar, her iki boyutu da görüntünün en az %8’i olanlar veya bir boyutu en az %16 olanlar beklemez. Alt kenarı görüntünün %90’ına ulaşan veya göreli ters derinlik değeri 0,75–1 arasında olan kutular da beklemez. Bu sınırlar mesafe ölçümü değildir.
6. Diğer koniler için [öğrenilmiş karar](../demo/cone16-rule.mjs) görüntüdeki skor, ikincil aday bilgisi, alan, piksel en boy oranı ve şekil sapması, kenara yakınlık, alt kenar, önceki kutuyla örtüşme, doğrudan ve bir kare aralıklı eşleşme bilgisi ile iki ham ağ değerini kullanır. Bu 12 özellikten ağırlıklı toplam ve sabit terim hesaplanır. Sonuç olasılık değildir.

| Geçmişten destek | 0,72 ve üstü | 0,72 altı |
| --- | ---: | ---: |
| Yok | −2,5 | 2 |
| Önceki karede 0,15 ≤ IoU < 0,30 | −2,5 | 0 |
| Önceki karede IoU ≥ 0,30 veya geçerli bir kare aralıklı eşleşme | −2,5 | −2 |

Tablo yalnızca doğrudan gösterilmeyen, iki ağ çıktısı da bulunan kutular için geçerlidir. Ağırlıklı toplam en az belirtilen değer olmalıdır. Ağ değerleri bulunmazsa skor en az 0,72 veya geçmişten gelen geçerli örtüşme en az 0,30 olmalıdır. Eski kontrol, zayıf küçük konilerde yalnız bir önceki karede 0,30 örtüşme arıyordu. Yeni kontrol güçlü kanıtla tek karede zayıf bir adayı gösterebilir, tekrarlanan şüpheli kutuyu da gizleyebilir.

## Eğitim ve karar seçimi

[Veri ve lisanslar](video16.md) altı ayrı gerçek videodan **104 kare** içerir. Geliştirme ve test kayıtları sahne ve eser sahibi bakımından ayrıldı. Seçimler ve kutular ilgili grubun tahminleri görülmeden yapay zekâ ile hazırlandı. Bağımsız insan incelemesi yapılmadı. Küçük, örtülü ve kadrajın sınırındaki nesnelerde etiket hatası olabilir.

[Eğitim betiği](../tests/cone16_fit.py) 221 eğitim fotoğrafından beşer yapay kaydırma ve yakınlaştırma karesi ile üç gerçek videonun 58 karesini kullandı. Geliştirme kliplerinde gece çekimi, yol çalışması ve Berlin’deki bir yarış var. Algılayıcı ve koni ağı sabit tutuldu. Koni adayları skor sırasına göre aynı karedeki etiketlerle bire bir eşleştirildi. Koni ağı çıktısı bulunan 1.436 aday eğitime alındı. En az 0,50 IoU ile eşleşen 1.022 aday olumlu örnek sayıldı. 46 aday gerçek video karelerinden, diğerleri yapay hareketten geldi. Öğrenilen bileşen, L2 katsayısı 12 olan lojistik regresyondur.

[Karar seçimi](cone16-selection.json) için 49 farklı doğrulama fotoğrafında beşer kare kullanıldı. Aynı fotoğraflar parlaklık 0,8 ile çarpılarak ve daha hızlı kaydırılarak yeniden işlendi. Bu iki koşul birbirinden bağımsız değildir. İlk denemelerde yalnız kutu geometrisi ve skoru kullanan kurallar da incelendi. Zayıf ışıkta doğru nesneler kaybolduğundan koni ağının iki çıkışı da eklendi.

Son 540 ayar arasından 40 tanesi, her iki koşulda da eski kontrolün bulduğu tüm konileri korudu, en az aynı sayıda doğru kare eşleşmesi sağladı ve yanlış sayısını artırmadı. Uygun adaylar arasında iki koşulun toplamında **4 × farklı koni + doğru kutu − 2 × yanlış kutu − ilk görünümü geciken koni** en yüksek olan seçildi. Eşitlikte arama alanı sırasına göre büyük eşikler tercih edildi. Ağırlıklar ve eşikler test sonuçları açılmadan sabitlendi.

| Doğrulama | 0.15 tekrar · koni / doğru / yanlış | 0.16 takip · koni / doğru / yanlış |
| --- | ---: | ---: |
| [Normal kaydırma](cone16-validation.json) | 31 / 97 / 49 | 32 / 102 / 46 |
| Karartma ve hızlı kaydırma | 21 / 44 / 50 | 22 / 52 / 48 |

[Geliştirme videoları](cone16-development.json) eğitime katıldığı için bağımsız ölçüm sayılmaz.

## Gerçek videoların test kareleri

Test grubu birbirinden ayrı üç kayıttan 500 ms aralıklarla alınan 46 karedir. Altı koni Boston’da araç içinden, 13 koni bisiklet yarışı sırasında görülüyor. Brugge’deki yol çalışmasında koni etiketi yok. 19 farklı koni için toplam 105 görünür kutu etiketlendi. Etiketin genişliği veya yüksekliği görüntünün ilgili boyutunun %8’inden küçükse küçük sayılır. 104 kutu bu gruptadır.

**Farklı koni** aynı kayıt içinde en az bir kez eşleşen bir etikettir. **Doğru** eşleşme ve **yanlış** işaret ise tüm kareler boyunca sayılır. Tahminler her karede skora göre sıralanır. Bir etikete en fazla bir tahmin atanır. Eşleşme için IoU en az 0,50 olmalıdır. İşaretin kaybolup tekrar görünmesi, koninin fiziksel olarak yer değiştirdiğini kanıtlamaz.

[Test programı](../tests/temporal16_eval.py) eski ve yeni takibe aynı kutuları verir. Yalnızca tahminler, görüntü boyutu ve zaman yazılıma iletilir. Etiketler daha sonra değerlendirilir. Aynı karede çıktı kümesinin girişten seçildiği, kutuların değiştirilmediği ve diğer sınıfların sonuçlarının aynı kaldığı denetlenir.

### Python ve ONNX Runtime

| Algılayıcı ve takip | Farklı koni / 19 | Doğru / 105 | Küçük doğru / 104 | Yanlış |
| --- | ---: | ---: | ---: | ---: |
| [Standart](cone16-video.json) · Takipsiz | 15 | 58 | 57 | 28 |
| Standart · 0.15 tekrar | 12 | 42 | 41 | 23 |
| Standart · 0.16 takip | 14 | 50 | 49 | 21 |
| [Sıkı](strict16-video.json) · Takipsiz | 14 | 53 | 52 | 26 |
| Sıkı · 0.15 tekrar | 12 | 42 | 41 | 22 |
| Sıkı · 0.16 takip | 14 | 50 | 49 | 20 |

Her iki algılayıcıda da eski kontrolün bulduğu 12 koni ve 42 doğru kare eşleşmesi korundu. İki ek koni bisiklet yarışından geldi. Sekiz ek doğru kare eşleşmesinin tamamı küçük kutulardı. Eski kontrole göre iki koni ilk kez daha erken görüldü. Daha geç bulunan ortak koni yoktu.

Standart takipsiz çıktıya göre yeni takip bir koniyi tamamen kaybetti. Bir diğerini ilk kez 1 saniye sonra gördü. İşaret kaybolduktan sonra hedef görünür kalırken geri geldiği durumları da saydık. Standart ayarda bu kesinti sayısı eski tekrarda 5, yeni takipte 6 oldu. Bir veya daha fazla yanlış kutunun bulunduğu kare sayısı ikisinde de 12 kaldı. Toplam yanlışın azalması her karede doğru sonuç alınacağını göstermez.

### Masaüstü Chromium ve ONNX Runtime Web

[Tarayıcı ölçümü](cone16-browser.json) videodan önceden çıkarılmış aynı RGB karelerini tam taramayla işledi. [Test kodu](../tests/temporal16_browser.py) en çok 12 karelik gruplarda algılayıcıyı çalıştırır ve takipten önce kareleri özgün sırasıyla yeniden birleştirir. Aynı karede iki tarama seçeneğinin seçtiği yakın bölge ve Chromium ile Node.js’in takip kararları denetlenir. Tarayıcı tuvalindeki piksel örneklemesi Python’dan farklı sonuç verebilir. Bu ölçümde canlı kamera süre sınırı, video çözme süresi, derinlik ve AR yoktur.

| Algılayıcı ve takip | Farklı koni / 19 | Doğru / 105 | Küçük doğru / 104 | Yanlış |
| --- | ---: | ---: | ---: | ---: |
| Standart · Takipsiz | 15 | 60 | 59 | 28 |
| Standart · 0.15 tekrar | 12 | 44 | 43 | 22 |
| Standart · 0.16 takip | 14 | 53 | 52 | 21 |
| Sıkı · Takipsiz | 14 | 55 | 54 | 26 |
| Sıkı · 0.15 tekrar | 12 | 44 | 43 | 20 |
| Sıkı · 0.16 takip | 14 | 52 | 51 | 19 |

**Standart** · Yeni takip, eski kontrolün bulduğu 12 koniyi ve 44 doğru eşleşmenin tamamını korudu. İki farklı koni daha buldu. Eklenen dokuz doğru eşleşmenin hepsi küçük konilerdi. Önceden bulunan hiçbir koni daha geç görünmedi. İşaret kesintisi sayısı altıda kaldı. Takipsiz sonuçla karşılaştırıldığında bir koni tamamen kaçtı ve bir diğeri bir saniye geç göründü.

**Sıkı** · Eski kontrolün bulduğu 12 koni ve 44 doğru eşleşme korundu. İki koni ve sekiz doğru eşleşme eklendi. Önceden bulunan hiçbir koni daha geç görünmedi. Kesinti sayısı altıdan yediye çıktı. Takipsiz sıkı modelin bulduğu 14 farklı koni korundu, bunlardan biri bir saniye geç göründü.

Standart ayarda aşağıdaki her üçlü sırasıyla farklı koniyi, karelerin toplam doğru eşleşmelerini ve yanlış işaretleri verir.

| Kayıt | Kare | Farklı etiket | Takipsiz | 0.15 tekrar | 0.16 takip |
| --- | ---: | ---: | ---: | ---: | ---: |
| boston | 12 | 6 | 3 / 14 / 10 | 3 / 13 / 6 | 3 / 14 / 6 |
| rutas | 10 | 13 | 12 / 46 / 18 | 9 / 31 / 16 | 11 / 39 / 15 |
| bruges | 24 | 0 | 0 / 0 / 0 | 0 / 0 / 0 | 0 / 0 / 0 |

Bu deneyde yalnızca iki kayıt koni içeriyor. Ardışık kareler birbirinden bağımsız örnekler sayılmaz. Farklı yol, ışık, kamera ve yürüme koşullarında benzer sonuçlar alınacağı henüz gösterilmedi. Turuncu levha ya da bariyer için yeni bir nesne sınıfı eğitilmedi.

## Hareket deneyi

[Standart](cone16-test.json) ve [sıkı](strict16-test.json) ayarla ayrıca 63 LVIS, 7 ROD ve [14 Commons fotoğrafından](traffic15.md) beşer görüntü üretildi. Kamera hareketini taklit eden bu denemede de adım 500 ms. Bunlar farklı karelere dönüştürülmüş sabit fotoğraflardır. Önceki sürümün LVIS ve ROD kayıtları yeniden üretilmeden ölçüm geçerli sayılmaz.

| Girdi ve ayar | Takipsiz · farklı / doğru / yanlış | 0.15 tekrar | 0.16 takip |
| --- | ---: | ---: | ---: |
| LVIS · Standart | 68 / 194 / 129 | 61 / 170 / 99 | 65 / 178 / 94 |
| LVIS · Sıkı | 65 / 172 / 112 | 59 / 154 / 90 | 63 / 164 / 84 |
| ROD · İki ayar da | 5 / 19 / 11 | 5 / 19 / 11 | 5 / 19 / 11 |
| Commons · Konili 12 fotoğraf, standart | 28 / 110 / 32 | 27 / 100 / 26 | 28 / 104 / 21 |
| Commons · Konili 12 fotoğraf, sıkı | 27 / 106 / 28 | 26 / 99 / 25 | 27 / 102 / 20 |
| Commons · Konisiz iki fotoğraf, iki ayar da | 0 / 0 / 7 | 0 / 0 / 6 | 0 / 0 / 5 |

LVIS’te iki seçenek de eski tekrar kontrolünün bulduğu bütün etiketleri korudu ve dört farklı koni ekledi. Takipsiz sonuçla karşılaştırıldığında standart ayarda üç, sıkı ayarda iki koni kaybedildi. Konisiz iki şantiye fotoğrafının on görünümünde beş yanlış işaret kaldı. Aynı yanıltıcı nesne birkaç karede tekrar görülebilir.

## Yeniden üretim

[0.15 ortamı ve fotoğraf listeleri](v0.15.md#yeniden-üretim), [video hazırlığı](video16.md#yerel-hazırlık) ve [tarayıcı testleri](../tests/README.md) için belirtilen bağımlılıkları hazırlayın. Aşağıdaki komutlar depo kökünde Bash içindir. FFmpeg ile doğrulanmış kareler ve ONNX Runtime Web dosyaları yereldeyken çıkarım çevrimdışı çalışır. Yeniden eğitim isteğe bağlıdır. Betik PyTorch dahil önceki eğitim bağımlılıklarını kullanır.

```bash
export PYTHONPATH="$PWD/ml${PYTHONPATH:+:$PYTHONPATH}"
ORT=ml/work/js/node_modules/onnxruntime-web/dist
main=(--objects ml/data/objects/data.jsonl --facades ml/data/facades/data.jsonl --turkiye ml/data/turkiye/data.jsonl)
extra=(--cones ml/data/cones/data.jsonl --external ml/data/turkiye/external.jsonl --extra ml/data/turkiye14/external14.jsonl --traffic ml/data/traffic15/traffic15.jsonl)
mkdir -p ml/work
python ml/video16.py ml/data/video16 --fold train --download
dev=ml/data/video16/train.jsonl
python tests/cone16_fit.py "${main[@]}" --development-video "$dev" --module ml/work/cone16-rule.mjs --output ml/work/cone16-selection.json
cmp ml/work/cone16-rule.mjs demo/cone16-rule.mjs
python tests/temporal16_eval.py --validation "${main[@]}" --output ml/work/cone16-validation.json
python tests/temporal16_eval.py --development-video "$dev" --output ml/work/cone16-development.json
```

Bu çalışmada yeniden eğitimle 242 baytlık aynı katsayı dosyası elde edildi. Donanım ve kütüphane sürümleri sayısal sonuçları etkileyebilir. Değerlendirme betikleri depodaki katsayıları okur.

```bash
python ml/video16.py ml/data/video16 --fold test --download
video=ml/data/video16/data.jsonl
for profile in cone16 strict16; do
  flags=()
  if [[ "$profile" == strict16 ]]; then flags=(--strict); fi
  python tests/temporal16_eval.py "${flags[@]}" --video "$video" --output "ml/work/$profile-video.json"
  python tests/temporal16_eval.py "${flags[@]}" --test "${main[@]}" "${extra[@]}" --output "ml/work/$profile-test.json"
done
python tests/temporal16_browser.py --video "$video" --ort "$ORT" --output ml/work/cone16-browser.json
```

## Lisans ve atıf

Kod [MIT](../LICENSE) lisanslıdır. [Takip katsayıları](../demo/cone16-rule.mjs) ve AtlasSense tarafından eğitilen önceki algılama katmanları [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/) ile sunulur. Dağıtımda AtlasSense, Muratcan Ateş, [proje](https://github.com/muratcan-ates/AtlasSense), bu kart, [önceki kaynak ve atıflar](v0.15.md#lisans-ve-atıf) ve [video atıfları](video16.md#kaynaklar-ve-lisanslar) korunmalıdır. Video ve kare dosyaları projeye dahil edilmez.
