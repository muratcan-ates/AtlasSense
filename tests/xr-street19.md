# 0.19 · Sokaktaki işaretleri izleme deneyi

Bir çöp kutusu, bir bina girişi veya bir mağaza cephesi için iki konum üretilirse haritada kaç kare fazladan işaret kalıyor? Yan yana duran iki gerçek hedef ayrı kalıyor mu? [Betik](xr_street19.mjs), bu soruları aynı yapay gözlemleri [0.18](https://github.com/muratcan-ates/AtlasSense/commit/cda1f62e980443b39cdd5fbabf926e18ee01e6ef) ve 0.19 sürümlerinin `SemanticMap` koduna vererek sınar. [Sayısal sonuçlar](xr-street19.json) her sahneyi ayrı gösterir.

**Kareler, konumlar, nesne kutuları ve derinlikler yapaydır.** Deneyde RGB görüntüsü, görsel eşleştirme, nesne tanıma ağı veya gerçek telefondan gelen sensör verisi yoktur. Sonuçlar haritalama kodunun bu girdilere verdiği yanıtı gösterir. Sokaktaki hata sıklığını, cihaz hassasiyetini veya güvenli geçişi ölçmez.

## Sonuçlar

**Standart 0,35 eşiğiyle aynı boydaki kutular elendiğinde sonuç değişmedi.** Her iki sürümde 672 gözlemin 528'inde doğru güncel konum bulundu. Yüksek skorlu kaymış kutu seçilirse daha doğru olan kutu haritaya hiç ulaşmaz. Yeni eşleştirme kodu bu kaybı gideremedi.

| Girdi | Doğru güncel konum 0.18 | Doğru güncel konum 0.19 | Fazla işaretli kare 0.18 | Fazla işaretli kare 0.19 |
| --- | ---: | ---: | ---: | ---: |
| Aynı boyda kutular, standart eleme | 528/672 | 528/672 | 0/560 | 0/560 |
| Küçük ek kutu, standart eleme | 193/240 | 238/240 | 79/240 | 0/240 |
| Doğrudan haritaya, eleme atlandı | 614/672 | 646/672 | 119/560 | 0/560 |

Küçük ek kutu elemeden geçince fark ortaya çıktı. Çöp kutusunda doğru güncel konum sayısı 42'den 80'e, girişte 73'ten 80'e çıktı. Mağazada iki sürümde de 78/80 gözlem doğruydu. 0.18'deki 79 fazla işaretli karenin 40'ı giriş, 39'u mağaza sahnesindeydi. 0.19'da iki sınıfta da bu sayı sıfırdı. Böylece tek bir doğru işaretin yanında kalan ikinci işaretler de hesaba katıldı.

**Geniş mağaza cephesinde bir gerileme var.** Standart elemenin atlandığı ve iki eş boyutlu kutunun ilk kareden itibaren verildiği mağaza sahnesinde 12 cm içindeki doğru güncel konum sayısı 39/40’tan 23/40’a düştü. 0.18 iki kutuyu ayrı ayrı gösterebildiği için aynı karede hem doğru hem fazla işaret üretebiliyordu. 0.19 tek işaret gösterdi. Aralarında yaklaşık 23 cm olan iki ölçümün ortak bölgesindeki konum, gürültüyle birlikte bazı karelerde 12 cm sınırını aştı. Bu deneyde ek işareti kaldırmak konumun doğru olduğunu garanti etmiyor.

**İlk karede puan sırasını tersine çevirdik.** İlk sonuçlara baktıktan sonra eklediğimiz `wrongFirst` kontrolünde üç başlangıç sahnesindeki kaymış kutunun yalnız ilk karedeki puanını 0,84’ten 0,95’e çıkardık. Küçük kutu deneyi yine 193/240 ve 238/240, doğrudan harita deneyi 614/672 ve 646/672 verdi. Standart elemede iki sürüm de 538/672 verdi. Fazla işaretli kare sayıları tabloda gösterilenlerle aynıydı. Bu ek koşul da geliştirme sırasında kullanıldı.

Diğer sınamalar iki sürümde aynı sonucu verdi. Komşu iki nesnenin birlikte görüldüğü 87 karenin 84'ünde iki işaret de doğru ve günceldi. 76 görünmeme anının hepsinde eski konum korundu. Yedi dönüşten beşinde aynı numara ilk karede güncellendi. İki mağaza dönüşü ikinci ölçümü bekledi. Çöp kutusu 36 cm kaydırıldığında her iki sürüm de yeni konum için bir kare bekledi. Mağaza ile girişin merkezlerinin çakıştığı karma sahnede 113 gözlemin 112'si doğru ve günceldi.

## Yeniden çalıştırma

Depo kökünde Node.js ile `node tests/xr_street19.mjs` komutu mevcut sürümü sınar. 0.18 commit'i yerel Git geçmişindeyse aynı dizinde Bash ile iki sürüm karşılaştırılabilir. İkinci sürüm belirtilen klasörden JavaScript modülü olarak çalışır. Yalnızca güvenilir kaynak kullanın.

```bash
base=$(mktemp -d)
git archive cda1f62e980443b39cdd5fbabf926e18ee01e6ef demo | tar -x -C "$base"
node tests/xr_street19.mjs "$base/demo"
```

## Deney düzeni

Her sahne boş bir haritada başlar. 40 kare 250 ms aralıkla alınır. Her analiz 30 ms sonra tamamlanır. Telefon yatayda ±58 cm, ileri yönde ±14 cm, düşeyde ±4 cm hareket eder ve ±8° döner. Kameranın kaydedilen yatay konumuna en fazla 9 mm, açısına 0,17° hata eklenir. Derinlik, dünya koordinatlarında z = −3,5 m düzlemindeki kesişimden hesaplanır ve en fazla 9 mm değişir. Yüzey kesintisizdir. Örtülme yalnızca kutunun verilmemesiyle canlandırılır. Kutuların en ve boyu o andaki merkez derinliğiyle yaklaşık hesaplanır. Merkezi yatayda en fazla 7 mm, düşeyde 6 mm sapar.

| Sınıf | En × boy | İkinci kutunun yatay kayması | İki ayrı nesnenin merkez aralığı |
| --- | ---: | ---: | ---: |
| Çöp kutusu | 54 × 88 cm | 14 cm | 60 cm |
| Giriş | 96 × 198 cm | 18 cm | 105 cm |
| Mağaza cephesi | 210 × 230 cm | 23 cm | 236 cm |

Her sınıf için aşağıdaki dört sahne kullanılır. Kare sayımı sıfırdan başlar.

- **Başlangıçta çift kutu** (`cold`). 0–25. karelerde ikinci kutu eklenir.
- **İzleme sırasında çift kutu** (`warm`). 5–25. karelerde ikinci kutu eklenir.
- **Kayıptan dönüş** (`return`). 8–23. karelerde hedef görünmez. Yeniden görüldüğü ilk iki karede kutu 7,5 cm sağa kayar.
- **Komşular** (`pair`). İkinci nesne 4. karede gelir. Birinci nesne 13–19. karelerde görünmez.

İki ek sahneden birinde çöp kutusu 20. karede 36 cm kayar (`bin-move`). Diğerinde mağaza ve giriş aynı merkezde, çöp kutusu 147 cm soldadır. 13–19. karelerde yalnız giriş kaybolur (`shop-mixed`). Bu son sahne farklı sınıfların birbirini silmesini sınar.

İkinci kutunun yatay kaymasına en fazla 6 mm dalgalanma eklenir. Asıl kutunun skoru 0,88'dir. İkinci kutunun skoru kare numarası üçün katıysa 0,84, diğer karelerde 0,95'tir. Tek numaralı karelerde kutuların sırası tersine döner. Ana deneyde ilk karede doğru kutunun skoru daha yüksektir. Ek kontrolde bu sıra tersine çevrilir.

### Aynı sahnelerin üç tekrarı

1. **Doğrudan haritaya** (`injected`). 14 sahne, 560 kare. İki büyük kutu da izleyiciye verilir. Algılayıcının normal eleme adımı atlanır. Bu deney, aynı hedefe ait iki kutu da haritaya ulaştığında ne olduğunu sınar.
2. **Standart elemeden sonra** (`afterSuppression`). Aynı 560 karede her iki sürüm için aynı [kutu eleme işlevi](../demo/street-head.mjs) uygulanır. Aynı sınıfta kesişim alanının birleşim alanına oranı (IoU) 0,35'i aşınca düşük skorlu kutu elenir.
3. **Küçük ek kutu** (`smallDuplicate`). Sadece altı çift kutu sahnesi, 240 kare. Ek kutunun merkezine dokunulmadan eni ve boyu ayrı ayrı %55'e indirilir. Kutu eleme yeniden uygulanır. Betik bütün küçük kutuların eşiği geçerek kaldığını denetler. Geçerli derinlik örneği bulunması yine gerekir. Özellikle küçük çöp kutusunda yoğun derinlik örneklemesi önceki kareden ipucu gerektirebilir.

Bu tekrarlar aynı sahneleri kullandığından bağımsız gözlemler gibi toplanmamalıdır. Ana deneyin girdileri ilk karşılaştırmadan önce sabitlendi. Ek puan deneyi sonradan eklendi. İkisi de bağımsız bir saha doğrulaması değildir.

## Ölçüler

- **Doğru güncel konum** (`correctCurrent`). O karede kutusu verilen her nesne için aynı sınıfta, gerçek merkeze en çok 12 cm uzaklıkta güncel işaret aranır. Tek hedefe iki kutu düşse de payda yalnız bir artar. Bir sınıftaki hedeflerin kabul bölgeleri kesişmez. Bekleyen veya eski işaret başarı sayılmaz.
- **Fazla işaretli kare** (`extraFrames`). Görünmeyenler dahil tüm hedeflerin sayısından fazla işaret vardır. Eski bir işaret birçok kareyi etkileyebilir. Bu sayı benzersiz hataların sayısını vermez. `extraCurrentFrames` yalnızca o anda görülen hedefleri ve güncel işaretleri kıyaslar.
- **Eşleşmemiş işaretli kare** (`unmatchedFrames`). Sınıf ve 12 cm ölçütüyle bire bir eşleşemeyen en az bir işaret vardır. Güncel işaret önce seçilir. `matchedRmseCm` yalnızca doğru güncel eşleşmelerin ortalama karesel hatasının kareköküdür. Kaybolan veya 12 cm sınırını aşan işaretleri dışarıda bırakır.
- **Konumun hatırlanması** (`remembered`). Görünmeyen hedefin son eşleşen numarası eski işaret olarak doğru yerde durur. `recovered` aynı numarayı ilk dönüş karesinde güncel ve doğru konumda arar. `slotChanges` konumla eşleşen işaret numarasının değişimini sayar. Bunlar oturuma özgü numaralardır.
- **Komşular** (`both`). İki aynı sınıf hedefin kutularının birlikte verildiği karelerde ikisinin de doğru ve güncel olması gerekir.

## Kadraj sınırı ve yakın eşleşmeler

Kamera kaydırılırken görüntüde kalan parçanın ortası sabit bir cephe üzerinde hareket eder. Birim testinde genişliği 2 m olan yüzey 2 m uzaklıktadır. Sanal kamera 0 ile 1,9 m arasında kayar. Kırpma yatay veya köşegendir. Ters sırada da aynı kareler işlenir. 0.19’da tam görüntü varken oluşturulan tek işaret kesik kutuyla yer değiştirmez. Başlangıçta görüntü kesikse ilk tam kareler beklenir. [Birim testleri](../demo/street-view.test.mjs) diğer kenarları, kararsız gözlemleri, kayıp derinliği ve oturum sıfırlamasını da içerir.

- **Kadraj** · Çöp kutusu, giriş veya mağaza kutusu ile herhangi bir görüntü kenarı arasındaki boşluk o eksenin %0,2’si veya daha azsa nesne yalnız görüntüde bildirilir. Eski işaretin zaman damgası yenilenmez. Kısmi ölçüm mağaza için art arda iki geçerli kare koşulunu keser.
- **Yinelenen tespitler** · Aynı sınıfta 10 cm’den yakın konumlar için önceki genel kural korunur. 10 cm’den 25 cm’ye kadar olan ek kontrolde eksenel derinlik farkı en çok 12 cm olmalı, kutular her iki boyutta birbirinin en az yarısı kadar olmalıdır. Kesişimin birleşime oranı en az 0,40 olmalı ya da bu oran en az 0,20 iken küçük kutunun en az %78’i örtülmelidir. Görünümler belirgin biçimde farklıysa ek birleştirme yapılmaz. İki ayrı bilinen konuma 10 cm içinde tekil olarak uyan kutular korunur.
- **İlk ölçümde kararsızlık** · Biri daha önce ölçülmüş bir konuma açıkça uymayan iki benzer kutu için puan farkı en çok 0,10 ise ikisini kapsayan dikdörtgenin merkezi değerlendirilir. Derinlik örneklerinin iki kutunun kesişim alanına sığması, ölçümün iki konuma da en fazla 25 cm ve derinliklerinin ikisine de en fazla 8 cm uzak olması gerekir. Destek yoksa ilk sıradaki gerçek ölçüm kullanılır. Her iki durumda da “İki tespit, konum belirsiz” bilgisi verilir. Görünüm öğrenilmez ve onay düğmesi açılmaz. Bağımsız bir gözlem geldiğinde geçici konumun yerini alır.
- **Eşitliğe yakın konumlar** · Öncelik güncel 3B konum ve sınıftadır. Mesafe farkı 12 cm’den azsa en çok 20 cm uzaklıktaki bir adayın son 8 saniyeden en az iki uyumlu görünümü olmalıdır. En fazla dört özet kullanılır. Diğer yakın adayların her biri en az iki kez görülmüş, tüm görünümleri belirgin biçimde farklı ve mesafesi en çok 35 cm olmalıdır. Her iki yönde aynı seçim gerekir. Görünümle seçilen kayıt yeni konum örneği veya görünüm özeti öğrenmez. Bir durak için tekrar bağımsız ölçümler ve kullanıcı onayı gerekir.
- **Kesintiden dönüş** · Son ölçümün üzerinden 1,5 saniyeden fazla geçtiğinde iki uyumlu görünüm, son konuma ve son ham gözleme en çok 10 cm farkla dönen nesnenin işaretini ilk karede sabit tutmaya yardımcı olabilir. Kalıcı bir kaymada yeni ölçümler konumu değiştirebilir. Mağaza için ardışık ölçüm kontrolü her durumda önce çalışır.

## Gerçek fotoğraflarda görünüm

[Ölçüm betiği](appearance19_smoke.py), [model veri hazırlama komutlarıyla](../ml/README.md) oluşturulan üç yerel listeyi kullanır. Toplam 153 fotoğrafın 89’unda hedef sınıflardan en az biri işaretlidir. LVIS test bölümünde 68 çöp kutulu fotoğraf, iki Türkiye grubunda 8 ve 13 fotoğraf yer alır. Önceden etiketlenmiş kutular modele sorulmadan, skor 1 verilerek değerlendirilir. Fotoğraflar büyütülmeden uzun kenarı en fazla 640 piksele indirilir. [Sonuç dosyasında](xr-appearance19.json) yalnız toplu sayılar bulunur.

```sh
python tests/appearance19_smoke.py --objects ml/data/objects/data.jsonl \
  --external ml/data/turkiye/external.jsonl --extra ml/data/turkiye14/external14.jsonl
```

| Sınıf | Etiketli kutu | Kenarda kesilen | Görünüm özeti alınan | Kadraj kontrolünden sonra özet | Karşılaştırılabilen çift |
| --- | ---: | ---: | ---: | ---: | ---: |
| Çöp kutusu | 88 | 21 | 30 | 26 | 2/24 |
| Giriş | 21 | 2 | 5 | 4 | 0/4 |
| Mağaza cephesi | 102 | 32 | 41 | 31 | 23/410 |
| Toplam | 211 | 55 | 76 | 61 | 25/438 |

**Bu sayılar görünüm bilgisinin hangi sıklıkta elde edilebildiğini ölçer.** Görünüm özetine gerek kalmadan da geçerli derinlik ve tekil konumla takip yapılabilir. Kenardaki 55 kutu için 3B işaret güncellemesi yapılmaz. Anlık renk özeti olmayan diğer tam kutular geometrik eşleştirmeye katılabilir.

Her çift aynı fotoğrafta aynı sınıftan iki ayrı etikettir. Bunlar mutlaka iki farklı fiziksel nesne değildir. Karşılaştırılabilen 25 çiftin 3’ü benzer, 14’ü kararsız, 8’i farklı bulundu. Özellikle giriş çiftlerinin hiçbirinde karşılaştırma yapılamadı. Bu deneyde kareler arasında aynı nesnenin kimliği, telefon pozu ve gerçek 3B konum bulunmadığından takip doğruluğu çıkarılamaz.

### Görüntü işleme ve saklama

[Özet çıkarıcı](../demo/street-appearance.mjs) kapak, giriş üstü veya tabela bölgesiyle orta ve yan bölgeleri örnekler. Renk tonu ve göreli parlaklık üçer değerle, nesne türü bir değerle temsil edilir. Bir kutuda en fazla 144 piksel örneklenir. Çok küçük, karanlık veya ayırt edici özellik taşımayan kutularda sonuç boş olabilir. [Karşılaştırmada](../demo/street-view.mjs) uzaklık en çok 0,20 ise benzer, en az 0,55 ise farklı kabul edilir. Bu değerler olasılık değildir.

Koni ve diğer üç sınıf toplamda en fazla 20 bölge için ortak bir kamera kopyası kullanır. Geçici piksel tamponu okuma sonrasında temizlenir. Görünüm özetleri yalnız oturum içindeki eşleştirmede kullanılır. Kişilere görünüm özeti çıkarılmaz. Görüntü, renk değerleri ve tespit kutuları hafıza sarayına kaydedilmez.
