# AtlasSense

AtlasSense, görme engelli ve az gören kişilerle birlikte denenmek üzere geliştirilen bir çevre haritası ve hafıza sarayı prototipidir. Kadranın merkezinde kullanıcı vardır. Yakındaki nesneler merkeze yakın görünür. Nesnenin katmanı, ne kadar süreyle hatırlanacağını belirler.

**Tarayıcı araştırma sürümü 0.6.0.** Sabit durarak veya masa başında deneyin. Radarın boş görünmesi yolun açık olduğunu göstermez. Bu sürüm yönlendirme, engelden kaçınma veya güvenli geçiş kararı için kullanılmamalıdır. Ses, titreşim ve saat entegrasyonu yoktur.

## İlk deneme

Python 3 ile depo kökünde şu komutu çalıştırın.

```sh
python3 -m http.server 8000 --bind 127.0.0.1 --directory demo
```

[Tarayıcıda açın](http://127.0.0.1:8000/). Örnek sokak için hesap, model, kamera veya ağ bağlantısı gerekmez. Kaynak dizindeki modüller için yerel sunucu kullanın. Tek dosyalık HTML sürümünü aşağıdaki komutla hazırlayıp doğrudan açabilirsiniz.

1. **Örnek sokak** ekranında koninin uzaklığını azaltın. Koni merkeze yaklaşır. Telefon yönü simülasyonunu 60° sağa çevirin. Başlangıçtaki koni saat 1 yönünden saat 11 yönüne geçer.
2. **Dalga yay** düğmesiyle görsel taramayı oynatın. Bu animasyon sensör ölçümü yapmaz. **3B görünüm** düzlemi eğerek yüksekliği gösterir. İşaretler çakışırsa konumu bir nokta, numarayı ona bağlı bir etiket gösterir. Tüm nesnelerin ayrıntıları metin listesinde mevcuttur.
3. **2. gözlem** ile çöp kutusunun önceki ve yeni konumunu, **3. gözlem** ile girişe eklenen bariyeri inceleyin. **Radarda göster** ilgili işareti seçer. Kesik daire önceki konumu gösterir. Bu değişiklikler örnek veridir.
4. **Çarşı girişi**, **Bina köşesi** ve **Merdiven** duraklarını seçip her birine hatırlama ipucu ekleyin. Örneğin bir kemeri yankıyla eşleştirin. Oklar, aynı sahnede seçtiğiniz durakların sırasını gösterir. Yürünebilir güzergâh hesaplanmaz.
5. **Hafıza sarayı** bölümünde durakları sıralayın. Sırayla veya tersten çalışırken ipucuna bakıp durağı tahmin edin. Yanıtı açarak kontrol edin.

## AtlasSense sokak modeli

**Kamera izni vermeden denemek için** Kamera ve fotoğraf bölümünde **Türkçe tabelalı örneği aç** düğmesine basın. **Deneysel sokak modelini de kullan** kutusunu işaretleyin ve **Modeli yükle ve analiz et** ile devam edin. Görüntüde soldaki iki mavi koniyi ve arkadaki iki tabelayı arayın. Sağdaki turuncu dikme koni sayılmıyor. Bu yapay sahne eğitimden ayrıldı. Uygulama yalnızca pikselleri yükler ve tahminleri cihazda hesaplar.

0.6 sürümünde koni ve mağaza cephesi için aynı görüntünün renk ayrıntılarını kullanan bir algılayıcı eğittik. Veriye Türkiye’den 78 gerçek fotoğraf, 50 gerçek koni fotoğrafı, Türkçe tabelalı 450 yapay sahne ve 250 kompozit eklendi. Bu 828 görüntünün 737’si eğitime girdi. Çöp kutusu ve girişlerde 0.5 modelini koruduk. Unity paketi 0.5.0 sürümünde kaldı.

**Canlı tanıma → Deneysel sokak modelini de kullan** kutusunu işaretleyip **Kamerayı başlat** veya **3B AR ile tanı** seçeneğine basın. **Kamera ve fotoğraf** bölümünde de aynı kutu var. Seçeneği ilk kez açınca yaklaşık 25 MB ek model ve gerekirse WebAssembly çalışma dosyaları indirilir. Ek model yüklenemediğinde temel tanıma çalışmaya devam eder. Yeni dört sınıfın algılanmadığı durum alanında belirtilir.

| Model etiketi | Katman | Sınır |
| --- | --- | --- |
| Trafik konisi | Değişken | Uzakta ve küçük görünen konilerin çoğu kaçıyor |
| Çöp kutusu | Değişken | Farklı tiplerde ve iç mekânlarda hata olabilir |
| Mağaza cephesi | Sabit adayı | Vitrin, reklam ve tabela karışabilir. Marka veya işletme adı okunmaz |
| Bina girişi | Sabit adayı | Kapının açık, ulaşılabilir veya geçişe uygun olduğu belirlenemez |

Canlı mod her analizde tüm kareyi tek geçişte işler. Fotoğrafta ayrıca dört yakın bölgeyi inceler. Fotoğraftaki sabit adayları, elle doğrulanana kadar değişken katmanında kalır. AR modunda sabit adayını doğrulamak için iki tutarlı 3B ölçüm gerekir. Etiket doğruluğu, derinlik doğruluğu ve fiziksel geçiş güvenliği ayrı konulardır.

**Aynı 242 gerçek test fotoğrafında** canlı modun tek geçişli tahminlerini ve daha yavaş fotoğraf analizini karşılaştırdık. Küçük koniler tüm konilerin içindedir. Bir kenarı görüntünün karşılık gelen boyutunun %8’inden kısa olan konileri küçük saydık.

| Hedef | Etiket | Canlı 0.5 → 0.6 | Fotoğraf 0.5 → 0.6 |
| --- | ---: | ---: | ---: |
| Küçük koni | 213 | 7 → 22 | 15 → 33 |
| Tüm koniler | 225 | 11 → 26 | 20 → 40 |
| Vitrin ve tabela bölgeleri | 318 | 32 → 55 | 57 → 91 |

Canlı modda yanlış koni işaretleri 17’den 16’ya indi, yanlış mağaza işaretleri 100’den 115’e çıktı. Fotoğrafta bu sayılar sırasıyla 32’den 42’ye ve 197’den 161’e değişti. Türkiye’den ayrılmış 11 ek karede 38 mağaza bölgesinin 6’sı bulundu. Ayrı bir 7 karelik büyük koni testinde doğru sayı 6’dan 4’e düştü. Bu sonuçlar sokakta güvenli kullanım için yetersizdir. [Model kartı, hatalar ve eğitim adımları](ml/README.md).

## Canlı tanıma

**Canlı tanıma** sekmesi önce çevrim dışı bir sokak örneği gösterir. Telefon konumunu kaydırın ve katmanları tek tek kapatın. Bu sahne önceden tanımlanmış kutularla ve yapay derinlikle çalışır. Gerçek kamera iki ayrı düğmeyle açılır. Telefonda HTTPS veya cihaz üzerinde localhost kullanın.

- **Kamerayı başlat** arka kamerayı tercih eder. Model nesneleri cihazda tanır. Çerçeveler son işlenen karenin üzerine çizilir, canlı önizleme ayrıca gösterilir. Göreli derinlik modeli yüklenince aynı karedeki nesneler üç boyutlu bir kadrana yerleşir. Ölçek her karede değişebilir. Metre ölçülmez, ayrı kareler birleştirilmez. Derinlik yoksa yalnızca görüntü konumu ve etiketler gösterilir.
- **3B AR ile tanı** aynı WebXR karesinin görüntüsünü, derinlik örneklerini ve kamera konumunu kullanır. Aşağıdaki AR özelliklerine ek olarak [ham kamera erişimi](https://immersive-web.github.io/raw-camera-access/) ve görüntüyle uyumlu [CPU derinliği](https://immersive-web.github.io/depth-sensing/) gerekir. Görüntü alınamıyorsa elle işaretlemeyi kullanın. Yalnızca görüntü varsa modelin buldukları metinle özetlenir. Uygulama bunlara 3B konum atamaz.
- **Doğrula ve durağa ekle** seçeneği kadrajdaki sabit adayının en fazla 1,5 saniye aralıklı iki ölçümü 20 cm içinde uyuştuğunda görünür. İşaret aynı kesintisiz AR oturumunda sabit kalır. Hafıza sarayına yalnızca onaylanmış durak adı ve kayıt bilgisi aktarılır. Oturumu kapatıp açınca aynı fiziksel noktayı bulma desteği yoktur.

| Otomatik katman | Örnek | AR haritasında son ölçümden sonra en fazla |
| --- | --- | --- |
| Anlık | Yaya, hayvan, hareket ettiği tahmin edilen araç | 2 saniye |
| Değişken | Otomobil, bisiklet, sandalye | 8 saniye |
| Sabit adayı | Trafik ışığı, dur levhası, parkmetre, bank, yangın musluğu | Onaylanana kadar 30 saniye |

Kişilere kalıcı kimlik atanmaz. Sabit adayları ve değişken nesneler, sınıf ve 3B yakınlıkla eşleştirilir. Yakın iki eşleşme ayırt edilemiyorsa o ölçümle işaret güncellenmez. Araçlarda 1,5 saniyelik pencere içinde 40 cm üzerindeki yer değiştirme anlık katmana geçiş için deneysel bir ipucudur. Sensör hatası ve kutunun farklı bir yüzeye kayması yanlış hareket izlenimi verebilir. Bir nesnenin görünmemesi kaldırıldığı anlamına gelmez.

Canlı tanımada en düşük model skoru 0,60'tır. Bu skor bir güvenlik olasılığı değildir. İşlemciye bağlı olarak normal kamera saniyede en fazla dört, AR beş analiz başlatır. AR için en fazla 48 × 48 derinlik örneği alınır. Kutunun ortasında 3 × 3 ile 5 × 5 arasındaki bölgenin en az %75'i tutarlı olmalıdır. 0,3–5 m aralığı dışındaki derinlikler ve 1,2 saniyeden geç gelen AR sonuçları kabul edilmez. En fazla 20 otomatik 3B işaret bulunur. Küçük, örtülü veya az ışık alan nesneler atlanabilir. Kutunun merkezinde arka plan ölçülebilir.

Canlı model **EfficientDet-Lite0** için ilk yüklemede kod ve ağırlıklar yaklaşık 16 MB tutar. Normal kameranın isteğe bağlı derinlik modeli ve çalışma ortamı yaklaşık 48 MB daha gerektirebilir. Hızlı algılayıcı yüklenemezse YOLOS Tiny denenir. Temel modellerin sınıf listesi sınırlıdır. Dört ek sınıfı denemek için oturumu başlatmadan önce sokak modelini açın. Bariyer gibi diğer nesneleri **Canlı 3B** ekranında elle işaretleyin.

## Telefon hareket ederken konum takibi

**Canlı 3B → Hareketi oynat** ile kamerasız başlayın. Telefon yana ve öne hareket eder, döner, sonra ilk konumuna geri gelir. Çarşı girişini seçip haritadaki XYZ konumuyla telefona göre yönünü karşılaştırın. Giriş başlangıçta 5 m öndedir. Telefon 1 m ileri gittiğinde mesafe 4 m olur. 180° dönünce giriş kadrajdan çıkar ve radarın arkasında kalır. Bu senaryo yapay ölçüm kullanır.

### Telefonla deneyin

1. Sabit durarak deneyin. [WebXR oturumu](https://developer.mozilla.org/en-US/docs/Web/API/XRSystem/requestSession) için güvenli bir bağlamda çalışan, tek ekranlı AR, [yüzey kesişimi](https://immersive-web.github.io/hit-test/) ve [ekran katmanı](https://immersive-web.github.io/dom-overlays/) destekleyen bir cihaz ve tarayıcı gerekir. Bir HTML dosyasını doğrudan açmak simülasyon için yeterlidir. Canlı modda HTTPS veya cihaz üzerinde localhost kullanın.
2. **Canlı 3B → Canlı AR başlat** seçeneğini açın ve cihazın izin ekranını kontrol edin. Telefonu yavaşça hareket ettirerek bir yüzeyi tarayın. Sabit bir kapının eşiği gibi tekrar hedefleyebileceğiniz bir ayrıntıyı seçin.
3. Etiketi seçin. Nişangâh yeşile döndüğünde **İşaretle** düğmesine basın. Etiketi kullanıcı seçer. Ölçüm, kameranın baktığı doğrultuda algılanan düzlem üzerindedir. Kutunun veya koninin kendisi yerine arkasındaki düzlem ölçülebilir.
4. Ayaklarınızı hareket ettirmeden telefonu 20–30 cm yana kaydırın. Sonra kamerayı başka yöne çevirip ilk noktaya geri dönün. İşaret listede kalır. Yeniden hedefleyip **Son sabit noktayı karşılaştır** düğmesine basın. İlk işaret korunur ve iki ölçüm arasındaki 3B mesafe görünür. Bu sayı hedefleme farkı ve sensör hatası da içerir. Uygulama iki hedefin fiziksel olarak aynı olduğunu doğrulayamaz.
5. **Geri al** en son harita işaretini siler. **AR’yi kapat** geçici işaretleri ve yüzey örneklerini temizler. Sabit bir noktayı işaretlemeden önce ilgili kutuyu seçerseniz adı ayrıca hafıza sarayına aktarılır. Geri alma, hafıza sarayındaki ad kaydını silmez.

Android geliştirme cihazında yerel deney için bilgisayarda yukarıdaki Python sunucusunu çalışır tutun. Güvendiğiniz bir bilgisayara bağladığınız, ADB erişimi tanımlanmış cihazda [USB üzerinden bağlantı noktası yönlendirmesi](https://developer.android.com/develop/ui/views/layout/webapps/access-local-server) kullanabilirsiniz. İkinci terminalde `adb reverse tcp:8000 tcp:8000` çalıştırın, telefonun tarayıcısında `http://localhost:8000/` açın. Deney bitince `adb reverse --remove tcp:8000` ile yönlendirmeyi kaldırın. Bağlantı yöntemi cihazın AR yeteneklerini değiştirmez.

### Haritada ne tutulur?

| Veri | Nasıl elde edilir? | Ne kadar kalır? |
| --- | --- | --- |
| Elle işaretlenen konum | Düzlemde en az 120 ms boyunca tutarlı dört veya daha fazla kesişim. Aynı anda en fazla 24 işaret | Anlık 2 sn, değişken 5 dk, sabit kesintisiz oturum boyunca |
| Yüzey izi | Görüş ışınının kesiştiği bölgelerden en az iki örnek | En fazla 640 hücre, son ölçümden sonra 15 sn |
| İsteğe bağlı derinlik | Tarayıcı [CPU derinliği](https://immersive-web.github.io/depth-sensing/) sağlarsa 0,3–5 m aralığında her geçişte en fazla 20 × 15 ölçüm, en çok 10 Hz | 12,5 cm kenarlı 4096 hücre. İki ayrı ölçümle doğrulanan en fazla 384 nokta gösterilir. Güncellenmeyen hücreler 2 sn sonra silinir |

Her görüntüde aynı yerel koordinat sistemi kullanılır. Tarayıcıda kameranın sağ yönü +X, üst yönü +Y, ileri yönü −Z'dir. Görüntüdeki işaretler kameranın güncel pozunun tersi ve projeksiyon matrisi ile yeniden çizilir. Radarın üstü telefonun yatay bakış yönüdür. Saat yönü yatay, listelenen mesafe üç boyutludur. Unity kamera ekseninde ileri yön +Z'dir. Bu iki çalışma ortamı harita paylaşmaz.

Derinlik desteği yoksa tarayıcı yalnızca ışının kesişim izlerini ve elle etiketlenen noktaları kullanır. İki yöntem de yüzeyler arasındaki boşlukları doldurmaz. Kamera takibi kaybolursa, konum sistemi sıfırlanırsa veya ölçümler uzun süre kesilirse harita temizlenir. Konum kayması mümkündür. Elle yerleştirilen işaretler, nesne hareket etse veya önüne başka bir nesne geçse bile ilk ölçülen konumu gösterir. Otomatik sınıflandırma için **Canlı tanıma** sekmesini kullanın.

## Kendi görüntünüz

**Kamera ve fotoğraf** bölümünde bir fotoğraf seçin veya kamerayı açıp tek kare alın. Kameraya erişim için destekleyen tarayıcılarda HTTPS veya localhost kullanın. Kamera kare alındıktan sonra kapanır. **Modeli yükle ve analiz et** ile nesne algılama ve göreli derinlik tahmini çalışır.

- İlk kullanımda yaklaşık 60 MB kod ve model indirmesi gerekebilir. Bu işlem çevrim içi bağlantı, WebAssembly ve yeterli tarayıcı belleği gerektirir. Model yüklenemezse elle işaretleme çalışır.
- YOLOS Tiny, COCO sınıflarıyla sınırlıdır. İsteğe bağlı sokak modeli dört sınıfı bu listeye ekler. **Elle işaretle** ile nesneyi ve görüntü konumunu belirleyin. Uygun bir yapıyı durak yapmadan önce sabit referans olarak doğrulayın.
- Tarayıcı tek kareyi inceler. Hareketi, mutlak ölçeği ve kamera dışındaki bölgeleri bilemez. Kadranın arka yarısında işaret olmaması bu alanda engel olmadığı anlamına gelmez. Renk ve şekle ek olarak metin etiketlerini kontrol edin.
- Göreli derinlik, kutunun içinden örneklenen ters derinlik değerleri ile hesaplanır. Varsayımsal kamera açısı ile X, Y, Z için çizim koordinatlarına dönüştürülür. Yalnızca aynı kare içinde karşılaştırın. Derinlik yoksa nesne listelenir ve radara konum uydurulmaz.
- Farklı karelerden seçilen duraklar bir hatırlama listesinde sıralanabilir. Görsel bağlar sadece aynı karedeki ardışık duraklar arasında çizilir. Konum bilgisi içeren farklı haritalar otomatik birleştirilmez.

### İki görüntüyü karşılaştırın

1. Birinci fotoğrafta **Elle işaretle** ile kapıyı işaretleyin. **Sabit referans olarak doğrula** düğmesine basın ve hafıza sarayına “Taş kemer” adıyla ekleyin. Fotoğraftaki çöp kutusu gibi değişken nesneleri de işaretleyin.
2. **İlk kareyi referans al** düğmesine basın. Aynı konum, açı, görüntü oranı ve yakınlaştırmayla çekilmiş ikinci fotoğrafı seçin. Kapıyı tekrar işaretleyin. İkinci görüntüdeki çöp kutusunu ve varsa yeni bariyeri ekleyin.
3. **Karşılaştır** düğmesine basın. **Karede göster** ile konum farkını inceleyin. İlk işaret kesik, ikinci işaret düz bir çemberle gösterilir. Giriş net biçimde eşleşirse aynı görüntü bölgesindeki yeni bariyer “Taş kemer” durağı altında da görünür. Bu ilişki fiziksel yakınlığı kanıtlamaz.
4. **Referansı sil** ile geçici karşılaştırma verisini, **Görüntüyü kaldır** ile hem referansı hem de açık kareyi temizleyin. Kaydettiğiniz duraklar değişmez.

Karşılaştırma iki fotoğrafta da aynı yöntemle belirlenen işaretleri kullanır. Elle eklenen işaretler ayrı, model tahminleri ayrı değerlendirilir. Anlık nesneler kıyaslanmaz. Bir işaretin ikinci görüntüde bulunamaması nesnenin kaldırıldığını göstermez. Aynı etiketli birden fazla nesne arasında kesin kimlik ataması yapılmaz.

Küçük kamera kaymaları, en az yedi tutarlı görüntü bölgesiyle tahmin edilir. Deneysel sınır her eksende %8 kaymadır. Dönüş, yakınlaştırma veya farklı açılardan çekim desteklenmez. Karşılaştırma için model skoru en az 0,70 olmalı ve nesne kutusu her iki görüntünün ortak alanında kalmalıdır. Belirsiz eşleşmelerde uygulama inceleme ister veya işlemi durdurur. Fotoğraf karşılaştırması yalnızca görüntü düzleminde yapılır. Oturumlar arasında otomatik yer tanıma veya arka planda değişiklik bildirimi yoktur.

## Üç katman

| Katman | Örnek | Unity'deki varsayılan davranış |
| --- | --- | --- |
| Anlık | Yaya | Son gözlemden iki saniye sonra düşer. Dışa aktarılmaz. |
| Değişken | Koni veya çöp kutusu | Beş dakikada düşer. 75 cm ve üzerindeki yer değiştirme bildirilir. |
| Sabit | Kullanıcının doğruladığı bina girişi | Aynı yerel referans sistemi içinde tutulur. Konum güncellemesi iki tutarlı ölçüm bekler. |

Bu eşikler deney parametreleridir. Sabit referansın kayması için en fazla beş saniye arayla, farklı zamanlarda, birbirine 37,5 cm veya daha yakın iki örnek gerekir. Bir nesnenin görünmemesi, kaldırıldığının kanıtı sayılmaz. Takip kaybında yerel harita sıfırlanır.

Fotoğraf modu tek tek kareleri analiz eder, istek üzerine iki görüntüdeki işaretleri karşılaştırır. Canlı AR modunda süreye dayalı silme açıktır. İki ölçümle kalıcı konum güncelleme kuralı C# motorunda çalışır. Tarayıcı ve Unity veri biçimleri birbirinden bağımsızdır.

## Unity 6 paketi

1. Unity Package Manager içinde **Install package from disk** seçeneğiyle [unity/package.json](unity/package.json) dosyasını seçin.
2. **Samples → Palace Lab → Import** ile öğretici örneği alın. Boş bir sahnedeki GameObject'e `PalaceLab` ekleyip Play'e basın.
3. **Üç durağı onayla ve çalış** seçeneğinden sonra **İkinci gözlemi karşılaştır** düğmesine basın. `PalaceReview` aynı 3B haritada bina girişindeki koninin konum değişikliğini ve metro girişinde yeni gözlenen bariyeri ilgili durakla eşleştirir. Örnekte varsayılan durak yarıçapı 2 metredir.
4. Hareket sırasında ölçüm için [AR kurulumunu](unity/README.md) izleyip **Motion Map** örneğini alın. **Depth Probe** tek seferlik ölçüm yapar. Bu iki örnek AR Foundation 6, uygun cihaz sağlayıcısı, konum ve dönüş takibi ile uyumlu ortam derinliği gerektirir. Bu iki Unity örneğinde etiketi kullanıcı seçer. Harici algılayıcılar için pakette `ObserveDetection` bağlantısı da vardır.

## Veri ve gizlilik

Canlı tanıma sırasında uygulama mikrofon istemez. Algılama için gereken kamera kareleri bellekte işlenir, diske kaydedilmez. Canlı tanıma ekranından çıkınca normal kamera akışı durur. Pozlar, 3B işaretler ve yüzey örnekleri geçicidir. Hareketli nesneler yüzey örneklerinde kısa süreli iz bırakabilir. Hafıza sarayına aktarım isteğe bağlıdır ve 3B koordinatları içermez.

Güncel görüntü ve derinlik verisi kare değiştirilene veya kapatılana kadar bellekte tutulur. Karşılaştırma için seçtiğiniz ilk karenin küçük gri kopyası (uzun kenarı en fazla 192 piksel) ve anlık olmayan nesne işaretleri bellekte kalır. Görüntüde kişiler bulunabilir. Referansı silmek, görüntüyü kaldırmak, örnek sokağa dönmek veya sayfadan ayrılmak bu geçici kaydı temizler. Uygulama pikselleri bir analiz servisine yüklemez. İndirilen üçüncü taraf kod ve modeller için jsDelivr, storage.googleapis.com, Hugging Face ve dosya dağıtım sunucularıyla bağlantı kurulur. Model dosyaları tarayıcı önbelleğinde kalabilir.

Durakları saklamak varsayılan olarak kapalıdır. Seçerseniz aynı tarayıcıdaki yerel depoya durak adı, ipucu, tanımlayıcı, katman ve kaynak türü yazılır. Görsel, kişi kaydı ve XYZ yazılmaz. Saklama kutusunun işaretini kaldırarak tarayıcı kaydını silin. Ortak cihazlarda hassas adres ve kişisel bilgi girmeyin.

## Geliştirme ve test

```sh
# .NET 8 SDK
dotnet run --project tests/CoreTests.csproj -c Release
# Node.js 22.7 veya üzeri
node --test demo/*.test.*
```

Tek HTML üretmek için Python 3 ve `esbuild` gerekir. Derleme aracı PATH üzerinde olmalı veya `ESBUILD` ortam değişkeni çalıştırılabilir dosyayı göstermelidir. Örnek sokak ve elle işaretleme çevrim dışı çalışır. AtlasSense’in küçük algılama katmanı HTML dosyasına dâhildir. Büyük görüntü modelleri ilk kullanımda indirilir.

```sh
python3 scripts/build_demo.py dist/AtlasSense.html
```

[Doğrulama senaryoları](tests/README.md) mobil ekranları, erişilebilirliği, sensör hatalarını ve kayıt silmeyi kapsar. Unity editörü, gerçek derinlik sensörü ve görme engelli katılımcılarla saha doğrulaması yapılmadan bu deney bağımsız hareket desteği olarak kullanılmamalıdır.

## Lisans ve üçüncü taraf bileşenleri

AtlasSense kaynak kodu [MIT](LICENSE) lisanslıdır. Eğitilmiş [temel sokak ağırlıkları](demo/street-weights.mjs) ve [ayrıntı ağırlıkları](demo/detail-weights.mjs) ayrı olarak [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/) ile sunulur. Dağıtımda [model kartı ve atıfları](ml/README.md) koruyun. Harici model ve araçların kendi lisansları vardır. Eğitim fotoğrafları ve büyük ön eğitimli modeller depoda tutulmaz.

- [MediaPipe Tasks Vision 0.10.35](https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.35/vision_bundle.mjs) ve [nesne algılama kılavuzu](https://ai.google.dev/edge/mediapipe/solutions/vision/object_detector/web_js)
- [EfficientDet-Lite0](https://huggingface.co/litert-community/MediaPipe-ObjectDetector-EfficientDet-Lite0) ve [int8 v1 ağırlıkları](https://storage.googleapis.com/mediapipe-models/object_detector/efficientdet_lite0/int8/1/efficientdet_lite0.tflite)
- [Transformers.js 3.7.6](https://github.com/huggingface/transformers.js/tree/3.7.6) ve ONNX Runtime Web
- [DINOv2 Small, ONNX q8](https://huggingface.co/Xenova/dinov2-small/tree/c2bb04a51fab207c420665f1946016107bffc701)
- [YOLOS Tiny model sürümü](https://huggingface.co/Xenova/yolos-tiny/tree/4c9a10a995f309a4183e74e0f5e9963418e7462d)
- [Depth Anything V2 Small model sürümü](https://huggingface.co/onnx-community/depth-anything-v2-small/tree/4472b7362082ad9968fee890ca0f1e5aca36b93d)
- [Unity AR Foundation](https://docs.unity3d.com/Packages/com.unity.xr.arfoundation@6.0/manual/index.html)
