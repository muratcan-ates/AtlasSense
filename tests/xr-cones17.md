# WebXR · Hareketli kamerada koni takibi

[Deney betiği](xr_cones17.mjs) aynı görüntü kutularını, kamera dönüşümlerini ve derinlik örneklerini iki ayrı `SemanticMap` sürümüne verir. Sürüm 0.16 için kullanılan [kaynak kodu](https://github.com/muratcan-ates/AtlasSense/commit/c5421193dfee8986405bbc0bd0a2206887b822fc) sabittir. Betik kamera, video, sinir ağı veya internet gerektirmez.

**Bunlar yapay 3B sahnelerdir.** Ölçüm, verilen gözlemlerden oturum haritasının nasıl güncellendiğini sınar. Gerçek telefonda nesne tanıma, konum hassasiyeti, kullanıcı hareketi ve güvenli geçiş sonuçları çıkarılamaz.

## Yeniden çalıştırma

Depo kökünde Node.js ile `node tests/xr_cones17.mjs` çalıştırılabilir. Önceki sürümün kodu yerel Git geçmişinde varsa iki sürüm aşağıdaki komutlarla karşılaştırılabilir. Betik ikinci klasördeki JavaScript modülünü yükler. Yalnızca güvenilen kaynak kodunu kullanın.

```sh
base=$(mktemp -d)
git archive c5421193dfee8986405bbc0bd0a2206887b822fc demo | tar -x -C "$base"
node tests/xr_cones17.mjs "$base/demo"
node tests/xr_cones17.mjs "$base/demo" --holdout
node tests/xr_cone_tiles.mjs "$base/demo"
```

## Koni kararları

[3B takip kodu](../demo/semantic-map.mjs) nesne tanıyıcının verdiği kutuyu, ölçüm anındaki kamera matrisini ve aynı kareye ait derinliği kullanır. Her ölçüm oturumun yerel koordinatlarına dönüştürülür. Görüntüde bir kutunun soldan sağa kayması, nesnenin hareket ettiğini tek başına göstermez.

1. **Bir karedeki kopyalar** · Koni merkezleri 10 cm’den yakınsa veya 25 cm’den yakın olup kutularının kesişim / birleşim oranı (IoU) en az 0,25 ise ortak ölçüm kabul edilir. Derinlikler ayrışsa bile IoU en az 0,70 ve kameradan bakışları 4°’den yakınsa yine aynı kontrol uygulanır. Farklı kayıtlı konilerle 10 cm içinde ayrı ayrı eşleşen kutular korunur. İki kutudan yalnızca biri önceki konumla uyuşuyorsa o tercih edilir. Aksi hâlde skor sırası kullanılır. Koni dışındaki sınıflarda önceki 10 cm kuralı sürer.
2. **Yakın komşu** · Aynı türün iki eski işareti arasında eşitliğe yakın ölçüm konumu değiştirmez. Önceden izlenen tek bir koninin yanına ikinci aday geldiğinde eski işaret açıkça ilk ölçüme ait olmalıdır. Merkezler en az 25 cm ve görüş açıları en az 4° ayrı olmalıdır. Koni kutularında en fazla 0,12 IoU kabul edilir. İkinci ölçüm bir öncekiyle 10 cm içinde uyuşursa yeni numara verilebilir. Bir sonraki tutarlı gözlemden önce kaybolursa bellekte tutulmaz.
3. **Kısa kesinti** · Son 1,5 saniyede kararlı hâle gelmiş bir koninin yeni ölçümü hem eski işaretin hem de son ham ölçümün 20 cm yakınındaysa ilk dönüşte eski konum korunabilir. Daha uzun kesintilerde bu sınır 10 cm’dir. Uyumlu ham ölçümler yenilendikçe en fazla beş gözlem arasından toplam uzaklığı düşük olan gerçek bir nokta seçilir. Kayıp kare kendi başına konumu veya ömrü yenilemez.
4. **Aynı yönde büyük derinlik sıçraması** · 65 cm’lik olağan eşleştirme alanı dışında kalan bir ölçüm, görünmeyen eski koniyle 4°’den yakın doğrultudaysa hemen yeni işaret açılmaz. Önceden kararlı, tek bir eski koni ve tek bir yeni gözlem bulunmalıdır. Aynı numarayla taşınma için mesafe farkı en fazla 1,5 m, yeni kameradan ölçülen büyük / küçük eksenel derinlik oranı en az 1,18 olmalıdır. Kamera izdüşümüyle düzeltilen görünür en ve boyun her biri beklenen yönde %8’den fazla değişmeli, derinlikle hesaplanan boyutların büyük / küçük oranı en fazla 1,15 olmalıdır. Bu koşulları karşılayan iki ölçüm en fazla 1,5 saniye arayla ve 20 cm içinde gelmelidir. Boyut bilgisi tek başına derinlik sağlamaz. Ölçümler uyuşmazsa son konum güncellenmeden kalır. Doğrultu değişene veya eski kayıt silinene kadar gerçekten farklı bir koni gecikebilir.
5. **Elle ve otomatik işaretler** · [Görüntüleme](../demo/motion.mjs) sırasında aynı ada sahip değişken işaretler 20 cm’den yakınsa elle eklenen işaret önceliklidir. Eşleştirme bire birdir. Harita, radar ve metin listesi aynı birleşik listeyi kullanır. Otomatik hafıza ayrı tutulur. Böylece elle eklenen kayıt geri alındığında ölçüm süresi dolmamış otomatik işaret geri gelebilir. Bu adım otomatik ölçümün zamanını değiştirmez.

Numaralar oturum içindeki gösterim yuvalarıdır. Oturum sıfırlanınca, sekme gizlenince veya izleme kesilince aynı fiziksel koordinatlar geri kurulmaz. Benzer konilerin birbirini örttüğü, arka planın aynı yönde bulunduğu ve tutarlı yanlış kutuların geldiği sahnelerde ölçüm karışabilir. Filtre bu durumlarda tekil kimlik garantisi vermez.

## Deney düzeni

Her koşul 72 kare sürer. Her 250 ms’de bir kamera görüntüsü ve onunla eşzamanlı bir derinlik örneği alınır. Harita güncellemesi 35 ms sonra yapılır. Sanal telefon yana, yukarı ve ileri hareket eder, üç eksende döner. Görüntüdeki kutular hatasız sanal kamera pozuyla hesaplanır. Haritaya verilen pozda yatay konum hatası en fazla 1,4 cm, açısal hata eksen başına en fazla 0,23° olur. Görüntüdeki koni merkezleri de hafifçe kaydırılır. Her koni için ayrı bir bölgeye sabit eksenel derinlik ve en fazla 2,5 cm olağan hata verilir. Ayrı belirtilen ölçüm hataları bu değerlere eklenir. Gerçek koni yüzeyleri, görüntü gürültüsü ve örtülme geometrisi modellenmez.

Geliştirmede ilk uzaklık 2,55 m, olağan koni aralığı 36 cm, ana olayın kare numarası 19’dur. Ayrılan ikinci dizide (`--holdout`) bunlar 2,91 m, 41 cm ve 28. karedir. Hareket ve hata dalgalarının başlangıcı ve hızı değişir. İki dizi aynı sahne üreticisini kullandığından birbirinden bağımsız saha örnekleri sayılmaz.

### Ölçütler

- Bir hedef, gerçek merkezin en fazla 12 cm yakınındaki en yakın harita işaretiyle eşleşir. En küçük hedef aralığı 26 cm olduğundan bir işaret iki hedefe birden sayılamaz. Her karede hem güncel hem hatırlanan işaretler incelenir.
- `extraFrames` gerçek koni sayısından fazla işaret olan kareleri sayar. Bir hatalı işaretin 32 kare boyunca kalması 32 ayrı kayıt açıldığı anlamına gelmez. `missingFrames` en az bir gerçek koninin eşleşmediği, `wrongFrames` ise en az bir işaretin eşleşmediği karelerdir. Bu iki durum aynı karede oluşabilir.
- `matched / targetFrames` hatırlanan konumları da içerir. `currentHits / targetsSupplied` yalnızca yeni ölçümle güncellenmiş doğru konumları, o karede kutusu verilen hedeflerle karşılaştırır. Fazladan üretilmiş bir kutu paydada ikinci gerçek koni olarak sayılmaz.
- `bothCurrent / pairFrames` iki kutunun da verildiği karelerde iki koninin de güncel ve doğru konumda tutulma oranıdır. `collapsedPairs` bu karelerde ikiden az işaret bulunduğunu gösterir. Bu sonuç ayrı bir koninin bekletilmesinden veya gözden kaçmasından da kaynaklanabilir.
- `switches` bir gerçek koninin farklı numarayla eşleşmesini, `reusedAcrossTargets` ise aynı numaranın başka bir koniyle eşleşmesini sayar. Oturum içindeki numaralar süre dolunca geri kullanılabildiği için aynı numara kesintisiz kimliği kanıtlamaz.
- `matchedRmseCm` yalnızca eşleşen işaretlerin konum hatalarının kareli ortalamasının kareköküdür. `stepRmsCm` aynı hedefin ardışık eşleşmelerinde konumun ne kadar değiştiğini gösterir. `slot25RmseCm` ilk numaranın ilk hedefe uzaklığını eşleşme sınırı dışında da hesaba katar. Bu sayının kapsadığı kare sayısı `slot25Frames` alanındadır.

### Sahneler

| Betikteki ad | Eklenen olay |
| --- | --- |
| `steady` | Bir koni her 18 karede iki kare algılanmıyor. |
| `doubleBox` | İlk karede ve aralıklı olarak aynı koniye ait 26 cm genişliğinde ikinci bir kutu 13 cm yana kaydırılıyor. Kesişim / birleşim oranı 1/3. |
| `gapSpike` | Yedi karelik kesintiden hemen sonra bir kez 87 cm fazla derinlik ölçülüyor. |
| `doubleSpike` | İki ardışık ölçümde derinlik 87 cm fazla. |
| `pair` | İki koninin kutu sırası her karede ters çevriliyor. İkinci koni her 18 karede iki kez algılanmıyor. |
| `latePair` | İkinci koni sonradan ekleniyor, kutu sırası değişiyor. |
| `realMove` | Tek koni 35 cm yana taşınıyor. |
| `tightPair` | Başlangıçta araları 26 cm olan iki koninin 30 cm genişliğindeki kutuları kısmen örtüşüyor. |
| `lateTight` | Aynı yakın çiftin ikinci konisi daha sonra ekleniyor. |
| `postGapBias` | Tek koninin iki karelik kesintilerden sonraki ilk ölçümü 12,5 cm fazla. |
| `repeatedClutter` | Aynı derinlikte 40 cm ötede üç ardışık karede ayrı bir yanlış kutu veriliyor. |
| `longSpike` | Beş ardışık ölçümde derinlik 87 cm fazla. |
| `narrowDoubleBox` | İkinci kaydırılmış kutu deneyi bu kez 24 cm genişlikle yapılıyor. Kesişim / birleşim oranı yaklaşık 0,297. |
| `realRangeMove` | Tek koni başlangıçtaki görüş doğrultusu boyunca 87 cm geriye ve orantılı olarak aşağı taşınıyor. Görüntüdeki kutusu küçülüyor. |

## Karşılaştırma

Tüm sayılar [geliştirme](xr-cones17.json) ve [ikinci dizi](xr-cones17-holdout.json) dosyalarındadır.

Her dizi 14 × 72 = 1.008 kare içerir. İkinci dizi takip kuralları sabitlendikten sonra çalıştırıldı. Bu koşullar geliştirme hedeflerini özellikle zorlayacak şekilde seçildi. Örneğin yüzlerce karede görünen fazladan işaretler az sayıda yanlış gözlemden kaynaklanabilir.

| Ölçüt | Geliştirme 0.16 | Geliştirme 0.17 | İkinci dizi 0.16 | İkinci dizi 0.17 |
| --- | ---: | ---: | ---: | ---: |
| Fazla işaretli kare | 226 | 33 | 226 | 33 |
| Bir veya daha fazla hedefin eksik olduğu kare | 59 | 4 | 54 | 5 |
| Eşleşmeyen işaret içeren kare | 230 | 35 | 234 | 35 |
| Doğru ve güncel işaret / verilen hedef | 1.116 / 1.229 | 1.217 / 1.229 | 1.113 / 1.211 | 1.198 / 1.211 |
| İkisi de güncel ve doğru / iki koni verilen kare | 189 / 244 | 242 / 244 | 180 / 226 | 223 / 226 |
| Aynı koninin numara değiştirmesi | 1 | 0 | 1 | 0 |

Her iki dizide de kalan 33 fazla işaretli kare aynı senaryoda görüldü. Üç kez tekrarlanan ayrı bir yanlış kutu, gerçekte bulunmayan ikinci bir koniye ait tutarlı derinlik ölçümü gibi göründü. Hatalı işaret son ölçümden sonra da bellekte kaldı. Bu denemede diğer 13 senaryoda yeni sürümde fazla işaret görülmedi.

İkinci dizide 26 cm aralıkla duran iki koni birlikte başladığında 72 karenin tamamında ikisi de günceldi. İkinci koni sonradan geldiğinde iki koninin birlikte güncel olduğu kare sayısı 0/45’ten 43/45’e çıktı. Kalan iki karede ikinci koni görünmedi. Normal aralıklı sonradan gelen konide bir kare ve gerçek yer değişikliklerinde birer kare eksik kaldı. Böylece en az bir hedefin eksik olduğu toplam beş kare oluştu.

Fazla işaret sayısının düşmesi konum hatasının her zaman azalacağı anlamına gelmez. İkinci dizide iki kutu denemesinde ilk işaretin hatası 1,99 cm’den 2,05 cm’ye çıktı. Kesinti sonrası 12,5 cm yanlı derinlikte ise 4,93 cm’den 2,75 cm’ye indi.

### Tablolar nasıl okunur?

İkili sütunlarda soldaki değer 0.16’ya, sağdaki 0.17’ye aittir. Konum hatası sütununda 25 numaralı işaretin ilk hedefe göre hatası santimetre olarak gösterilir. Satırlardaki kareler ardışık ve birbirine bağlıdır. `realRangeMove` satırında 25 numaralı işaret eski sürümde yalnız 49 ve 58 karede, yeni sürümde 72 karenin tamamında haritadaydı. Bu yüzden konum hatası bu satırda karşılaştırılmadı.

### Geliştirme dizisi

| Sahne | Fazla işaretli kare | Hedef eksiği olan kare | Doğru güncellemeler | Verilen hedef | Numara değişimi | Konum hatası (cm) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| `steady` | 0 → 0 | 0 → 0 | 64 → 64 | 64 | 0 → 0 | 0,95 → 0,95 |
| `doubleBox` | 32 → 0 | 0 → 0 | 49 → 72 | 72 | 0 → 0 | 2,03 → 0,95 |
| `gapSpike` | 32 → 0 | 0 → 0 | 64 → 64 | 65 | 0 → 0 | 1,53 → 0,95 |
| `doubleSpike` | 32 → 0 | 0 → 0 | 70 → 70 | 72 | 0 → 0 | 0,95 → 0,95 |
| `pair` | 0 → 0 | 0 → 0 | 136 → 136 | 136 | 0 → 0 | 0,95 → 0,95 |
| `latePair` | 0 → 0 | 1 → 1 | 125 → 125 | 126 | 0 → 0 | 0,95 → 0,95 |
| `realMove` | 0 → 0 | 1 → 1 | 71 → 71 | 72 | 0 → 0 | 4,33 → 4,33 |
| `tightPair` | 0 → 0 | 0 → 0 | 144 → 144 | 144 | 0 → 0 | 0,95 → 0,95 |
| `lateTight` | 0 → 0 | 54 → 1 | 72 → 125 | 126 | 0 → 0 | 0,95 → 0,95 |
| `postGapBias` | 0 → 0 | 2 → 0 | 62 → 64 | 64 | 0 → 0 | 4,25 → 0,95 |
| `repeatedClutter` | 33 → 33 | 0 → 0 | 72 → 72 | 72 | 0 → 0 | 0,95 → 0,95 |
| `longSpike` | 35 → 0 | 0 → 0 | 67 → 67 | 72 | 0 → 0 | 0,95 → 0,95 |
| `narrowDoubleBox` | 32 → 0 | 0 → 0 | 49 → 72 | 72 | 0 → 0 | 2,03 → 0,95 |
| `realRangeMove` | 30 → 0 | 1 → 1 | 71 → 71 | 72 | 1 → 0 | — |

### Ayrılan ikinci dizi

| Sahne | Fazla işaretli kare | Hedef eksiği olan kare | Doğru güncellemeler | Verilen hedef | Numara değişimi | Konum hatası (cm) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| `steady` | 0 → 0 | 0 → 0 | 64 → 64 | 64 | 0 → 0 | 2,05 → 2,05 |
| `doubleBox` | 32 → 0 | 0 → 0 | 54 → 72 | 72 | 0 → 0 | 1,99 → 2,05 |
| `gapSpike` | 32 → 0 | 0 → 0 | 64 → 64 | 65 | 0 → 0 | 1,93 → 2,05 |
| `doubleSpike` | 32 → 0 | 0 → 0 | 70 → 70 | 72 | 0 → 0 | 2,05 → 2,05 |
| `pair` | 0 → 0 | 0 → 0 | 136 → 136 | 136 | 0 → 0 | 2,02 → 2,02 |
| `latePair` | 0 → 0 | 1 → 1 | 116 → 116 | 117 | 0 → 0 | 2,02 → 2,02 |
| `realMove` | 0 → 0 | 1 → 1 | 71 → 71 | 72 | 0 → 0 | 4,55 → 4,55 |
| `tightPair` | 0 → 0 | 0 → 0 | 144 → 144 | 144 | 0 → 0 | 2,03 → 2,03 |
| `lateTight` | 0 → 0 | 45 → 2 | 72 → 115 | 117 | 0 → 0 | 2,03 → 2,03 |
| `postGapBias` | 0 → 0 | 6 → 0 | 58 → 64 | 64 | 0 → 0 | 4,93 → 2,75 |
| `repeatedClutter` | 33 → 33 | 0 → 0 | 72 → 72 | 72 | 0 → 0 | 2,05 → 2,05 |
| `longSpike` | 35 → 0 | 0 → 0 | 67 → 67 | 72 | 0 → 0 | 2,05 → 2,05 |
| `narrowDoubleBox` | 32 → 0 | 0 → 0 | 54 → 72 | 72 | 0 → 0 | 1,99 → 2,05 |
| `realRangeMove` | 30 → 0 | 1 → 1 | 71 → 71 | 72 | 1 → 0 | — |

## Küçük koni için derinlik örnekleme

[Ayrı deney](xr_cone_tiles.mjs) ve [sonuçlar](xr-cones17-tiles.json) hareket sırasında ince derinlik örneklerinin küçük koniyi yakalayıp yakalamadığını gösterir. İlk karede konum bilinmez. Bir sonraki kare için önce kameranın dönüşüne göre görüş doğrultusu düzeltilir. Önceki karede güvenilir bir 3B ölçüm varsa bu nokta yeni kameraya yansıtılır. Sonuç yalnızca 11 × 11 derinlik bölgesinin merkezini seçer. Güncel bir kutu ve o anın geçerli derinliği yine gereklidir.

| Sanal hareket | 0.16 doğru güncelleme | 0.17 doğru güncelleme |
| --- | ---: | ---: |
| Sabit kamera | 63 / 64 | 63 / 64 |
| Dönüş | 16 / 64 | 63 / 64 |
| Dönüş ve öteleme | 15 / 64 | 63 / 64 |
| Dönüş ve öteleme, sekiz karede eksik derinlik | 13 / 64 | 55 / 64 |

Her karede 3,6 m ilerideki aynı koni için hatasız yapay kutu verilir. Derinlik sensörü koninin görünen yüzeyini düz bir bölge gibi ölçer. 48 × 48 ilk taramada kutuya yeterli örnek sığmaz. İkinci aşamada 128 × 128 ızgaranın yalnız seçilen bölgesi okunur. En fazla 2.425 derinlik okuması yapılır. Bir güncellemenin doğru sayılması için koordinatın yeni ölçümle güncellenmesi ve hedefe 1 cm’den yakın olması gerekir. İlk karede ve sekiz eksik derinlik karesinde konum üretilmedi. Bu testin geometrisi ve ölçütü farklı olduğu için sonuçlar 14 sahnelik toplamın dışındadır.
