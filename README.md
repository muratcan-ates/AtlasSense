# AtlasSense

AtlasSense, görme engelli ve az gören kişilerle birlikte denenmek üzere geliştirilen bir çevre haritası ve hafıza sarayı prototipidir. Kadranın merkezinde kullanıcı vardır. Yakındaki nesneler merkeze yakın görünür. Nesnenin katmanı, ne kadar süreyle hatırlanacağını belirler.

**Araştırma sürümü 0.3.0.** Sabit durarak veya masa başında deneyin. Radarın boş görünmesi yolun açık olduğunu göstermez. Bu sürüm yönlendirme, engelden kaçınma veya güvenli geçiş kararı için kullanılmamalıdır. Ses, titreşim ve saat entegrasyonu yoktur.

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
| Etiketli konum | Düzlemde en az 120 ms boyunca tutarlı dört veya daha fazla kesişim. Aynı anda en fazla 24 işaret | Anlık 2 sn, değişken 5 dk, sabit kesintisiz oturum boyunca |
| Yüzey izi | Görüş ışınının kesiştiği bölgelerden en az iki örnek | En fazla 640 hücre, son ölçümden sonra 15 sn |
| İsteğe bağlı derinlik | Tarayıcı [CPU derinliği](https://immersive-web.github.io/depth-sensing/) sağlarsa 0,3–5 m aralığında her geçişte en fazla 20 × 15 ölçüm, en çok 10 Hz | 12,5 cm kenarlı 4096 hücre. İki ayrı ölçümle doğrulanan en fazla 384 nokta gösterilir. Güncellenmeyen hücreler 2 sn sonra silinir |

Her görüntüde aynı yerel koordinat sistemi kullanılır. Tarayıcıda kameranın sağ yönü +X, üst yönü +Y, ileri yönü −Z'dir. Görüntüdeki işaretler kameranın güncel pozunun tersi ve projeksiyon matrisi ile yeniden çizilir. Radarın üstü telefonun yatay bakış yönüdür. Saat yönü yatay, listelenen mesafe üç boyutludur. Unity kamera ekseninde ileri yön +Z'dir. Bu iki çalışma ortamı harita paylaşmaz.

Derinlik desteği yoksa tarayıcı yalnızca ışının kesişim izlerini ve elle etiketlenen noktaları kullanır. İki yöntem de yüzeyler arasındaki boşlukları doldurmaz. Kamera takibi kaybolursa, konum sistemi sıfırlanırsa veya ölçümler uzun süre kesilirse harita temizlenir. Konum kayması mümkündür. İşaretler, nesne hareket etse veya önüne başka bir nesne geçse bile ilk ölçülen konumu gösterir. Canlı modda otomatik nesne sınıflandırması, kişiler için kimlik takibi ve farklı oturumlar arasında yeniden konumlandırma yoktur.

## Kendi görüntünüz

**Kamera ve fotoğraf** bölümünde bir fotoğraf seçin veya kamerayı açıp tek kare alın. Kameraya erişim için destekleyen tarayıcılarda HTTPS veya localhost kullanın. Kamera kare alındıktan sonra kapanır. **Modeli yükle ve analiz et** ile nesne algılama ve göreli derinlik tahmini çalışır.

- İlk kullanımda yaklaşık 60 MB kod ve model indirmesi gerekebilir. Bu işlem çevrim içi bağlantı, WebAssembly ve yeterli tarayıcı belleği gerektirir. Model yüklenemezse elle işaretleme çalışır.
- YOLOS Tiny, COCO sınıflarıyla sınırlıdır. Koni, bariyer, çöp kutusu, belirli bir mağaza ve bina girişlerinin otomatik tanınması bu sürümde yoktur. **Elle işaretle** ile nesneyi ve görüntü konumunu belirleyin. Uygun bir yapıyı durak yapmadan önce sabit referans olarak doğrulayın.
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
4. Hareket sırasında ölçüm için [AR kurulumunu](unity/README.md) izleyip **Motion Map** örneğini alın. **Depth Probe** tek seferlik ölçüm yapar. Bu iki örnek AR Foundation 6, uygun cihaz sağlayıcısı, konum ve dönüş takibi ile uyumlu ortam derinliği gerektirir. Nesne etiketini kullanıcı seçer.

## Veri ve gizlilik

Canlı AR modunda uygulama ham kamera görüntülerini kaydetmez. Pozlar, 3B işaretler ve yüzey örnekleri geçicidir. Hareketli nesneler yüzey örneklerinde kısa süreli iz bırakabilir. Hafıza sarayına aktarım isteğe bağlıdır ve 3B koordinatları içermez.

Güncel görüntü ve derinlik verisi kare değiştirilene veya kapatılana kadar bellekte tutulur. Karşılaştırma için seçtiğiniz ilk karenin küçük gri kopyası (uzun kenarı en fazla 192 piksel) ve anlık olmayan nesne işaretleri bellekte kalır. Görüntüde kişiler bulunabilir. Referansı silmek, görüntüyü kaldırmak, örnek sokağa dönmek veya sayfadan ayrılmak bu geçici kaydı temizler. Uygulama pikselleri bir analiz servisine yüklemez. İndirilen üçüncü taraf kod ve modeller için jsDelivr, Hugging Face ve dosya dağıtım sunucularıyla bağlantı kurulur. Model dosyaları tarayıcı önbelleğinde kalabilir.

Durakları saklamak varsayılan olarak kapalıdır. Seçerseniz aynı tarayıcıdaki yerel depoya durak adı, ipucu, tanımlayıcı, katman ve kaynak türü yazılır. Görsel, kişi kaydı ve XYZ yazılmaz. Saklama kutusunun işaretini kaldırarak tarayıcı kaydını silin. Ortak cihazlarda hassas adres ve kişisel bilgi girmeyin.

## Geliştirme ve test

```sh
# .NET 8 SDK
dotnet run --project tests/CoreTests.csproj -c Release
# Node.js 22.7 veya üzeri
node --test demo/*.test.*
```

Tek HTML üretmek için Python 3 ve `esbuild` gerekir. Derleme aracı PATH üzerinde olmalı veya `ESBUILD` ortam değişkeni çalıştırılabilir dosyayı göstermelidir. Örnek sokak ve elle işaretleme çevrim dışı çalışır. Model dosyaları HTML içine gömülmez.

```sh
python3 scripts/build_demo.py dist/AtlasSense.html
```

[Doğrulama senaryoları](tests/README.md) mobil ekranları, erişilebilirliği, sensör hatalarını ve kayıt silmeyi kapsar. Unity editörü, gerçek derinlik sensörü ve görme engelli katılımcılarla saha doğrulaması yapılmadan bu deney bağımsız hareket desteği olarak kullanılmamalıdır.

## Lisans ve üçüncü taraf bileşenleri

AtlasSense kaynak kodu [MIT](LICENSE) lisanslıdır. Harici modeller ve araçlar kendi lisanslarına tabidir. Model ağırlıkları bu depoya dahil değildir.

- [Transformers.js 3.7.6](https://github.com/huggingface/transformers.js/tree/3.7.6) ve ONNX Runtime Web
- [YOLOS Tiny model sürümü](https://huggingface.co/Xenova/yolos-tiny/tree/4c9a10a995f309a4183e74e0f5e9963418e7462d)
- [Depth Anything V2 Small model sürümü](https://huggingface.co/onnx-community/depth-anything-v2-small/tree/4472b7362082ad9968fee890ca0f1e5aca36b93d)
- [Unity AR Foundation](https://docs.unity3d.com/Packages/com.unity.xr.arfoundation@6.0/manual/index.html)
