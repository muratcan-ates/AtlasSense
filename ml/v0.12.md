# AtlasSense Mobil 0.12 · Seçici tarama

Mobil 0.12, [Mobil 0.9](v0.9.md) ve [Mobil 0.11](v0.11.md) ile aynı 384 × 384 MobileNetV3 Small ağını kullanır. Bu sürümde değişenler tarama bölgesinin seçimi, aynı koniye ait kutuların birleştirilmesi ve sabit adayların kabul kurallarıdır. Yeni eğitim veya ek model indirmesi yoktur. [Mobil 0.10](v0.10.md) ve [Ayrıntılı 0.7](v0.7.md) korunur.

**Kullanım sınırı** · Bu bir görsel araştırma prototipidir. Özellikle çöp kutularının ve küçük konilerin çoğu kaçıyor. Görüntüde boş kalan alanlar güvenli geçiş anlamına gelmez. Tabela, vitrin ve reklamlar karışabilir. İşletme adı, kapının açık olup olmadığı ve erişilebilirlik belirlenemez. Gerçek telefonda yürüyüş veya yönlendirme için doğrulanmadı.

## Nasıl çalışır?

1. [Tam kare taraması](../demo/mobile-detector.mjs) 48 × 48 hücreli bir çıktı üretir. [Kutular](../demo/mobile-head.mjs) için asgari model skorları konide 0,70, çöp kutusunda 0,72, mağazada 0,62 ve girişte 0,60’tır. Skorlar kalibre edilmiş olasılıklar değildir.
2. **Mağaza ve giriş** için aynı türde, en az 0,60 skorlu ve ilk kutuyla en az 0,35 kesişim / birleşim oranı (IoU) olan hücrelerin kutuları, skorlarının küpü ile ağırlıklandırılır. Mağaza kutusunun genişliği veya yüksekliği görüntünün ilgili boyutunun %8’inden küçükse en az 0,70 skor aranır. Girişte en az `min(3, 0.25 × 48² × genişlik × yükseklik)` kadar oy gerekir. Boyutlar görüntüye oranlıdır. İlk hücrenin oyu da sayılır. Birden çok hücre aynı kamera karesine aittir.
3. [Koni için bölge seçimi](../demo/adaptive-focus.mjs) sıfırdan başlayan 14–37. satırlarda, 0,60 üstü koni sinyallerini dört dikey şeritte toplar. Her hücrenin katkısı `max(0, logit − ln(1.5))` değeridir. Komşu iki şeridin en yüksek toplamı, sol, orta veya sağ yarıyı seçer. Eşitlikte önce orta, sonra sol tercih edilir. Bütün toplamlar sıfırsa ikinci tarama yapılmaz. Bu işlem tek başına koni işareti üretmez.
4. **Ek tarama** seçilen yarıda, yüksekliğin %30’u ile %80’i arasını kapsar. [Tam görüntüye geri taşınan](../demo/cone-focus.mjs) konilerde en az 0,72 skor ve en az bir eksende %8’den küçük boyut aranır. Yapay kesim sınırına %2’den yakın parçalar elenir. IoU değeri 0,35’i aşan bir eşleşmede iki kutunun koordinatları ortalanır, tam kare skoru korunur. Yeni konum başka bir koniyle aynı sınırı aşarsa değişiklik yapılmaz. Bir kutu bir kez oy verebilir. Çıktı en fazla 20 kutudur.
5. **Fotoğrafta** en çok bir bölge büyütülür. **Normal kamerada** ilk işlemden sonra süre 500 ms’yi geçtiyse ek tarama atlanır. Ek tarama başarısızsa tam kare sonuçları kalır. İki saniyeyi aşmış sonuç gösterilmez. **AR** yalnız tam kareyi kullanır. İsteğe bağlı hız ve fotoğraf karşılaştırmaları eksik taramayı başarılı ölçüm olarak saymaz.

## Tarayıcı karşılaştırması

[Çevrimdışı Chromium raporu](adaptive-browser.json) aynı 132 LVIS ve 110 CMP fotoğrafını, ayrıca Türkiye ve ROD gruplarını değerlendirir. 0.11 sonuçları önceki [tarayıcı raporuyla](cone-browser.json) aynı çıktı. Ana testte 0.12, 242 karenin 43 tanesinde ek bölge taradı. Sokak modeli ana testte 726 kez çalışırken seçici taramada 285 kez çalıştı.

| Tarayıcı · fotoğraf modu | Mobil 0.11 doğru / yanlış / kaçan | Mobil 0.12 doğru / yanlış / kaçan |
| --- | ---: | ---: |
| Trafik konisi | 35 / 26 / 190 | 33 / 22 / 192 |
| Çöp kutusu | 6 / 1 / 82 | 6 / 1 / 82 |
| Mağaza bölgesi | 41 / 48 / 277 | 35 / 44 / 283 |
| Bina girişi | 34 / 16 / 93 | 36 / 11 / 91 |
| Toplam | 116 / 91 / 642 | 110 / 78 / 648 |
| Türkiye · önceki 11 fotoğraf | 1 / 4 / 44 | 2 / 5 / 43 |
| Türkiye · ayrı 8 fotoğraf | 0 / 0 / 68 | 0 / 2 / 68 |
| ROD v4 · 7 fotoğraf | 4 / 3 / 3 | 4 / 3 / 3 |

213 küçük konide doğru sayısı 0.11 için 32, 0.12 için 30 oldu. Tüm sınıflardaki doğru sayısının farkı için eşli %95 aralık −21 ile +7, yanlış sayısının farkı için −28 ile +1,025 arasındadır. Bu grupta girişlerin daha fazlası bulundu. Mağazalarda ve küçük konilerde daha az doğru işaret üretildi. Türkiye grupları sahadaki başarıyı temsil edecek büyüklükte değildir.

| Yalnız sokak modeli · 221 çift | Mobil 0.11 | Mobil 0.12 |
| --- | ---: | ---: |
| Ortanca | 237,9 ms | 90,8 ms |
| 90. yüzdelik | 399,2 ms | 194,6 ms |

Her fotoğrafta çalışma sırası değiştirildi. 12 fotoğrafta bir tarayıcı yeniden açıldı. Her grupta ilk çift ve ana test dışındaki fotoğraflar süre hesabına katılmadı. 221 çiftin 219 tanesinde 0.12 daha kısa sürdü. İlk denemede 24 karelik gruplarla çalışan Chromium kapandı. Tamamlanan ölçüm 12 karelik gruplarla baştan yapıldı. Paylaşımlı masaüstü ortamındaki yük süreleri etkiler. Bu ölçüm kamera, model indirme, görüntü dosyasını açma, temel algılayıcı, derinlik ve AR sürelerini içermez.

## Doğrulama ve test ayrımı

[Doğrulama raporu](adaptive-validation.json) 117 LVIS ve 100 CMP fotoğrafına ek olarak Türkiye’den beş doğrulama fotoğrafını ayrı gösterir. Koni sinyal eşiği, kırpım eşiği, bölge konumu ve örtüşen kutuları birleştirme kararı doğrulama görüntülerine göre seçildi. Mağaza kutularında boyut, girişlerde destekleyen hücre sayısı denendi. Kurallar test ölçümlerinden önce sabitlendi. Aynı doğrulama kümesine tekrar bakılması fazla iyimser sonuç verebilir.

| Doğrulama grubu | Mobil 0.11 doğru / yanlış | Mobil 0.12 doğru / yanlış |
| --- | ---: | ---: |
| LVIS · koni | 34 / 18 | 32 / 12 |
| LVIS · çöp kutusu | 8 / 6 | 8 / 6 |
| CMP · mağaza | 30 / 37 | 31 / 32 |
| CMP · giriş | 24 / 6 | 28 / 3 |
| Türkiye · mağaza | 0 / 1 | 3 / 1 |
| Türkiye · giriş | 0 / 0 | 0 / 0 |

[Python testi](adaptive-test.json) için özgün görüntüler doğrudan model boyutuna küçültülür. Tarayıcıda önce uzun kenar en fazla 640 piksele düşer. Bu nedenle iki deneyin sonuçları farklı olabilir. Her ikisi de yalnızca incelenen türleri puanlar. Her etiket aynı sınıfta en az 0,50 IoU sağlayan en fazla bir tahminle eşleşir. Kırpım seçiminde etiket bilgisi kullanılmaz. Test dosyalarının ve etiketlerin imzaları ile 0.11 sonuçları denetlenir. Bu fotoğraflar geçmiş sürümlerde de kullanıldı.

| Python · ana test | Mobil 0.11 doğru / yanlış / kaçan | Mobil 0.12 doğru / yanlış / kaçan |
| --- | ---: | ---: |
| Trafik konisi | 38 / 20 / 187 | 33 / 17 / 192 |
| Çöp kutusu | 4 / 1 / 84 | 4 / 1 / 84 |
| Mağaza bölgesi | 39 / 44 / 279 | 38 / 48 / 280 |
| Bina girişi | 34 / 16 / 93 | 36 / 10 / 91 |
| Toplam | 115 / 81 / 643 | 111 / 76 / 647 |
| Türkiye · önceki 11 fotoğraf | 1 / 4 / 44 | 2 / 3 / 43 |
| Türkiye · ayrı 8 fotoğraf | 0 / 1 / 68 | 0 / 3 / 68 |
| ROD v4 · 7 fotoğraf | 4 / 3 / 3 | 4 / 3 / 3 |

Ana testte 242 fotoğrafın 38’inde ek bölge seçildi. Küçük konilerde 213 etiketten bulunanların sayısı 34’ten 29’a geriledi. Mağazada doğrulama kazancı tekrarlanmadı. Kaynak içinde fotoğrafları eşli yeniden örnekleyerek hesaplanan %95 aralıklar toplam doğru sayısındaki fark için −18 ile +9, yanlış sayısındaki fark için −22 ile +10 arasındadır. İki fark için de aralık sıfırı içerir.

## Aynı nesne hareket sırasında kaç kez görüldü?

[Kaydırma ve yakınlaştırma deneyi](adaptive-sequences.json) 268 fotoğrafın her birinden beş görünüm üretir. Ardışık kareler arasında 500 ms varsayılır. [Uygulamadaki filtre](../demo/street-temporal.mjs) bu kutulara uygulanır. İki karede tutarlı mağaza işareti aranır. Çöp kutusu ve konide düşük skorlu bazı küçük kutular için isteğe bağlı ikinci kare onayı açılır. [Önceki deneydeki](temporal-obstacles.json) koni ölçümü de aynı 132 LVIS fotoğrafını ve aynı hareketleri kullanır.

| Sınıf ve sürüm | Filtre öncesi doğru / yanlış | Filtre sonrası doğru / yanlış | En az bir defa bulunan farklı etiketler |
| --- | ---: | ---: | ---: |
| LVIS · koni 0.11 | 189 / 126 | 183 / 121 | 71 → 68 / 225 |
| LVIS · koni 0.12 | 183 / 105 | 176 / 99 | 69 → 65 / 225 |
| LVIS · çöp kutusu 0.12 | 22 / 14 | 22 / 14 | 7 → 7 / 88 |
| CMP · mağaza 0.12 | 182 / 211 | 120 / 109 | 58 → 43 / 318 |
| CMP · giriş 0.12 | 124 / 40 | 124 / 40 | 40 → 40 / 127 |

Kare toplamlarında tekrarlar sayılır. Son sütunda bir etiket en fazla bir kez sayılır. Mobil 0.12’de ikinci kare kontrolü dört koninin tamamen kaçmasına ve üç koninin daha geç gösterilmesine yol açtı. Koniler ve çöp kutuları için bu ayar başlangıçta kapalıdır. Mağaza doğrulaması 15 farklı mağaza etiketinin kaçmasına yol açtı. Girişlere zaman filtresi uygulanmadı. Deney gerçek video, telefon hızı, konum kararlılığı veya derinlik doğruluğu ölçmez.

## Yeniden üretim

[Ortamı ve veri kümelerini](v0.10.md#yeniden-üretim) hazırlayın. [Tarayıcı kontrolleri](../tests/README.md) için yerel ONNX Runtime dosyaları, hareket deneyi için Node.js gerekir. Aşağıdaki komutlar Bash içindir.

```bash
main=(--objects ml/data/objects/data.jsonl --facades ml/data/facades/data.jsonl --turkiye ml/data/turkiye/data.jsonl)
extra=(--cones ml/data/cones/data.jsonl --external ml/data/turkiye/external.jsonl)
python ml/adaptive_eval.py --validation "${main[@]}" --output ml/work/adaptive-validation.json
python ml/adaptive_eval.py "${main[@]}" "${extra[@]}" --output ml/work/adaptive-test.json
python tests/adaptive_sequences.py "${main[@]}" "${extra[@]}" --output ml/work/adaptive-sequences.json
python tests/cone_browser.py --adaptive "${main[@]}" "${extra[@]}" --ort "$ORT" --output ml/work/adaptive-browser.json
```

## Lisans ve atıf

Kaynak kod [MIT](../LICENSE). [Mobil ağırlıklar](../demo/mobile-weights.mjs) içinde AtlasSense’in eğitilmiş algılama katmanı [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/) kapsamındadır. [TorchVision lisansı](torchvision-LICENSE), [önceki model, veri ve atıflar](v0.9.md#lisans-ve-atıf), [ek Türkiye fotoğraflarının kaynakları](turkiye-external.jsonl) ve [0.10 lisans bilgisi](v0.10.md#lisans-ve-atıf) geçerliliğini korur.
