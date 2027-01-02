# AtlasSense

AtlasSense, görme engelli ve az gören kişilerle birlikte denenmek üzere geliştirilen bir çevre haritası ve hafıza sarayı prototipidir. Kadranın merkezinde kullanıcı vardır. Yakındaki nesneler merkeze yakın görünür. Nesnenin katmanı, ne kadar süreyle hatırlanacağını belirler.

**Tarayıcı araştırma sürümü 0.28.0.** Sabit durarak veya masa başında deneyin. Radarın boş görünmesi yolun açık olduğunu göstermez. Bu sürüm yönlendirme, engelden kaçınma veya güvenli geçiş kararı için kullanılmamalıdır. Ses, titreşim ve saat entegrasyonu yoktur.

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

**İki yakın nesneyi deneyin.** Kamera açmadan **Canlı tanıma → İki koniyi adım adım izle** yolunu izleyin. **Sonraki adım** ile telefonu soldan sağa kaydırın. Üçüncü adımda 36 cm aralıklı iki koni ayrı numaralar alır. Beşinci adımda sağdaki koni algılanmaz. Altıncı adımda aynı numarayla geri döner. Bu örnek hazır kutuları ve yapay derinliği gerçek takip koduyla işler.

## 0.28 · Bağımsız fiziksel cephe ve giriş noktaları (deneysel)

**Kamerasız deney** · **Canlı tanıma → 0.28**. Yapay cephelerde kutu merkezi değişirken gerçek görüntü köşelerinin izini inceleyin. Kutu merkezi ve fiziksel köşe farklı büyüklüklerdir; hata oranları doğrudan karşılaştırılmaz. Yapay kutular gerçek model performansını ölçmez.

**Canlı AR (varsayılan kapalı)** · Sokak modelini ve **Deneysel fiziksel cephe ve giriş noktalarını izle** seçeneğini etkinleştirin. Ham XR koordinatlarındaki ayrı panel güncel ve geçmiş ölçümleri gösterir. Ana üç katmanlı harita, poz grafiği, telefon düzeltmesi, engel veya hafıza sarayı kararlarına hiçbir veri geri beslenmez. v0.27 ile birlikte ya da bağımsız açılabilir.

- 640 piksel üst sınırı, altı tam mağaza/giriş kutusu, kutu başına en fazla sekiz köşe. İki yönlü parlaklık değişiminden 48 üç değerli karşılaştırma simgesi çıkarılır; düz alan, çizgi, kırpılmış kutu ve benzer desen reddedilir. Geçici piksel kopyası temizlenir. Sabit boyutlu betimleyici büyük perspektif/ölçek değişimine dayanıklı olmayabilir.
- Aynı kareye ait en fazla 48×48 temel XR derinlik ızgarasından kutu içindeki 3×3 yama; en az sekiz geçerli ölçüm ve en çok 6 cm derinlik yayılımı. Derinlik kesintisinde veya çelişkisinde yeni 3B kanıt üretilmez.
- Karşılıklı tekil eşleşme ve en az üç 18 cm ayrımlı kamera merkezi, 35 cm toplam açıklık, 4° paralaks gerekir. Ortanca tahminin her ölçüme uzaklığı en fazla 8,5 cm, görüş ışınına dik uzaklığı 5,5 cm, bir görüş çıkarılınca değişimi 4,5 cm. Bu v0.27 üçgenlemesinden bağımsız, ölçülmüş noktaların sağlam ortancasıdır.
- En fazla 96 iz, sekiz bağımsız görüş/iz; 8 s iz zaman aşımı, 1,5 s kare boşluğunda veya takip kaybında sıfırlama. Ortak derinlik/pose sapması yeni noktalara taşınabilir. Oturumlar arasında görüntü veya betimleyici saklanmaz.

[20 sentetik rota ve 200 kare](tests/structural28.md): kutu merkezi hatası 0,122 → 7,284 cm olduğunda fiziksel nokta RMSE iki senaryoda da 0,635 cm. Yalnız dönüş, tekrarlı desen ve çift kutuda doğrulama yok; ortak derinlik yanlılığı altında fiziksel nokta RMSE 4,897 cm. Bunlar gerçek cihaz, nesne kimliği veya güvenli mesafe doğrulaması değildir. Model ağırlıkları, ses ve titreşim değişmedi.

## 0.27 · Çok görüşlü üç boyutlu derinlik doğrulaması (deneysel)

**Kamerasız deney** · **Canlı tanıma → 0.27 · Çok görüşlü üç boyutlu derinlik doğrulaması**. Aynı yapay rotada v0.26 derinlik çözümü ile v0.27 koşullu görüş ışını tahminini karşılaştırın. Ötelenmeli görüntüler, yalnız kamera dönüşü, görüşle değişen mağaza kutusu merkezi ve iki ayırt edilemeyen bölge örnekleri gösterilir. Bir referans seçerek yatay izdüşümde ham göreli kamera merkezlerini ve ölçüm ışınlarını inceleyin. Demo doğrudan yapay ölçümler ve 5,5 cm radyal derinlik yanlılığı üretir; bağımsız rota deneyi ise analitik derinlik görüntüsünü gerçek ölçüm yolundan geçirir.

**Canlı AR (varsayılan kapalı)** · Güvenli, kontrollü ortamda sokak modelini ve **Deneysel çok görüşlü sabit referans doğrulamasını kullan** seçeneğini açın. Bu seçenek v0.26 belirsizlik ağırlıklı grafiğini de etkinleştirir. Yolun açık olduğunu göstermez.

- **Işınlar ve paralaks**: mevcut zaman damgalı, tekil eşleşmesi doğrulanmış mağaza/giriş ölçümlerinin kamera-nesne vektörü normalize edilerek yönü elde edilir. Yön derinliğin ışın boyunca ölçeğinden bağımsızdır; görüntü kutusu merkezinin aynı fiziksel noktayı temsil etmesi gerekir. Normal ilk ziyaret faktörleri kullanılır; dönüş adayları derinlik sınırını denetleyebilir ama üçgenlemeye katılmaz. Ölçüm bankası, aralık, bellek ve kimlik kuralları v0.26 ile aynı kalır.
- **Ham göreli kamera geometrisi**: en fazla 8 s süren normal ölçümler, ilk optimize kamera pozuna tek bir katı yatay dönüş/öteleme ile hizalanır. Ham XR'nin göreli merkez ve açıları korunur (derinlik grafının zaten etkilenmiş göreli geometrisi kullanılmaz). Her poz derinlik çözümünden en fazla 6 cm ve 1° ayrılabilir. En az üç ayrı kamera merkezi, en az 20 cm çiftli merkez ayrımı, toplam 35 cm taban açıklığı ve 5° ışın açısı gerekir. Aynı noktada telefonun dönmesi yeterli değildir.
- **Koşullu kesişim**: ışınlara en küçük kareler kesişimi uygulanır; görüş grubu sırayla çıkartılıp sonuç tekrar sınanır. Işın başına en çok 3 cm dik uzaklık ve 0,5° açı hatası, dışarıda bırakılan görüşle tutarlılık ve en çok 6 cm aday farkı aranır. Işınların ölçülmüş menzilinde en az 1,5 cm tutarlı işaretli yanlılık ve önceki tahminle uyumlu yönde kanıt yoksa değişiklik yapılmaz. Aday en çok 8,5 cm, uygulanan değişim en çok 6 cm (kesişime doğru 2/3 karışım); önceki *her ölçüm için* 10 cm artık hata ve 35 cm arşiv sınırı korunur.
- **Değişmeyenler**: v0.26 kamera çözümü ve ilk derinlik tabanlı nesne çözümü değiştirilmez; yalnız ayrı geçmiş referans tahmini güncellenebilir. Yeni konum sonraki dönüşe ya da optimizasyonun başlangıcına geri beslenmez. İç derinlik maliyeti artabilir ve bağımsız gerçek hata bilinemediğinden ayrı raporlanır. Üç katman, canlı nesne konumları, manuel işaretler, hafıza sarayı durakları, ses/haptik ve model ağırlıkları değişmedi. Oturum kapanınca veya takip sıfırlanınca geçici ölçümler temizlenir.

[46 sentetik rota karşılaştırması](tests/xr-multiview27.md) 65.968 map ingest çağrısı içeren araştırma deneyidir. 6,4 cm ortak derinlik düzlem yanlılığı ve ötelenmeli görüşlerde sabit referans RMSE **8,030 → 3,834 cm** (yaklaşık %52,3 düşüş), 16/16 referans değiştirildi; kamera çözümü birebir kaldı. Saf dönüşte 6,963 cm yanlılık düzeltilemedi; temiz rotada değişiklik yapılmadı. Tutarsız vitrin merkezlerinde vitrinler taşınmadı, yalnız dört giriş iyileştirildi. 22/22 gerçek çift dönüş kabul, 20/20 olumsuz/tek dönüş bekletildi; dört çift taklit yine yanlış kabul edildi (~1,05 m kamera hatası). Ham kamera hataları, ortak konum/ölçek yanlılığı ve gerçek cephedeki merkez kayması ışınları yanıltabilir. Gerçek telefon/saha doğrulaması yoktur; güvenli navigasyon için kullanmayın.

## 0.26 · Belirsizlik ağırlıklı ortak optimizasyon (deneysel)

**Kamerasız deney** · **Canlı tanıma → 0.26 · Ölçüm belirsizliği ve sağlam ortak optimizasyon**. Aynı yapay rota üzerinde v0.25 ve v0.26 sonuçlarını karşılaştırın. Karışık ve tutarlı derinlik, tüm ölçümleri düşük kaliteli dönüş, değişmiş referans ve ayırt edilemeyen iki bölge örnekleri vardır. Tümü düşük kaliteli dönüş eski modda kabul edilebilirken yeni modda bekletilir; bu gerçek bir dönüşü de geciktirebilir. Yapay deneyde ölçümler ve kalite bilgisi üretilir, gerçek telefonda konum hatası bilinmez.

**Canlı AR (varsayılan kapalı)** · Güvenli, kontrollü bir ortamda sokak modelini ve **Deneysel belirsizlik ağırlıklı ortak optimizasyonu kullan** seçeneğini açın. Bu seçenek v0.23–v0.25 düzeltme seçeneklerinin yerine geçer.

- **Ölçüm kalitesi**: yalnız mağaza ve girişler için eşzamanlı XR derinlik görüntüsünün zaten doğrulanan 3×3–5×5 yamasından medyan mutlak sapma, geçerli tutarlı piksel sayısı/oranı ve fiziksel örnek hücresi boyutu hesaplanır; kamera mesafesi, kutu boyutu, sınıflandırma skoru ve göreli geometri ile birlikte metre cinsinden sezgisel bir ölçek oluşturulur (1,5–12 cm). Eksik metadata düşük güven alır; bozuk metadata en düşük ağırlığı alır. Algılayıcıdan gelen derinlik ya da belirsizlik iddiası kullanılmaz. Skor kalibre edilmiş olasılık değildir.
- **Benzer görüşler**: aynı referansın arşive göre hizalanmış kamera-nesne vektörleri 15 cm içinde kaldığında yeni ölçümün belirsizliği artırılır; eski ağırlıklar değiştirilmez. Bütün dönüş ölçümleri en yüksek belirsizlik ölçeğine ulaşmışsa adayın tamamı reddedilir. Birkaç zayıf ölçümü sessizce çıkartarak dönüş doğrulanmaz.
- **Çözüm**: 4-DOF kamera ve 3-DOF yapısal referans grafiğindeki 3B gözlemlere 4,5 cm nominal ölçeğe göre karesel ters ağırlık (0,2–2,25 katsayı aralığı), büyük artıklara Huber kaybı uygulanır. Koşullu yinelemeli ağırlıklı en küçük kareler ve poz adımları ortak maliyeti artırmamalıdır. Önceki tüm çift bölge, görünüm, hareket, değişim, oturum ve artık hata sınırları (özellikle *her* yapısal ölçüm için 10 cm) korunur. Güvenilir olmayan faktörün düşük ağırlığı bir sert kontrolü atlamaz.
- **Göstergeler**: her optimize edilmiş yapısal referans için ölçüm belirsizliği, artık hata, etkin ölçüm desteği, yerel ölçek ve 0–100 arası bir destek göstergesi. Ölçek ve gösterge kalibre edilmiş kovaryans, doğruluk olasılığı, mutlak konum hata sınırı ya da güvenli mesafe değildir. Ortak derinlik yanlılığı veya aynı görünen iki farklı yer iyi iç tutarlılığa rağmen yanlış konum üretebilir.
- **Üç katman ve mahremiyet**: bu sürümün göstergeleri yalnız oturum içi geçmiş yapısal referans tahminleri içindir. Koni, çöp kutusu ve insan gibi nesneler güncel ölçümlerden ayrı izlenir; elle işaretlenen noktalar/kişisel hafıza durakları otomatik değiştirilmez. Ham görüntü, konum ve belirsizlik oturumlar arasında saklanmaz. Oturum kapatılınca veya takip sıfırlanınca silinir. Ses, titreşim ve model ağırlıkları değişmedi.

[36 sentetik rotanın karşılaştırması](tests/xr-uncertainty26.md) gerçek cihaz veya güvenli yönlendirme testi değildir. Temiz sapmalı rotalarda geçmiş kamera RMSE 16,910 → 16,743 cm, yapısal referans 0,489 → 0,325 cm. Farklı kalitedeki derinlikte referans hatası 2,667 → 2,923 cm arttı. 14 gerçek çift dönüş kabul, 20 olumsuz/tek dönüş bekletildi; iki çift taklit yine yanlış kabul edildi (yaklaşık 1,05 m canlı kamera hatası). Tek başına belirsizlik ağırlıklandırması benzer görünen yerlerin kimliğini doğrulamaz.

## 0.25 · Kamera ve sabit referansların ortak optimizasyonu (deneysel)

**Kamerasız deney** · **Canlı tanıma → 0.25 · Kamera ve sabit nesnelerin ortak optimizasyonu**. İki bölgeli dönüş, tek benzer bölge, değişmiş referans ve iki ayırt edilemeyen kopya bölgeyi karşılaştırın. İlk konumlar ile ortak çözüm konumları çizimde gösterilir; metin listesinde üç eksenli koordinatlar bulunur.

**Canlı AR (varsayılan kapalı)** · Güvenli, kontrollü ortamda sokak modelini ve **Deneysel ortak kamera ve sabit referans optimizasyonunu kullan** kutusunu açın. Bu seçenek v0.23/v0.24 seçeneklerinin yerine geçer. Yalnız eşzamanlı poz ve derinlik ölçümüyle çalışır.

- **Ortak problem**: hareket kenarlarına ve iki bölge dönüş faktörlerine, yalnız doğrulanmış mağaza/giriş noktalarının kamera koordinatlı XYZ ölçümleri eklenir. Dört serbestlik dereceli kamera (X, Y, Z ve yatay yön) ve üç serbestlik dereceli sabit nesne koordinatları koşullu Gauss–Newton adımları ve ağırlıklı konum güncellemeleriyle birlikte iyileştirilir; ilk poz sabittir, nesne arşiv konumu yumuşak öncüldür. Maliyet azalmıyorsa ya da artık hata/sınır kontrolleri geçmiyorsa çözüm kullanılmaz. Bu, tam altı serbestlik dereceli görsel SLAM değildir.
- **Ölçüm güveni ve kaynak sınırı**: iki bağımsız bölge, her birinde en az dört bire bir doğrulanan yapısal referans ve her referans için ayrı kamera ölçümleri gerekir. Ölçüm aynı kesintisiz grafik parçasındaki zaman damgalı pozla eşleşmelidir. En çok 64 yapısal referans, 512 ölçüm, 120 kamera düğümü. İki adayın tüm referansları çözümde yer alır; eksik, belirsiz, değişmiş veya karantinadaki referanslarla ortak dönüş yapılmaz. Aktif eğim/yatış düzeltmesi varsa ilgili ortak çözüm uygulanmaz.
- **Sınırlar**: nesne arşiv konumundan en çok 35 cm kayabilir; gözlem artık hatası 10 cm'yi aşmamalı; son kamera tahmini ikinci bölge hedefinden en çok 8 cm/1,5° ayrılabilir. Toplam canlı dönüşüm sınırı 2 m/20° korunur. Önceki küçük düzeltme eşiği korunur. Çözüm tüm koşulları sağladıktan sonra güncellenir.
- **Üç katmanın ayrımı**: koni, çöp kutusu, insan gibi değişebilir/anlık nesneler ortak sabit referans grafiğine girmez; güncel ölçümden izlenir. Optimizasyonla elde edilen geçmiş sabit referans tahminleri ayrı salt okunur listede gösterilir. Eski elle eklenen konumlar, kullanıcı onayları, hafıza sarayı durakları ve eşleşme arşivi otomatik değiştirilmez. Tahminler güncel engel bilgisi değildir; kalıcı harita veya GPS oluşturulmaz. Sıfırlama ve oturum bitişinde bellek silinir.

[30 sentetik rota karşılaştırması](tests/xr-joint25.md): 31.530 haritalandırma işlemi; doğru çift dönüşler 8/8 kabul, tek/eksik/çelişkili durumlar 20/20 bekletildi, çift taklitler 2/2 yanlış kabul edildi. Sapmalı iki rotada ortak modun kendi geçmiş kamera örneklerinde 57,22 cm → 16,91 cm RMSE (~%70,4 azalma); eski grafik için 19,37 cm (örnekleme farklı). Son kamera hatası eski grafiğe göre iyileşmedi; temiz sabit referans hatası 0,36 → 0,49 cm arttı, gürültülü örnekte 1,901 → 1,894 cm azaldı. Çift taklitlerde ~1,04 m yanlış canlı konum görüldü. Gerçek cihaz/saha doğrulaması yok; güvenli yönlendirme için kullanmayın. Model ağırlıkları, ses ve titreşim değişmedi.

## 0.24 · İki bağımsız bölgeyle doğrulanan poz grafiği

**Kamerasız deney** · **Canlı tanıma → 0.24 · İki bölgeli poz grafiği ve rota sapması**. A ve B başlangıçta öğrenilir. **A dönüşüne ilerle**, ardından **Sonraki adım** ile ikinci eski bölgeye varın. Kesik çizgi ham XR kamera rotası; düz çizgi grafikteki konum tahmini; kareler doğrulanmış konum hedefleridir. Deneyde dört koşul vardır: iki doğru dönüş, tek benzer yanlış bölge, iki çelişkili bölge ve ikisi de ayırt edilemeyen başka bölgeler. Son koşulda **yanlış eşleşme gerçekleşir**.

**Canlı AR (varsayılan kapalı)** · Kontrollü ortamda deneysel sokak modelini ve **Deneysel iki bölgeli poz grafiğini kullan** kutusunu açıp **3B AR ile tanı** başlatın. İki bölgeli mod, işaretli olsa dahi v0.23 tek bölge modunun yerine geçer. Kamera ve eşzamanlı derinlik/poz gerekir. Tek bölge dönüşünün bekletilmesi bilinçli bir tercih: yanlış birleşmeleri azaltmak için bazı doğru dönüşleri de geciktirir veya reddeder. Önceki çalışma modları değişmez.

- **Rota kanıtı**: v0.23 görünüm ve geometri kontrolüne ek olarak, önceden öğrenilmiş iki farklı bölgeden bağımsız referanslar gerekir. İlk adaydan sonra aynı bölgenin tekrarları ikinci oy sayılmaz. İki aday arasındaki ölçülmüş hareket ve yer değiştirme en az 3 m, süre en fazla 60 s olmalı; iki dönüş tahmini her iki kamera konumunda 12 cm ve yönelimde 1° içinde uyuşmalı. Referanslar fiziksel olarak örtüşmemeli. İlk aday beklerken yeni otomatik konum ve öğrenme durdurulur. Kesinti, çelişki veya süre aşımıyla aday kanıtı silinir.
- **Poz grafiği**: en fazla 120 düğüm, 24 doğrulama faktörü. Her düğüm üç eksenli kamera konumu ve yatay dönüşü içerir; kenarlar ardışık ham XR pozlarından hesaplanmış göreli hareketlerdir. İlk poz her kesintisiz parçada sabitlenir; kesintide yapay kenar üretilmez. İki bölgenin doğrulanmış dönüşleri önceki arşivden türetilen mutlak yerel poz faktörleri olarak eklenir. Gauss–Newton ve blok üç köşegenli çözüm geçmiş kamera pozlarını birlikte iyileştirir; artık hata ya da sınır denetimi başarısızsa çözüm kabul edilmez. Sınır dolduğunda yeni grafik düzeltmesi yapılmaz.
- **Ortak dünya çerçevesi**: canlı kamera için v0.23'teki toplam 2 m/20° sınırı ve v0.22 sensör kontrolleri korunur. Büyük düzeltme sonrası otomatik işaretler güncel ölçümden kurulur. Grafik geçmiş kamera pozlarını düzeltir; eski elle işaretlenen noktalar, nesneler veya hafıza sarayı durakları geçmişe dönük taşınmaz. Arşivdeki bölge etiketleri, grafik düğümleri ile bağlantı bilgisidir; tüm nesne koordinatlarını yeniden çözen ortak SLAM değildir.
- **Mahremiyet ve sınırlama**: ham kamera pozları, görünüm özetleri ve grafik yalnızca oturum belleğinde tutulur; takip sıfırlanınca veya oturum bitince silinir. Ses, titreşim, algılayıcı ağırlıkları ve üç katman aynı kalır. İki bölge de aynı görünüm/geometri ve dönüşümle taklit edilebiliyorsa yanlış birleşme hâlâ mümkündür. Bu araştırma aracı yolun açık olduğunu göstermez; gerçek telefon saha doğrulaması yapılmadı.

[26 sentetik rota karşılaştırması](tests/xr-graph24.md) gerçek cihaz doğruluğu değildir. Sapmalı iki rotada aynı anahtar karelerden ölçülen ham geçmiş konum RMSE ortalaması 57,41 cm, grafik sonrası 19,37 cm'dir. Tek yanlış yakın bölgeyi engelleyen iki bölgeli kontrol, iki eşdeğer yanlış bölgeyi içeren adversarial denemede başarısız olmuştur. Geçmiş yatay açının iyileşmesi bu örnekte sınırlıdır.

## 0.23 · Oturum içi bölgeye dönüş (deneysel loop closure)

**Kamerasız deney** · **Canlı tanıma → 0.23 · Önceki bölgeye dönüş ve konum düzeltmesi**. **Dönüşe ilerle** düğmesiyle ilk dönüş karesine atlayın; sonraki iki ölçümle doğrulamayı izleyin. Aynı yer, değişmiş bir referans, görünümü farklı benzer sokak ve ayırt edilemeyen başka sokak senaryoları var. Son örnekte **yanlış eşleşme gerçekleşir**; ham konum hatası sıfırdan 105 cm'ye çıkar. Simülasyon hatanın gerçek değerini bilir, canlı sistem bilmez.

**Canlı AR (varsayılan kapalı)** · Güvenli, kontrollü bir ortamda, **Deneysel sokak modelini de kullan** ve **Deneysel bölgeye dönüş düzeltmesini kullan** kutularını açıp **3B AR ile tanı** seçeneğini başlatın. Kararlı, eşzamanlı kamera/depth ve geçerli XR pozuyla çalışır. Normal 2B kamera veya farklı AR oturumları arasında bölge eşleştirmesi yapılmaz.

- **Bölge arşivi** · En fazla sekiz bölge, her bölgede dört ila sekiz bağımsız giriş/mağaza referansı. Her iki sınıf, tam kutu, yeterli derinlik, ayırt edilebilir küçük görünüm özeti, 80 cm referans ayrımı ve iki boyutlu yatay açıklık gerekir. En az dört uyumlu ölçüm, 750 ms boyunca görülmeden arşiv oluşturulmaz. Bellek dolduğunda yeni bölge eklenmez. Özetler yalnız sınıf, yerel konum ve küçük sayısal görünüm özellikleridir; görüntü dosyası/GPS kaydı oluşturulmaz.
- **Dönüş kontrolü** · Arşivden en az 3 m uzakta iki ayrı ölçümle ayrılma kanıtı, son arşivleme veya kabulden itibaren en az 20 s, eski kamera konumunun 2,5 m çevresine yaklaşma gerekir. Tüm arşiv referansları görünümle bire bir eşleşmeli, göreli geometri ve yükseklik uyumlu olmalı, aynı imzayı başka arşiv bölgesi desteklememeli. En az üç farklı ölçüm ve 500 ms doğrulama sonunda aday dönüş uygulanır. Eksik/çelişkili referans, belirsiz veya yinelenen kutu ya da ölçüm kesintisi doğrulamayı durdurur. Başarısızlık fiziksel bir yapı değişiminin kesin kanıtı değildir.
- **Ortak harita koordinatları** · Döngü düzeltmesi yatay yön ve üç eksenli ötelemedir; v0.22'nin yerel yerçekimi ve üç eksen kontrolleri korunur. Toplam oturum dönüşümü, kabul edilmiş dönüşten sonra en çok 2 m ve 20° ile sınırlıdır; yerel adımların eski sınırları korunur. Tek dönüş adayı 18° ile sınırlıdır; 2,5 cm ve 0,2° altındaki çok küçük düzeltmeler uygulanmaz. Sapmış yolun geçmiş poz grafiği optimize edilmez. Kabulden sonra dönüşüm gerçekten değiştiyse eski otomatik görüntü işaretleri ve onay kanıtı temizlenir, güncel ölçümlerden yeniden oluşturulur. Elle eklenen eski işaretler ve kullanıcı onaylı hafıza sarayı adları değişmez; bunların yeni konuma göre doğruluğu kontrol edilmiş sayılmaz.
- **Sınır ve mahremiyet** · Takip sıfırlanınca veya oturum kapanınca bölge arşivi ve dönüşüm silinir. Bu bir GPS, global harita, tam SLAM/poz grafiği, kalıcı nesne kimliği veya güvenli yönlendirme sistemi değildir. Benzerliğin ölçümle ayırt edilemediği yakın bir yerde yanlış dönüş düzeltmesi mümkündür; bu nedenle canlı seçenek kapalı başlar. Model ağırlıkları, ses ve titreşim değişmedi.

[Sentetik dönüş karşılaştırması](tests/xr-loop23.md) gerçek telefon/geometri ölçümü veya yeni algılayıcı başarısı değildir. Özellikle ayırt edilemeyen sokak örneği güvenlik testinde bilinen başarısızlıktır; kullanıcı/sensör doğrulaması ve gerçek sahada kontrollü denemeler olmadan yönlendirme için kullanılmamalıdır.

## 0.22 · Üç eksenli dönüş ve hareket sensörü doğrulaması

**Kamerasız deney** · **Canlı tanıma → 0.22 · Üç eksenli dönüş ve sensör doğrulaması** bölümünde uyumlu, eksik ve çelişkili yerçekimi ölçümlerini karşılaştırın. 24 adımlık örnekte bir giriş de yer değiştirir. Üretimde kullanılan düzeltme çekirdeği yapay referansları işler.

**İsteğe bağlı canlı sensör** · Uyumlu telefonda, güvenli bir yerde sabit durun. Dikey doğal ekran yönünü kullanın. Canlı tanıma ekranında **Hareket sensörü izni ver** düğmesine basın, ardından **3B AR ile tanı** seçeneğini başlatın. Telefonu önce sabit tutun, daha sonra bulunduğunuz yerde kontrollü şekilde farklı bir açıya eğip yeniden sabit tutun. Kalibrasyon sensör gövde eksenlerini XR kamera pozuna karşı iki farklı duruşta denetler. Sensör/izin yoksa normal görsel yöntem çalışmaya devam eder.

- İvmeölçerin durağan yerçekimi vektörü kullanılır. Jiroskop ve doğrusal ivme ölçümleri hareketli/güvenilmez örnekleri ayırır. Jiroskop hızları veya ivmeölçer değerleri konum ve yönelim üretmek için entegre edilmez. Zamanı, yönü veya bileşenleri doğrulanamayan ölçüm kullanılmaz. Durağanlık için en az 250 ms, en fazla 100 ms örnek aralığı/yaşı gerekir. Yatay doğal ekran, eksik bileşenler ve belirsiz cihaz/kamera eksenleri desteklenmez.
- En az üç bağımsız, iki farklı sınıftan ve yeterli üçgen açıklığına sahip üç boyutlu referansla uygun katı dönüşüm (kuaterniyon) hesaplanır. Çoğunluk referans ve ölçülen yerçekimi uyuşursa iki ardışık ölçümden sonra yön, eğim ve yatış düzeltmesi uygulanır. Üç eksenli dönüş toplam 10°, adım 3° ile, öteleme 60 cm ve adım 15 cm ile sınırlıdır.
- Görsel konumlar, XR kamera matrisi, radar ve yeni derinlik isabetleri aynı dönüşümü kullanır. Durağan yerçekimi olmasa 0.21 görsel düzeltmesi kullanılabilir; bir üç eksenli eğim düzeltmesi uygulanmışsa sensör kesintisinde son düzeltme tutulur ve yeni konumlar bekletilir. Uyuşmayan referans ancak önceki geometrik çoğunluk kurallarıyla karantinaya alınır.
- Sensör verileri sadece tanıma AR oturumu sırasında cihazda okunur; kaydedilmez, gönderilmez ve oturum kapatıldığında silinir. WebXR kendi görsel-ataletsel poz kestirimini yapabilir; bu ek yöntem yerel semantik referans düzeltmesi olarak çalışır.

[Teknik deneyler](tests/xr-tilt22.md) gerçek telefon ölçümü değildir. Hızlı hareket sırasında sensör kanıtı kaybolabilir. Tüm referansların birlikte hareket etmesi, özellikle yatay düzlemde, kamera sapmasından ayırt edilemeyebilir. Yatay yön ve yerçekimi aynı dünya referansına göre mutlak poz/konum garantisi vermez. Bu sürüm navigasyon veya yürüyüş güvenliği için kullanılmamalıdır.

## 0.21 · Yatay yön sapması ve değişen referanslar

**Kamerasız deney** · **Canlı tanıma → 0.21 · Dönüş sapması ve değişen referanslar** bölümünü açın. Dört referansla ve üç referansla aynı yapay sapmayı karşılaştırın. Bir giriş yer değiştirdiğinde dört referanslı deneyde kalan üçü tutarlıysa düzeltme sürer. Üç referanslı deneyde bir referans uyuşmadığında güvenilir çoğunluk yetersiz kalabilir.

- **Yerel katı dönüşüm** · Yerçekimine hizalı Y ekseni etrafında yatay açıyı ve üç eksenli ötelemeyi birlikte tahmin eder. En az üç bağımsız, yeterince ayrık giriş/mağaza ölçümü ve iki farklı sınıf gerekir. Eşleşmeler bire bir olmalı, üç boyutlu geometrik farklar küçük olmalıdır. İki ardışık ölçüm uyuşmadan poz düzeltilmez. Düzeltme radar, yeni derinlik ölçümleri ve otomatik/elle işaretler için aynı koordinat sisteminde uygulanır; eski işaretler kendiliğinden döndürülmez.
- **Değişim şüphesi** · Eşleştirilen referansların kesin çoğunluğu (en az üç) bir dönüşümü desteklerken başka bir referans onlarla uyuşmuyorsa şüpheli ölçüm dışarıda bırakılır. Aynı üç referansla ardışık üç tutarlı değişim kanıtı varsa şüpheli referans bu oturumda düzeltmeden ayrılır. Eski konumu son görülen, doğrulanmamış konum olarak belirtilir; yeni durak onayı kapatılır. Bu, fiziksel değişimin kesin kanıtı değildir; hatalı tespit de aynı sonucu doğurabilir.
- **Önceki davranış** · Henüz sadece iki farklı türde bağımsız referans öğrenilmişse 0.20'nin sınırlı öteleme modu kalır. Üç referanslı moda geçildikten sonra iki referansa düşüldüğünde dönüş tahmini yapılmaz, son dönüşüm korunur. Yakın ve belirsiz eşleşmelerde yeni konum güncellemeleri bekletilebilir.
- **Sınırlar** · Oturum sıfırlanınca düzeltme ve geçici referanslar silinir. Toplam yatay açı düzeltmesi 10° ve yerel öteleme bileşeni 60 cm ile sınırlıdır. Dönüşüm bir GPS veya mutlak poz düzeltmesi değildir; eğim ve yuvarlanma (pitch/roll) düzeltilmez. Referans geometrisi yeterli değilse eğim ile düşey öteleme birbirine karışabilir; belirsiz düşey düzeltme bekletilir. Tüm referansların aynı yönde birlikte değişmesiyle kamera sapması, yalnız bu ölçümlerden kesin ayrılamaz. Fiziksel telefon testi henüz yoktur.

[Yatay yön ve referans değişimi deneyleri](tests/xr-turn21.md) aynı sentetik ölçümleri 0.20 ile karşılaştırır. Mevcut model ağırlıkları korunmuştur.

## 0.20 · Cephe geometrisi ve yerel konum sapması

**Kamerasız deney** · **Canlı tanıma → 0.20 · Telefon konumundaki sapmayı düzelt** bölümünü açın. 19 adımda giriş, mağaza ve çöp kutusunun ölçümlerini, ham telefon konumu ile düzeltme tahminini karşılaştırın. Referanslar kaybolduğunda son öteleme korunur; bu, pozun doğru kaldığının garantisi değildir.

- Geniş, birbirine binen mağaza kutularında yeterli ölçülmüş derinlik varsa yüzeyin düzlemi hesaplanır. İki kenar da derinlikte doğrulanabiliyorsa cephe merkezi daraltılır. Kenarlar görünmüyorsa ortak düzlemdeki merkez tahmini kesin bina merkezi olarak sunulmaz. Kısmi kutuların konumlandırılmaması ve mağazalar için iki tutarlı ölçüm kuralı korunur.
- Oturum içi geçici referanslar için en az dört kararlı ölçüm ve 750 ms gerekir. Giriş ve mağaza birbirinden en az 80 cm uzakta olmalıdır. Birbirinden bağımsız bu iki türün 3B öteleme tahminleri iki ardışık ölçümde uyuştuğunda telefonun yerel pozuna sınırlı bir düzeltme uygulanır. Birbirini tutmayan ölçümler bekletilir; haritadaki eski nesneler kendiliğinden başka yere taşınmaz.
- Kalıcı referans, hafıza sarayına otomatik kaydedilen bir durak değildir. Referans ömrü 20 saniyedir. Oturum sıfırlanınca düzeltme de silinir. Yalnız yerel öteleme düzeltilir; dönüş, ölçek, GPS veya farklı oturumların birleştirilmesi çözülmez.
- İki referans fiziksel olarak aynı yönde taşınırsa yanlış düzeltme oluşabilir. Referans kaybı ya da döndürme hatası, güncel harita ölçümlerini azaltabilir. Bu nedenle bu sürüm güvenli yürüyüş veya engelden kaçınma kararı için kullanılmamalıdır.

[Konum sapması deneyi](tests/xr-drift20.md) ve [geniş cephe deneyi](tests/xr-facade20.md) sayısal karşılaştırmaları ve sınırlamaları açıklar. Mevcut model ağırlıkları değişmedi; fiziksel telefon doğruluğu sınanmadı.

## 0.19 · Sokak nesnelerini birlikte izleme

**Kamerasız deneme** · **Canlı tanıma → 0.19 · Sokaktaki işaretleri takip et** bölümünü açın. **Yatay kayma** sürgüsü veya **Sonraki adım** düğmesiyle sanal telefonu 2,4 m sağa kaydırın. Aynı 3B takip kodu dokuz adımlık yapay ölçümleri işler. Örnekte fotoğraf, ağ bağlantısı veya model gerekmez.

| Adım | Haritada neye bakmalı? |
| --- | --- |
| 1–2 | İki çöp kutusu ve giriş görünür. Mağaza ikinci ölçümde kendi numarasını alır. |
| 3 | Aynı çöp kutusunun iki tespiti birleşir. Beş kutudan dört işaret çıkar. |
| 4–5 | 25 numaralı çöp kutusu ve 28 numaralı mağaza ölçülemez. Kesik çizgiler son konumları gösterir. |
| 6–7 | Çöp kutusu eski numarasıyla döner. Mağaza ikinci ölçümden sonra yeniden güncellenir. |
| 8–9 | Telefonun yeri ve nesnelerin telefona uzaklığı değişir. Dört işaretin numarası korunur. |

**Canlı AR** · WebXR kamera görüntüsü, poz ve eşzamanlı derinlik sağlayan bir cihazda sabit durarak **Canlı tanıma → Deneysel sokak modelini de kullan → Mobil 0.15 · Küçük koni → 3B AR ile tanı** yolunu izleyin. 0.19 haritalama kodunu değiştirir. Mevcut model ağırlıklarını kullanır. **Kamerayı başlat** seçeneğiyle açılan normal kamerada bu 3B takip çalışmaz.

- **Aynı nesnenin iki kutusu** · Takip kodu konum yakınlığı, örtüşme ve derinliği birlikte kontrol eder. Daha önce ayrı konumlara yerleştirilen iki komşu korunur. Mağaza ve giriş iç içe görünse bile ayrı sınıflardır.
- **Kadraja tam sığmadı** · Kenarda kesilen nesnenin adı raporlanır. Görünen parçanın merkeziyle yeni 3B işaret oluşturulmaz. Varsa eski konumun süresi uzamaz. Çok geniş cepheler bu nedenle hiç konumlanamayabilir.
- **İki tespit, konum belirsiz** · Aynı nesneye ait olabilecek iki kutudan birini seçmek zorsa ortak bölgedeki derinlik kontrol edilir. Yeni ve bağımsız ölçümleri bekleyin.
- **Görünüm yardımıyla eşleşti** · İki yakın konum arasında renk ve parlaklık yardımcı olabilir. Yeterli ayrım yoksa ölçüm bekletilir. Görünüme dayanarak seçilen konumda durak ekleme düğmesi açılmaz.
- **Son görülen konum** · Otomatik çöp kutusu en fazla 8 saniye, giriş ve mağaza adayları 30 saniye hatırlanır. Süre son kabul edilen gözlemden başlar. Eski kayıt nesnenin hâlâ orada olduğunu göstermez. Numaralar oturuma özeldir. Bir adayı durağa eklemek için kullanıcının ayrıca onay vermesi gerekir.

[Küçük bir ek kutuyla yapılan yapay deneyde](tests/xr-street19.md) fazla işaret görülen kare sayısı 79/240’tan 0/240’a indi. Doğru konum ölçütünü karşılayan güncel işaretler 193/240’tan 238/240’a çıktı. Aynı boydaki kutuların standart elemeden geçtiği kontrol deneyinde iki sürüm de 528/672 gözlemi doğru konumlandırdı. Eleme sırasında kaybedilen doğru kutuyu harita geri getiremiyor. Elemenin atlandığı zor bir geniş cephe sahnesinde 12 cm içindeki güncel konumlar 39/40’tan 23/40’a düştü.

[89 gerçek fotoğrafta](tests/xr-street19.md#gerçek-fotoğraflarda-görünüm) 211 etiketli bölgenin 61’inden kadraj kontrolü sonrasında kullanılabilir görünüm bilgisi alındı. Görüntüleri saklamayan bu yardımcı özellik fiziksel kimliği kanıtlamaz. Gerçek telefonla 3B konum doğrulaması yapılmadı.

## 0.18 · Aynı koniyi farklı açılardan izleme

**Kamerasız deneme** · **Canlı tanıma → 0.18 · Konilere farklı açılardan bak** bölümünü açın. **Bakış açısı** sürgüsünü 0°’den 180°’ye taşıyın. Sanal telefon 70 cm aralıklı iki koninin etrafında yarım tur atıyor. 90°’de 25 numaralı koni diğerinin arkasında kalıyor. 120°’de aynı numarayla dönüyor. Başta ve sonda ekrandaki sıraları ters.

**Desteklenen telefonda** · Sabit durarak **Canlı tanıma → Deneysel sokak modelini de kullan → Mobil 0.15 · Küçük koni → 3B AR ile tanı** yolunu izleyin. Oturumda gerçek kamera pozu ve eşzamanlı derinlik gerekir. Yeni takip otomatik çalışır. Normal kamera ve tek fotoğraf aynı fiziksel koordinat sistemine sahip değildir. Bu özellikler onlarda çalışmaz.

- **Merkez tahmini** · Farklı açılardan bakıldığında sensör koninin farklı yüzlerini ölçebilir. Yeterince ayrılmış en az üç görüş uyumluysa işaret yaklaşık merkezde tutulur. Telefonu aynı noktada döndürmek tek başına yetmez.
- **İkinci açı bekleniyor** · Yakındaki bir koninin yanına yeni ayrılan işaretin farklı bir açıdan da görülmesi beklenir. Aynı açıdan tekrarlanan yanlış kutular hâlâ geçici bir ikinci işaret oluşturabilir.
- **Son görülen konum** · Bu karede yeni ölçüm yoktur. Otomatik koniler son ölçümden sonra en çok sekiz saniye tutulur. Oturum sıfırlanırsa numaralar ve gözlemler silinir.
- **Görünüm yardımı** · İki adayın konumları birbirine çok yakınsa renk ve şerit düzeni, yalnızca önceki gözlemlerle uyumlu ve rakip koniden belirgin biçimde farklı olduğunda eşleşmeye yardım eder. Benzer iki koninin rengi onları ayırt etmeye yetmez.

### İkinci yapay test dizisi

[11 senaryoda 1.056 kare](tests/xr-orbit18.md) işlendi. Aşağıdaki sayılar 96’şar karelik sahnelerde işaretin bilinen koni merkezine göre 3B konum hatasıdır (RMSE). Düşük değer daha iyidir.

| Sahne | 0.17 | 0.18 |
| --- | ---: | ---: |
| Koninin çevresinde tam tur | 8,75 cm | 2,47 cm |
| Büyük koninin çevresinde tam tur | 10,93 cm | 3,24 cm |
| 6,75 saniyelik kesinti ve karşı yönden dönüş | 10,99 cm | 2,86 cm |
| Aralarında 40 cm bulunan iki koni, ilk koninin hatası | 8,91 cm | 2,71 cm |

İki sürüm de her iki kutunun verildiği 122 karenin tamamında konileri ayrı tuttu. Koni gerçekten 40 cm taşındığında ikisi de bir kare gecikti. Bu deney görüntü algılayıcısını veya telefonun sahadaki hassasiyetini ölçmez. [Gerçek videolardaki görünüm deneyi](tests/xr-orbit18.md#gerçek-video-kutularında-görünüm) ayrı tutuldu. Uygulama yürüyüş güvenliği için doğrulanmadı.

## 0.17 · Telefon hareket ederken koni takibi

**Kamerasız deneme** · **Canlı tanıma → İki koniyi adım adım izle → 0.17 · Çift tespit deneyi** yolunu açın. **Sonraki adım** ile yedi ölçümü inceleyin. İlk karede iki koniden üç kutu geliyor. Dördüncü karede soldaki koni algılanmıyor. Kesik çerçeve son ölçümü gösteriyor. Beşinci karede aynı numarayla geri geliyor. Telefonun sağından soluna geçen bir koninin haritadaki konumu değişmiyor. Kutular, derinlik ve telefon hareketi bu örnekte yapaydır.

**Desteklenen telefonda** · Sabit dururken **Canlı tanıma → Deneysel sokak modelini de kullan → Mobil 0.15 · Küçük koni → 3B AR ile tanı** adımlarını izleyin. Cihazın WebXR üzerinden eşzamanlı kamera, konum ve uyumlu derinlik sağlaması gerekir. 0.17 konum takibi bu modda otomatik çalışır. **Kamerayı başlat** ile açılan normal kamera yalnız kare içi göreli derinlik verir. Onun 0.16 kutu filtresi ayrı bir seçenektir.

- Aynı koninin tekrarlanan kutuları, o karedeki örtüşmeleri ve 3B ölçümleri birlikte değerlendirilerek birleştirilir. Birbirine yakın iki ayrı koni için görüntü ve konum ayrımı kontrol edilir.
- Küçük konilerde telefonun dönüşü ve varsa son ölçülen konum, bir sonraki karede hangi bölgede derinlik okunacağını belirler. O karede kutu ve geçerli derinlik yoksa konum güncellenmez.
- Elle işaretlenen koni, aynı konumdaki otomatik işaretle birlikte tek kez gösterilir. **Geri al** yalnızca elle eklenen işareti kaldırır. Otomatik kayıt hâlâ geçerliyse yeniden görünür.
- Otomatik koniler **değişken** katmanındadır. Güncel olmayanlar **Son görülen konum** olarak en fazla sekiz saniye tutulur. Konum takibi sıfırlandığında veya AR oturumu bittiğinde kayıtlar silinir. Koni numaraları oturum içinde yeniden kullanılabilir.

### Yapay kamera hareketiyle karşılaştırma

[14 senaryolu deneyin](tests/xr-cones17.md) ayarlar sabitlendikten sonra çalıştırılan ikinci dizisinde kamera gürültüsü, görüş açısı ve nesnelerin uzaklığı değiştirildi. Doğru konum için tolerans 12 cm. Tablo 1.008 kareyi kapsıyor.

| Ölçüm | 0.16 | 0.17 |
| --- | ---: | ---: |
| Gerçek koni sayısından fazla işaret görünen kare | 226 | 33 |
| En az bir koninin konumunun eksik olduğu kare | 54 | 5 |
| İki koni de doğru ve güncel olan kare / ikisi de algılanan kare | 180 / 226 | 223 / 226 |
| Bir koninin numara değiştirmesi | 1 | 0 |

Üç ardışık ölçümde gerçek koninin 40 cm yanında aynı yanlış kutu verilince fazladan işaret kaldı. Kalan 33 karenin tümü bu tek senaryoda oluştu. Bu sonuçlar **gerçek telefon hassasiyeti, sokakta tanıma oranı veya güvenli geçiş ölçümü değildir**. Yeni bir algılayıcı eğitilmedi. 0.17, görüntüde bulunan nesnelerin oturum haritasına işlenmesini değiştirir.

## 0.16 · Küçük konileri videoda karşılaştırın

Yeni takip filtresi, **aynı karedeki koni adaylarını** görünüm ve yakın zamandaki konumlarına göre değerlendirir. Sokak modelini bir kez çalıştırır. Önceki iki kareye ait kutular eşleşme için kullanılabilir. Koni o karede bulunmadıysa eski kutu ekrana geri çizilmez.

### Kendi videonuzla deneyin

1. **Canlı tanıma → Videoda konileri karşılaştır → Video seç** yolunu izleyin. Tarayıcının desteklediği, yarım saniyeden uzun bir MP4 veya WebM seçin. Sınır 64 MiB.
2. **Karşılaştırmayı başlat** ile ilk sekiz saniyeyi yarım saniyede bir inceleyin. En çok 16 kare alınır. İlk kullanımda çalışma dosyaları indirilir. Kamera açılmaz, ses çalınmaz ve video sunucuya gönderilmez.
3. **Önceki kare** ve **Sonraki kare** ile kutulara ve metin listesine bakın. Aynı Mobil 0.15 tahminleri takip öncesi, eski ikinci kare kontrolü ve yeni takip ile karşılaştırılır. Ekrandaki toplam, bir koniyi birkaç karede sayabilir. Elenen kutular arasında gerçek koniler de olabilir.
4. **Videoyu temizle** ile dosya seçimini ve sonuçları temizleyin. İnceleme açıkken **İptal et ve temizle** kullanabilirsiniz. Sonuçlar haritaya aktarılmaz.

**Normal kamerada denemek için** deneysel sokak modelini açıp **Mobil 0.15 · Küçük koni** veya **Mobil 0.15 · Sıkı koni** seçin. **0.16 · Küçük koniler için uyarlamalı takibi dene** kutusunu işaretleyin. Takip başlangıçta kapalıdır. Bu seçenek tek fotoğraf veya AR ölçümlerini değiştirmez.

### Üç ayrı test videosunda sonuçlar

Aşağıda [46 karelik masaüstü tarayıcı deneyi](ml/cone16-browser.json) yer alıyor. Boston ve bisiklet yarışı görüntülerinde 19 farklı koni var. Brugge’deki şantiye videosunda koni yok. Aynı koni farklı karelerde tekrar eşleşebildiği için 105 görünür kutu ayrı sayıldı.

| Algılayıcı ve takip | Farklı koni / 19 | Doğru / 105 | Küçük doğru / 104 | Yanlış |
| --- | ---: | ---: | ---: | ---: |
| Standart · Takipsiz | 15 | 60 | 59 | 28 |
| Standart · 0.15 tekrar | 12 | 44 | 43 | 22 |
| Standart · 0.16 takip | 14 | 53 | 52 | 21 |
| Sıkı · Takipsiz | 14 | 55 | 54 | 26 |
| Sıkı · 0.15 tekrar | 12 | 44 | 43 | 20 |
| Sıkı · 0.16 takip | 14 | 52 | 51 | 19 |

**Standart** · Yeni takip, eski kontrolün bulduğu 12 koniyi ve 44 doğru eşleşmenin tamamını korudu. İki farklı koni daha buldu. Eklenen dokuz doğru eşleşmenin hepsi küçük konilerdi. Önceden bulunan hiçbir koni daha geç görünmedi. İşaret kesintisi sayısı altıda kaldı. Takipsiz sonuçla karşılaştırıldığında bir koni tamamen kaçtı ve bir diğeri bir saniye geç göründü.

[Altı kaydın](ml/video16.md) üçü eğitimde, diğer üçü testte kullanıldı. Etiketler yapay zekâ ile hazırlandı, bağımsız insan kontrolü bekliyor. Testler telefonda yürüme veya 3B konum doğruluğunu kapsamaz. [0.16 model kartında](ml/README.md) eğitim, Python sonuçları ve yapay hareket deneyleri bulunuyor.

## AtlasSense sokak modeli

**Kamera izni vermeden denemek için** Kamera ve fotoğraf bölümünde **Türkçe tabelalı örneği aç** düğmesine basın. **Deneysel sokak modelini de kullan** kutusunu işaretleyin ve **Modeli yükle ve analiz et** ile devam edin. Görüntüde soldaki iki mavi koniyi ve arkadaki iki tabelayı arayın. Sağdaki turuncu dikme koni sayılmıyor. Bu yapay sahne eğitimden ayrıldı. Uygulama yalnızca pikselleri yükler ve tahminleri cihazda hesaplar.

**Dokuz sokak modeli seçeneği var.** Sokak modeli başlangıçta kapalıdır. Açıldığında **v0.7 Ayrıntılı** seçilidir. Tek tarama için **Mobil 0.9** (384 piksel) veya **Mobil 0.10** (256 piksel) seçin. **Mobil 0.11** küçük koniler için iki alanı tarayabilir. **Mobil 0.12 · Seçici tarama** koni sinyaline göre en fazla bir alan seçer. 0.11 ve 0.12, 0.9 ağırlıklarını paylaşır. **Mobil 0.13 · Sokak** farklı ağırlıklarla en fazla bir ek bölge tarar. **Mobil 0.14 · Filtreli sokak** aynı ağırlıkları kullanır ve bazı kutuları eler. **Mobil 0.15 · Küçük koni** ve **Mobil 0.15 · Sıkı koni** aynı küçük sinir ağını iki farklı kabul kuralıyla kullanır. Canlı kamerayı durdurup fotoğraf incelemesine geçerseniz model seçiminiz korunur. Unity paketi 0.5.0 sürümündedir.

**Telefonda hız ölçümü** için **Canlı tanıma → Kamerasız hız testi** altında bir model seçip **Mobil modeli bu cihazda ölç** düğmesine basın. En az iki seçenek denediğinizde her modelin ortanca süresini, son denemede bulduğu nesne sayısını, yanlış işaretlerini ve kaçırdıklarını birlikte görebilirsiniz. Mobil 0.11 testte iki bölgeyi de büyütür. Mobil 0.12–0.15 denemelerin kaçında ek bölge tarandığını gösterir. Kamera açılmaz. Aynı örnek görüntü bir ısınmanın ardından 10 kez işlenir. Ortanca ve en uzun süre gösterilir. Bu ölçümde temel tanıma, derinlik veya AR çalışmaz. İlk yükleme için internet gerekir.

Üç ayrı mobil modelin her biri için ONNX verisi yaklaşık 0,70 MB, Base64 içeren modül 0,93 MB, WebAssembly çalışma dosyaları toplam yaklaşık 12 MB tutar. Ayrıntılı, yaklaşık 25 MB ek model ve gerekirse kendi çalışma dosyalarını indirir. Bunlar sıkıştırma ve tarayıcı önbelleği öncesi değerlerdir. Seçilen sokak modeli açılamazsa yalnızca temel tanıma devam eder. Uygulama diğer sokak modelini kendiliğinden indirmez.

| Model etiketi | Katman | Sınır |
| --- | --- | --- |
| Trafik konisi | Değişken | Uzakta ve küçük görünen konilerin çoğu kaçıyor |
| Çöp kutusu | Değişken | Farklı tiplerde ve iç mekânlarda hata olabilir |
| Mağaza cephesi | Sabit adayı | Vitrin, reklam ve tabela karışabilir. Marka veya işletme adı okunmaz |
| Bina girişi | Sabit adayı | Kapının açık, ulaşılabilir veya geçişe uygun olduğu belirlenemez |

### Mobil 0.15 ile küçük konileri bulma

**Kamera ve fotoğraf** bölümünde bir fotoğraf seçin. **Deneysel sokak modelini de kullan** kutusunu işaretleyin. Daha çok küçük koniyi incelemek için **Mobil 0.15 · Küçük koni**, ek adayları daha seçici kabul etmek için **Mobil 0.15 · Sıkı koni** seçin. **Modeli yükle ve analiz et** ile sonucu açın.

Yeni ağ 221 fotoğraftan üretilen 13.493 görüntü parçasıyla eğitildi. 31.496 baytlık katsayı dosyası iki seçenek arasında ortak. Ağ, ilk taramadaki küçük koni adaylarını inceler ve kutuların konumunu düzeltir. Sıkı seçenek ek işaretler için hem özgün parçadan hem de yatay çevrilmiş kopyasından destek ister. İki görünüm de aynı kareden gelir. Canlı görüntüde 20 yer dolduğunda ikincil koniler mevcut işaretlerin yerini almaz.

| Masaüstü Chromium · 242 fotoğraf | Küçük koni / 213 | Doğru koni / 225 | Yanlış koni | Tüm doğru / 758 | Tüm yanlış |
| --- | ---: | ---: | ---: | ---: | ---: |
| Mobil 0.13 | 27 | 31 | 33 | 95 | 110 |
| Mobil 0.14 | 20 | 24 | 23 | 79 | 87 |
| Mobil 0.15 | 35 | 40 | 25 | 95 | 89 |
| Mobil 0.15 Sıkı | 28 | 33 | 22 | 88 | 86 |

**İki seçenek de bu fotoğraflarda 0.14’ün bulduğu 79 etiketin tamamını korudu.** Standart ayarda küçük konilerin %16,4’ü, sıkı ayarda %13,1’i bulundu. Aynı karede en çok bir ek bölge tarandı. Ortanca süre standart karşılaştırmada 31,1 ms’den 41,6 ms’ye, ayrı sıkı karşılaştırmada 46,0 ms’den 64,4 ms’ye çıktı. Telefonda hız ölçülmedi.

Sıkı seçenek ana testin ilk sonuçlarını gördükten sonra eklendi. [Daha önce kullanılmamış 14 fotoğrafta](ml/traffic15.md) küçük koni sayısı 11’den standart ayarda 16’ya, sıkı ayarda 13’e çıktı. İki ayar da önceki 17 doğru koniyi korudu, yanlış sayısı 8’den 9’a çıktı. Yanlış işaretlerde tutarlı bir azalma gösterilemedi. Yapay hareket deneyinde iki ayar da daha önce görülen bir koniyi kaybetti.

[0.15 model kartı](ml/v0.15.md) eğitim, küçük koni tanımı, yeniden üretim ve sınırları açıklar. [Mobil 0.14 sonuçları](ml/v0.14.md) ve [0.13 karşılaştırması](ml/v0.13.md) ayrı tutulur. Türkiye’den 32 test fotoğrafında yalnızca mağaza ve girişler değerlendirildi.

**İkinci kareyi bekleme** düşük skorlu bazı küçük koni ve çöp kutusu işaretleri için isteğe bağlıdır. Bu ayar başlangıçta kapalıdır. [0.15 hareket deneyi](ml/v0.15.md#hareket-deneyi) aynı nesneyi ardışık karelerde doğrulamanın etkisini ölçer.

### Kendi fotoğrafında karşılaştır

1. **Kamera ve fotoğraf** bölümünden kendi dosyanı seç ve **Fotoğrafı etiketle** bölümünü aç. Elle etiketleme için model gerekmez.
2. Fotoğrafta nesnenin karşılıklı iki köşesine dokun veya yüzdeleri yaz. Türünü seçip kutuyu kaydet. Modeli önceden çalıştırdıysan önerileri onaylayabilir, düzeltebilir veya silebilirsin.
3. Yalnızca tamamını kontrol ettiğin türleri işaretle. Boş bıraktığın türler değerlendirme dışı kalır. İşaretlediğin türün kutusu yoksa o türün fotoğrafta bulunmadığını belirtmiş olursun.
4. **Karşılaştırılacak modeller** listesinden **Mobil 0.15 ve Mobil 0.14** çiftini seçip **İki mobil modeli karşılaştır** düğmesine bas. Mobil 0.9 ile karşılaştırma seçenekleri de var. İlk kullanımda çalışma dosyaları indirilir.
5. Tablonun üstündeki metin, ortak bulunan, yalnızca bir modelin bulduğu ve ikisinin de kaçırdığı kutuları sayar. Tablonun altından modeli ve kutuyu seç. Doğru tespitte düz, yanlış işarette kesik, kaçan nesnede noktalı çizgi göreceksin. **Seçili kutuyu büyüt** küçük nesneleri yakından gösterir. Kenar yüzdeleri tam fotoğrafa göredir. İnceleme sırasında model yeniden çalışmaz ve sonuçlar haritaya eklenmez.
6. İstersen **Etiketleri indir (JSON)** ile yalnız etiketleri kaydet. Uygulama fotoğrafı yüklemez ve eğitim başlatmaz. Görüntüyü değiştirince düzenlemeler silinir.

Birden fazla fotoğrafı karşılaştırmak için [yerel saha değerlendirmesi](ml/field-set.md) adımlarını izleyebilirsin. Fotoğraflar ve etiketler bilgisayarında kalır. Sonuçlar sadece kontrol ettiğin türleri kapsar.

### Yakın tarama · v0.7 Ayrıntılı

- **Normal kamera** tam kareyi 700 ms içinde analiz ederse koni olabilecek en güçlü bölgeye bir kez daha bakabilir. Süre yetmezse tek geçişle devam eder. AR tam karede çalışır.
- **Kamerayı durdur ve kareyi incele** kamera akışını kapatır. Son işlenen görüntüyü fotoğraf bölümüne taşır. Ekrandaki işaretler taşınmaz. **Analiz et** ile aynı görüntüyü süre sınırı olmadan tekrar inceleyin.
- **Fotoğraf** modunda tam kareye ve dört sabit bölgeye ek olarak en fazla dört küçük alan incelenir. **Yakın tarama bölgeleri** bölümünü açınca kesik çizgiler ve merkezlerin metin karşılıkları görünür. Bir bölgenin seçilmesi koni tespiti sayılmaz.

**Aynı 63 gerçek test görüntüsünde** konilerin 213’ü küçük, 12’si büyük. Küçük koniler tüm konilere dâhildir. Bir kenarı görüntünün ilgili boyutunun %8’inden kısa olan konileri küçük sayıyoruz.

| Analiz | Küçük koni doğru | Tüm koni doğru | Yanlış koni işareti |
| --- | ---: | ---: | ---: |
| Tek geçiş | 22 | 26 | 16 |
| Kamera, ek taramaya süre yettiğinde | 48 | 52 | 36 |
| Fotoğraf 0.6 | 33 | 40 | 42 |
| Fotoğraf 0.7 | 66 | 73 | 75 |

Kamera karşılaştırması, cihaz süresi uygulanmadan yapılan 2B kutu ölçümüdür. Yavaş cihazlarda kazanım sınırlı olabilir. Yanlış işaretler arttı ve fotoğrafta 147 küçük koni hâlâ kaçıyor.

### Mağaza cepheleri

Normal kamera son iki işlenmiş karede benzer konum ve boyuttaki kutuları eşleştirir. Aday beklerken sayı gösterilir. AR için iki ayrı karede uyumlu 3B ölçüm gerekir. Görüntü değişirse doğrulama gecikebilir. Hafıza sarayına kayıt için kullanıcı onayı korunur.

Ayrıntılı modelde 31 gerçek fotoğraftan üretilen kaydırma ve yakınlaştırma dizilerinde ilk kareler hariç yanlış mağaza işaretleri 81’den 64’e, doğru işaretler 84’ten 70’e indi. Sabit görüntülerde tekrarlanan hatalar sürdü. Bu sonuçlar gerçek video veya telefon performansını ölçmez. [Deneyler, sınırlar ve çalıştırma adımları](ml/README.md).

## Canlı tanıma

**Canlı tanıma** sekmesi önce çevrim dışı bir sokak örneği gösterir. Telefon konumunu kaydırın ve katmanları tek tek kapatın. Bu sahne önceden tanımlanmış kutularla ve yapay derinlikle çalışır. Kamera iznini reddettiğinizde veya bağlantı kesildiğinde nesne listesi temizlenir. Örnek mesafeleri ancak **Örneği aç** ile yeniden gösterilir. Gerçek kamera iki ayrı düğmeyle açılır. Telefonda HTTPS veya cihaz üzerinde localhost kullanın.

- **Kamerayı başlat** arka kamerayı tercih eder. Model nesneleri cihazda tanır. Çerçeveler son işlenen karenin üzerine çizilir, canlı önizleme ayrıca gösterilir. Göreli derinlik modeli yüklenince aynı karedeki nesneler üç boyutlu bir kadrana yerleşir. Ölçek her karede değişebilir. Metre ölçülmez, ayrı kareler birleştirilmez. Derinlik yoksa yalnızca görüntü konumu ve etiketler gösterilir.
- **3B AR ile tanı** aynı WebXR karesinin görüntüsünü, derinlik örneklerini ve kamera konumunu kullanır. Aşağıdaki AR özelliklerine ek olarak [ham kamera erişimi](https://immersive-web.github.io/raw-camera-access/) ve görüntüyle uyumlu [CPU derinliği](https://immersive-web.github.io/depth-sensing/) gerekir. Görüntü alınamıyorsa elle işaretlemeyi kullanın. Yalnızca görüntü varsa modelin buldukları metinle özetlenir. Uygulama bunlara 3B konum atamaz.
- **Doğrula ve durağa ekle** seçeneği kadrajdaki sabit adayının en fazla 1,5 saniye aralıklı iki ölçümü 20 cm içinde uyuştuğunda görünür. Konum bilgisi eskidiğinde veya son analizde görüntü, tespit ya da derinlik eksikse onay kaldırılır. **Son görülen konum** geçmiş bir gözlemdir. Yeniden onay için iki yeni uyumlu ölçüm gerekir. Hafıza sarayına yalnızca onaylanmış durak adı ve kayıt bilgisi aktarılır. Oturumu kapatıp açınca aynı fiziksel noktayı bulma desteği yoktur.

| Otomatik katman | Örnek | AR haritasında son ölçümden sonra en fazla |
| --- | --- | --- |
| Anlık | Yaya, hayvan, hareket ettiği tahmin edilen araç | 2 saniye |
| Değişken | Otomobil, bisiklet, sandalye, koni, çöp kutusu | 8 saniye |
| Sabit adayı | Trafik ışığı, dur levhası, parkmetre, bank, yangın musluğu, mağaza, giriş | Onaylanana kadar 30 saniye |

Kişilere kalıcı kimlik atanmaz. Sabit adayları ve değişken nesneler, sınıf ve 3B yakınlıkla eşleştirilir. Yakın iki eşleşme ayırt edilemiyorsa o ölçümle işaret güncellenmez. Araçlarda 1,5 saniyelik pencere içinde 40 cm üzerindeki yer değiştirme anlık katmana geçiş için deneysel bir ipucudur. Sensör hatası ve kutunun farklı bir yüzeye kayması yanlış hareket izlenimi verebilir. Bir nesnenin görünmemesi kaldırıldığı anlamına gelmez.

Canlı tanımada en düşük model skoru 0,60'tır. Bu skor bir güvenlik olasılığı değildir. İşlemciye bağlı olarak normal kamera saniyede en fazla dört, AR beş analiz başlatır. AR’de nesne konumu için önce en fazla 48 × 48 derinlik örneği alınır. Kutunun ortasında 3 × 3 ile 5 × 5 arasındaki bölgenin en az %75'i tutarlı olmalıdır. 0,3–5 m aralığı dışındaki derinlikler ve 1,2 saniyeden geç gelen AR sonuçları kabul edilmez. En fazla 20 otomatik 3B işaret bulunur. Küçük, örtülü veya az ışık alan nesneler atlanabilir. Kutunun merkezinde arka plan ölçülebilir.

**Küçük nesnelerde 3B konum** · İlk karede kutuya en az 3 × 3 ölçüm sığmıyorsa uygulama nesneyi haritaya yerleştirmez. Önce eksik örnekli kutulara öncelik verir. En fazla dört bölge için bir saniyeye kadar örnekleme ipucu tutar. Küçük konilerde bu bölgeler yeni kamera açısına göre yeniden hesaplanır. Derinlik sensörü destekliyorsa o karede her merkezin çevresinden en fazla 11 × 11 ek örnek okur. Bu adımda nesnenin yeniden görülmesi gerekir. Konum yalnızca o anki görüntü, derinlik ve kamera pozuyla hesaplanır. İlk karedeki tahmin, durağı onaylamak için gereken iki ölçümden biri sayılmaz. Küçük nesnenin yer değiştirmesi veya ölçümlerin tutarsız olması hâlinde konum alınamayabilir.

Canlı model **EfficientDet-Lite0** için ilk yüklemede kod ve ağırlıklar yaklaşık 16 MB tutar. Normal kameranın isteğe bağlı derinlik modeli ve çalışma ortamı yaklaşık 48 MB daha gerektirebilir. Hızlı algılayıcı yüklenemezse YOLOS Tiny denenir. Temel modellerin sınıf listesi sınırlıdır. Dört ek sınıfı denemek için oturumu başlatmadan önce sokak modelini açın. Bariyer gibi diğer nesneleri **Canlı 3B** ekranında elle işaretleyin.

## Telefon hareket ederken konum takibi

**Canlı 3B → Hareketi oynat** ile kamerasız başlayın. Telefon yana ve öne hareket eder, döner, sonra ilk konumuna geri gelir. Çarşı girişini seçip haritadaki XYZ konumuyla telefona göre yönünü karşılaştırın. Giriş başlangıçta 5 m öndedir. Telefon 1 m ileri gittiğinde mesafe 4 m olur. 180° dönünce giriş kadrajdan çıkar ve radarın arkasında kalır. Bu senaryo yapay ölçüm kullanır.

### Hareket ve kesintiler

Sabit adaylarında ve koni, çöp kutusu, bariyer gibi nesnelerde son 1,5 saniyeden en fazla beş uyumlu konum arasından diğerlerine toplam uzaklığı düşük bir ölçüm seçilir. Yerleşmiş işaretin 20 cm üzerindeki ani kayması ikinci gözlemle kontrol edilir. Gerçekten taşınan bir nesne veya aynı yöndeki ikinci bir nesne bu yüzden daha geç görünebilir. İnsanlar bu konum filtresinden geçmez. Dönen derinlik görüntüsünde örnekleme adımı sensör eksenleriyle birlikte ayarlanır.

Yakın iki nesneden biri zaten izleniyorsa ikinci işaret için iki ayrı karede tutarlı ölçüm gerekir. Yeni ayrılan bir koni üçüncü ölçümle doğrulanana kadar sadece o anda algılandığında gösterilir. Kısa bir kesintide eski konum korunabilir. Tekrar onay için iki yeni ölçüm beklenir. Kesintide güncellenmeyen işaret, o anda algılanmış sayılmaz.

[3B karşılaştırmada](tests/xr-recovery.md) 2,6 m ileride ve 36 cm aralıklı iki koninin birlikte güncellendiği kare sayısı 0/108’den 107/108’e çıktı. On kısa kesinti içeren giriş deneyinde gösterilen konumun hatası (RMSE) 2,62 cm’den 1,20 cm’ye indi. [İlk 100 karelik deneyin kaydı](tests/xr-stability.json) eski sürüme aittir. Dar kutularda, sonraki kare için en fazla dört küçük bölgede daha sık derinlik okuması yapılabilir. 5 m sınırının ötesindeki derinlikler elenir. Bu deneylerde konum ve kutular yapaydır. Gerçek telefon hassasiyeti veya kamera başarısını ölçmezler.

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

Canlı tanıma sırasında uygulama mikrofon istemez. Algılama için gereken kamera kareleri bellekte işlenir, diske kaydedilmez. Canlı tanıma ekranından çıkınca normal kamera akışı durur. Pozlar, 3B işaretler ve yüzey örnekleri geçicidir. AR’de koni eşleştirmesi için tutulan en fazla dört renk ve şerit özeti ile on görüş örneği yalnızca oturum belleğindedir. Bunlar kişilere uygulanmaz ve hafıza sarayına kaydedilmez. Hareketli nesneler yüzey örneklerinde kısa süreli iz bırakabilir. Hafıza sarayına aktarım isteğe bağlıdır ve 3B koordinatları içermez.

Güncel görüntü ve derinlik verisi kare değiştirilene veya kapatılana kadar bellekte tutulur. Karşılaştırma için seçtiğiniz ilk karenin küçük gri kopyası (uzun kenarı en fazla 192 piksel) ve anlık olmayan nesne işaretleri bellekte kalır. Görüntüde kişiler bulunabilir. Referansı silmek, görüntüyü kaldırmak, örnek sokağa dönmek veya sayfadan ayrılmak bu geçici kaydı temizler. Uygulama pikselleri bir analiz servisine yüklemez. İndirilen üçüncü taraf kod ve modeller için jsDelivr, storage.googleapis.com, Hugging Face ve dosya dağıtım sunucularıyla bağlantı kurulur. Model dosyaları tarayıcı önbelleğinde kalabilir.

Durakları saklamak varsayılan olarak kapalıdır. Seçerseniz aynı tarayıcıdaki yerel depoya durak adı, ipucu, tanımlayıcı, katman ve kaynak türü yazılır. Görsel, kişi kaydı ve XYZ yazılmaz. Saklama kutusunun işaretini kaldırarak tarayıcı kaydını silin. Ortak cihazlarda hassas adres ve kişisel bilgi girmeyin.

**Birden fazla sekmede kayıt** · Geçici bir sekmede yapılan düzenleme kalıcı kayda dokunmaz. Açık kayıtlar tarayıcının Web Locks desteğiyle sırayla güncellenir. Eşzamanlı eklemeler, önceki sıra ve ipuçları değişmemişse birleştirilir. Sıra, içerik, silme veya kapasite çakışmasında cihazdaki liste korunur. Yerel düzenleme sekme kapanana kadar kalır. **Kayıtlı listeyi aç** bu sekmedeki listeyi cihazdakiyle değiştirir. Eski kayıtlara uyumluluk korunur. Tüm sekmelerde güncel sürümü kullanın. Eski sürümler kilidi kullanmaz.

Tarayıcı yazmaya izin vermezse uygulama hata bildirir ve yeniden deneme sunar. Web Locks yoksa cihazdaki kayıt değiştirilmez. Dosya adresinden çalışırken kalıcı depoya erişim tarayıcıya bağlıdır. Kalıcılık deneyi için aynı HTTPS veya localhost adresini kullanın.

## Geliştirme ve test

```sh
# .NET 8 SDK
dotnet run --project tests/CoreTests.csproj -c Release
# Node.js 22.7 veya üzeri
node --test demo/*.test.*
```

Tek HTML üretmek için Python 3 ve `esbuild` gerekir. Derleme aracı PATH üzerinde olmalı veya `ESBUILD` ortam değişkeni çalıştırılabilir dosyayı göstermelidir. Örnek sokak ve elle işaretleme çevrim dışı çalışır. Mobil model ile Ayrıntılı modelin algılama katmanları HTML dosyasına dâhildir. Çalışma dosyaları için ilk kullanımda bağlantı gerekir. Büyük görüntü modelleri ilk kullanımda indirilir.

```sh
python3 scripts/build_demo.py dist/AtlasSense.html
```

[Doğrulama senaryoları](tests/README.md) mobil ekranları, erişilebilirliği, sensör hatalarını ve kayıt silmeyi kapsar. Unity editörü, gerçek derinlik sensörü ve görme engelli katılımcılarla saha doğrulaması yapılmadan bu deney bağımsız hareket desteği olarak kullanılmamalıdır.

## Lisans ve üçüncü taraf bileşenleri

AtlasSense kaynak kodu [MIT](LICENSE) lisanslıdır. AtlasSense tarafından eğitilmiş [temel](demo/street-weights.mjs), [ayrıntılı](demo/detail-weights.mjs), [mobil](demo/mobile-weights.mjs), [Mobil 0.10](demo/compact-weights.mjs), [Mobil 0.13](demo/street13-weights.mjs) algılama katmanları, [Mobil 0.14 filtre katsayıları](demo/street14-filter.mjs), [Mobil 0.15 koni ağı](demo/cone15-weights.mjs) ve [0.16 takip katsayıları](demo/cone16-rule.mjs) ayrı olarak [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/) ile sunulur. Dağıtımda [model kartı ve atıfları](ml/README.md) koruyun. Harici model ve araçların kendi lisansları vardır. Mobil modül, TorchVision MobileNetV3 Small modelinin dönüştürülmüş ilk 10 bloğunu içerir. Eğitim fotoğrafları depoda tutulmaz. [Türkiye](ml/turkiye14.md) ve [koni](ml/traffic15.md) fotoğrafları ile [video kayıtlarının](ml/video16.md) atıfları ayrı listelenir.

- [TorchVision MobileNetV3 Small](https://download.pytorch.org/models/mobilenet_v3_small-047dcff4.pth), [TorchVision lisansı](ml/torchvision-LICENSE) ve [ONNX Runtime Web 1.23.2](https://www.npmjs.com/package/onnxruntime-web/v/1.23.2)
- [MediaPipe Tasks Vision 0.10.35](https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.35/vision_bundle.mjs) ve [nesne algılama kılavuzu](https://ai.google.dev/edge/mediapipe/solutions/vision/object_detector/web_js)
- [EfficientDet-Lite0](https://huggingface.co/litert-community/MediaPipe-ObjectDetector-EfficientDet-Lite0) ve [int8 v1 ağırlıkları](https://storage.googleapis.com/mediapipe-models/object_detector/efficientdet_lite0/int8/1/efficientdet_lite0.tflite)
- [Transformers.js 3.7.6](https://github.com/huggingface/transformers.js/tree/3.7.6) ve ONNX Runtime Web
- [DINOv2 Small, ONNX q8](https://huggingface.co/Xenova/dinov2-small/tree/c2bb04a51fab207c420665f1946016107bffc701)
- [YOLOS Tiny model sürümü](https://huggingface.co/Xenova/yolos-tiny/tree/4c9a10a995f309a4183e74e0f5e9963418e7462d)
- [Depth Anything V2 Small model sürümü](https://huggingface.co/onnx-community/depth-anything-v2-small/tree/4472b7362082ad9968fee890ca0f1e5aca36b93d)
- [Unity AR Foundation](https://docs.unity3d.com/Packages/com.unity.xr.arfoundation@6.0/manual/index.html)
