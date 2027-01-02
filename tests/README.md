# Doğrulama planı

## Otomatik kontroller

Depo kökünde `dotnet run --project tests/CoreTests.csproj -c Release` ve `node --test demo/*.test.*` çalıştırın. C# testleri Unity çalıştırıcısını gerektirmez. Derinlik düzlemleri, kamera iç parametreleri, zaman aşımı, çoklu gözlem, gizlilik, karar katmanları ve hafıza sarayının JSON dönüşümü kontrol edilir. Node testleri tarayıcı mantığını örnek ölçümlerle sınar.

### Sokak modelini sınama

[Model ortamını](../ml/README.md) kurduktan sonra `python -m unittest discover -s tests -p 'test_*.py'` çalıştırın. Ağ gerekmez. PyTorch ve Node aynı girdi üzerinde 10.240 ham çıktıyı karşılaştırır. Denetimler ayrıca küçük kutu etiketlerini, görüntü kimliklerini, yalnız eğitimde yapılan kırpmaları, Türkçe sokak üreticisini ve ikili ağırlıkları kapsar. Testler gerçek sokak performansını ölçmez.

**Kamera ve fotoğraf** bölümünde **Türkçe tabelalı örneği aç** düğmesiyle iki mavi koninin ve kasap ile terzi tabelalarının olduğu görüntüyü yükleyin. Henüz tahmin görünmemeli. Deneysel sokak modelini açıp analiz başlatın. İşaretlerle görüntüyü karşılaştırın. Tahmin edilen her mağaza bölgesinin ayrı bir mağaza olduğu varsayılmamalı. Görüntüyü kaldırdığınızda açıklama, görüntü ve işaretler kaybolmalı.

v0.7 Ayrıntılı seçildiğinde yakın tarama ve mağaza doğrulamasını ayrıca sınayın.

1. Yakın tarama bir alan seçtiğinde **Yakın tarama bölgeleri** bölümünü açın. Çizgiler ve merkezlerin yüzdelik konumları eşleşmeli. Paneli kapatınca çizgiler, görüntüyü kaldırınca panel de kaybolmalı.
2. Normal kamerada ilk işlenen karede koni ve giriş görünebilir. Mağaza ikinci tutarlı kareyi beklemeli. Bağlantı kesilince veya çözünürlük değişince önceki adayla eşleşme yapılmamalı.
3. **Kamerayı durdur ve kareyi incele** ile kamera akışının kapandığını, fotoğrafın işaretsiz olduğunu ve sonucun ayrıca analiz başlatana kadar boş kaldığını kontrol edin. Bu aktarım görüntüyü dosya olarak kaydetmez.
4. AR’de yalnız ilk geçerli mağaza ölçümünü verin. Bekleme bilgisi görünmeli. Araya derinliksiz bir kare koyun. Sonraki tek ölçüm kayıt açmamalı. İki uyumlu ölçümün ardından onay düğmesi görünmeli.

### Uçtan uca tarayıcı kontrolü

Python 3.9 veya üzeri bir sanal ortamda Playwright ve Chromium kurduktan sonra aşağıdaki altı testi çalıştırın. Özel Chromium yolu için `CHROMIUM` ortam değişkeni kullanılabilir. Testler yerel dosyaları ve üretilen görüntüleri kullanır. Kamera izni ve model ağırlıkları gerekmez.

```sh
python -m pip install playwright
python -m playwright install chromium
python tests/browser_smoke.py
python tests/motion_xr_smoke.py
python tests/live_camera_smoke.py
python tests/recognition_xr_smoke.py
python tests/street_camera_smoke.py
python tests/pair_example_smoke.py
```

İkinci test desteklenmeyen tarayıcıyı, aynı sayfada yeniden denemeyi, sentetik WebXR konumlarını, derinlik desteği olan ve olmayan kareleri, kesintiyi ve kayıt izinlerini sınar. WebXR cihazının kendisi ve özel WebGL katmanı bu testte taklit edilir. 2B çizim ve arayüz gerçek Chromium üzerinde çalışır.

Üçüncü test, canvas üzerinden üretilen video akışında izin reddi, tekrar başlatma, filtreler, göreli ve eksik derinlik, kapanış ve gecikmiş sonuçları sınar. Dördüncü test gerçek WebGL tarayıcı kodunu yapay XR verileriyle çalıştırır. Görüntü yönünü, üç katmanı, kullanıcı onayını, ölçüm anındaki pozu, konum takibinin sıfırlanmasını ve derinlik yokken işaret üretilmemesini denetler. Her iki test de model çıktısını taklit eder. Testteki koni etiketi gerçek model desteği anlamına gelmez.

Beşinci test, sokak modelinin isteğe bağlı yüklenmesini, arıza durumunda temel modelle devam edilmesini, dört sınıfın doğru katmana gidişini, AR onayını ve kaynakların kapatılmasını sınar. Cihaz ve algılayıcı sonuçları yapaydır. Gerçek verilerdeki performans [model kartında](../ml/README.md) yer alır.

Eğitim bağımlılıkları kurulduğunda `python -m unittest discover -s tests -p 'test_*.py'` komutu, veri bölümlerini, kutu dönüşümlerini, eşleştirme kurallarını, sentetik veri üretimini ve tarayıcı ile PyTorch arasındaki 5.120 çıkışın sayısal uyumunu denetler. Bu testlerde internet veya eğitim fotoğrafı gerekmez.

### 0.28 · Fiziksel özellik noktaları

[Bağımsız sentetik RGB ve derinlik rotaları](structural28.md). Kutular kontrollü olarak üretilir; piksel, derinlik, köşe çıkarımı ve takip kodu gerçekten çalışır. Kutu merkezinin kendi gerçek merkezine hatası ile köşenin kendi fiziksel konumuna hatası ayrı hesaplanır. Opt-in entegrasyon testi semantik harita/telefon pozunun eşitliğini, senkron derinlik ve temizleme kurallarını denetler.

```sh
node --test demo/structural-*.test.mjs
node tests/structural28_benchmark.mjs > /tmp/structural28.json
python tests/structural28_smoke.py
```

Tarayıcı testi tek dosya HTML ile de çalışır. Gerçek cihaz kalibrasyonu, model doğruluğu ve güvenli navigasyon bu testlerle doğrulanmaz.

### 0.27 · Çok görüşlü doğrulama

[46 sentetik rota ve yedi çalışma modu karşılaştırması](xr-multiview27.md). Yeni modda kamera, derinlik grafı ve önceki ölçüm faktörleri v0.26 ile birebir karşılaştırılır. Bağımsız merkezler, saf dönüş, tutarsız kutu merkezi, ortak derinlik yanlılığı ve kopya bölgeler sınanır. Kontrollü kamera/derinlik girdileri gerçek telefon doğrulaması değildir.

```sh
node --test demo/multiview-landmarks.test.mjs demo/multiview-graph27.test.mjs demo/multiview-lab27.test.mjs
base=$(mktemp -d)
git archive 7136041d3f63e6e5c427c860ac7f78d9fbe4c22c demo | tar -x -C "$base"
node tests/xr_multiview27.mjs "$base/demo" > /tmp/xr-multiview27.json
python tests/multiview27_smoke.py
```

Tarayıcı testi `--html /path/to/AtlasSense-0.27.0.html` ile tek dosyalık pakette de çalışır. Yalnız sağlanan yapay koşullarda hatayı azaltır. Kamera pozuna bağımlı ışın kesişimi bir bölgenin kimliğini doğrulamaz.

### 0.26 · Belirsizlik ağırlıklı ortak optimizasyon

[36 sentetik rota ve beş modun karşılaştırması](xr-uncertainty26.md). Eski modun sayısal eşdeğerliği, gerçek ve yanlış dönüşler, karışık kalitedeki ve ortak yanlılık içeren analitik derinlik ölçümleri sınanır. Kamera, derinlik, IMU ve tespit girdileri sentetiktir. Ölçüm desteği kalibre edilmiş konum doğruluğu değildir.

```sh
node --test demo/uncertainty-graph26.test.mjs demo/landmark-uncertainty26.test.mjs demo/uncertainty-lab26.test.mjs
base=$(mktemp -d)
git archive 94f19394eebb612733ed9d3c663a97dd02d9581f demo | tar -x -C "$base"
node tests/xr_uncertainty26.mjs "$base/demo" > /tmp/xr-uncertainty26.json
python tests/uncertainty26_smoke.py
```

Tarayıcı testi `--html /path/to/AtlasSense-0.26.0.html` ile tek dosyalık pakette de çalışır. Testler gerçek telefon üzerinde doğrulama yerine geçmez. Kamera-nesne faktörlerinin kalitesi iyi görünse bile özdeş iki bölge hâlâ yanlış kapanabilir.

### 0.25 · Ortak kamera ve nesne grafiği

[30 yapay rota, beş çalışma modu ve hata karşılaştırması](xr-joint25.md). Kamera/depth, IMU ve nesne tespitleri sentetiktir; gerçek telefon veya güvenli navigasyon doğrulaması değildir.

```sh
node --test demo/joint-graph25.test.mjs demo/landmark-observations.test.mjs demo/joint-lab25.test.mjs
base=$(mktemp -d)
git archive 0de7756ab8197ad305bde5f1b52aa30f9ff1e189 demo | tar -x -C "$base"
node tests/xr_joint25.mjs "$base/demo" > /tmp/xr-joint25.json
python tests/joint25_smoke.py
```

Tarayıcı testi aynı zamanda `--html /path/to/AtlasSense-0.25.0.html` ile bağımsız HTML paketinde çalışır. Çift taklit senaryosunun yanlış kabulü belgelenmiş bir başarısızlıktır; tüm referans hatalarının azalması beklenmez.

### 0.24 · İki bölge ve poz grafiği

[26 yapay rota, beş çalışma modu ve kritik çift-benzer-bölge sınırı](xr-graph24.md). Gerçek telefon ya da tanıma modeli kullanılmaz.

```sh
node --test demo/pose-graph.test.mjs demo/route-gate.test.mjs demo/graph-lab24.test.mjs
base=$(mktemp -d)
git archive 1457b87f131baba3f44226fa8bca6ed24feefa74 demo | tar -x -C "$base"
node tests/xr_graph24.mjs "$base/demo"
python tests/graph24_smoke.py
python scripts/build_demo.py /tmp/AtlasSense-0.24.0.html
python tests/graph24_smoke.py --html /tmp/AtlasSense-0.24.0.html
```

- Ardışık ham pozlar ile göreli kenarlar, yaw sarmalama, ayrı grafik parçaları, süre/kapasite sınırları, doğrulama artık hataları ve başarısız çözümün geri alınması test edilir.
- İki bağımsız arşiv kaydı, aynı yerin tekrar oyu, yeni arşiv, çelişki, kesinti, zaman aşımı ve ayırt edilemeyen çift bölge sınanır. Grafik modunun kapalı olduğu iki eski çalışma seçeneğinde v0.23 ile eşitlik kontrol edilir.

### 0.23 · Oturum içi bölgeye dönüş

[Sentetik dönüş testi ve bilinen yanlış eşleşme](xr-loop23.md). Gerçek algılayıcı veya telefon kullanılmadan aynı hazır kamera/depth ölçümleri v0.22 ile, v0.23 kapalı ve açıkken karşılaştırılır. Ayırt edilemeyen iki sokak deneyi bilerek yanlış dönüş eşleşmesini gösterir.

```sh
node --test demo/loop-closure.test.mjs demo/loop-correction.test.mjs demo/loop-lab23.test.mjs
base=$(mktemp -d)
git archive eb9a7005033f7d646febe51d68b68563b6ae659e demo | tar -x -C "$base"
node tests/xr_loop23.mjs "$base/demo"
python tests/loop23_smoke.py
python scripts/build_demo.py /tmp/AtlasSense-0.23.0.html
python tests/loop23_smoke.py --html /tmp/AtlasSense-0.23.0.html
```

- Yalnız uyumlu AR tanıma oturumunda ve açık izinle etkinleştirilir. Kamera/derinlik kesintisi, geç gelen kare, eksik/değişen referans, tekrarlanan kutu, arşiv dolması, dönüşüm sınırı ve takip sıfırlaması test edilir.
- Yeni otomatik konumlar kabulden sonra yeniden ölçülür. Dönüşüm değiştiğinde önceki otomatik işaretler silinir; elle işaretlenen eski konumlar yeniden doğrulanmaz. Bunları güvenli engelden kaçınma veya navigasyon için kullanmayın.

### 0.22 · Üç eksenli dönüş ve hareket sensörü

[Karşılaştırma raporu](xr-tilt22.md) sabit sentetik kamera/depth ve sensör girdileriyle önceki sürümü karşılaştırır. Sensör örnekleri gerçek telefon verisi değildir.

```sh
node --test demo/rigid-transform.test.mjs demo/landmark-correction.test.mjs demo/imu-evidence.test.mjs demo/tilt-lab22.test.mjs
base=$(mktemp -d)
git archive 4105be433122246f604c0471f300907eb2714c08 demo | tar -x -C "$base"
node tests/xr_tilt22.mjs "$base/demo"
python tests/imu_fusion_xr_smoke.py
python tests/tilt22_smoke.py
python scripts/build_demo.py /tmp/AtlasSense-0.22.0.html
python tests/tilt22_smoke.py --html /tmp/AtlasSense-0.22.0.html
```

- Sahte DeviceMotion olayları ve WebGL kamera cihazıyla izin öncesi/sensör oturumu sonrası dinleyicilerin açık olmadığını, iki durağan duruşla kalibrasyonu, kamera poz hatası sırasında yeni işaretlerin aynı koordinat sisteminde kalmasını ve sensör kesintisinde onayın beklemesini kontrol edin.
- Eksik, geciken, dönen, doğrusal ivmelenen, farklı ekran yönündeki veya eksenleri uyuşmayan sensör örneklerini sınayın. Gerçek telefon için izin ve eksen kalibrasyonu ayrıca ölçülmelidir.
- Eğim düzeltmesi kullanılabiliyor olsa da yürürken kullanılmamalıdır. Sistem kayıp ölçümde yolun açık olduğunu kanıtlamaz.

### 0.21 · Yatay yön ve değişen referanslar

[Karşılaştırma ve kapsam](xr-turn21.md) 18 senaryoyu iki farklı sentetik dizide inceler. Girdi kutuları ve derinlik bilgisi hazırdır; gerçek model veya telefon gerekli değildir.

```sh
node --test demo/landmark-correction.test.mjs demo/yaw-transform.test.mjs demo/turn-lab21.test.mjs
base=$(mktemp -d)
v21=$(mktemp -d)
git archive 973efdd85a3308d407eb1b41dfc3631926e9468a demo | tar -x -C "$base"
git archive 4105be433122246f604c0471f300907eb2714c08 demo tests/xr_turn21.mjs | tar -x -C "$v21"
node "$v21/tests/xr_turn21.mjs" "$base/demo"
python tests/yaw_correction_xr_smoke.py
python tests/turn21_smoke.py
python scripts/build_demo.py /tmp/AtlasSense-0.21.0.html
python tests/turn21_smoke.py --html /tmp/AtlasSense-0.21.0.html
```

- WebGL testinde sadece bildirilen kamera yönüne 2,5° hata eklenir. Dört referans ve bağımsız çöp kutusunun işaretleri düzeltmeden sonra korunmalı. Bir giriş taşındığında kalan üç referansla düzeltme devam edebilmeli, değişmiş olabilecek girişin onayı kapatılmalı.
- Dönüşümü hem kamera matrisine hem elle seçilen isabet noktalarına aynı biçimde uygulayın. Ham matrisin değişmediğini, eski noktaların korunmasını ve sıfırlamada açının silinmesini denetleyin.
- Üç referansın biri değişirse düzeltilmiş pozun doğruluğu garantili değildir. Eksik referans, örtülme, aynı anda iki referans değişimi ve bütün referansların birlikte hareketi ayrı sınanmalıdır. Bu deneyler gerçek yürüyüş güvenliğini ölçmez.

### 0.20 · Geniş cepheler ve yerel telefon sapması

[Konum sapması deneyi](xr-drift20.md) ve [geniş cephe deneyi](xr-facade20.md) aynı sentetik girdileri 0.19 ve 0.20 ile karşılaştırır. Kamera izni ve gerçek model gerektirmez.

```sh
node --test demo/facade-center.test.mjs demo/landmark-correction.test.mjs demo/drift-lab20.test.mjs
base=$(mktemp -d)
v20=$(mktemp -d)
git archive e9e49720c219149d09948d484954f581d4bfe948 demo | tar -x -C "$base"
git archive 973efdd85a3308d407eb1b41dfc3631926e9468a demo tests/xr_drift20.mjs tests/xr_street19.mjs | tar -x -C "$v20"
node "$v20/tests/xr_drift20.mjs" "$base/demo"
node "$v20/tests/xr_street19.mjs" "$base/demo"
python tests/landmark_correction_xr_smoke.py
python tests/drift20_smoke.py
python scripts/build_demo.py /tmp/AtlasSense-0.20.0.html
python tests/drift20_smoke.py --html /tmp/AtlasSense-0.20.0.html
```

- Telefon pozuna yapay hata verip gerçek WebGL yolu üzerinden giriş, mağaza ve çöp kutusunun numaralarının korunmasını sınayın. Belirsiz karede onay düğmeleri çalışmamalı, sıfırlamada geçici referanslar silinmeli.
- Kamerasız denemede ham ve düzeltilmiş konumu, hata vektörlerini, klavyeyle 19 adımı ve referans yokken tutulan son ofseti inceleyin.
- Gerçek cihaz ölçümü ayrıdır. Bilinen koordinatlı sabit referanslar ve bağımsız poz ölçümü olmadan saha doğruluğu iddia edilmemelidir.

### 0.19 · Çöp kutusu, mağaza ve giriş

[Karşılaştırma raporunda](xr-street19.md) çift kutu, komşu, kısmi görünüm ve gerçek fotoğraf ölçümlerinin sınırları açıklanır. Tarayıcı kurulumu için önceki bölümü kullanın.

```sh
node --test demo/street-view.test.mjs demo/street-appearance.test.mjs demo/street-walk19.test.mjs
node tests/xr_street19.mjs
python tests/street_view_xr_smoke.py
python tests/walk19_smoke.py
python scripts/build_demo.py /tmp/AtlasSense-0.19.0.html
python tests/walk19_smoke.py --html /tmp/AtlasSense-0.19.0.html
```

- **Kamerasız örnek** · 320 ve 1024 piksel genişlikte dokuz adımı geçin. Üçüncü adımda dört işaret, beşincide iki eski konum, altıncıda bir eski konum olmalı. Yedinci adımda dört işaret de güncel olmalı. Geri alma ve yeniden başlatma aynı numaraları vermeli.
- **Yapay XR kamerası** · Gerçek WebGL okumasına iki farklı renk ve denk uzaklıktaki iki konum verilir. Üç sınıf için de yalnız yeterli geçmiş varsa eşleşme beklenir. Aynı görünümde iki aday, eksik derinlik, kısmi kutu veya oturum sıfırlamasında eski onay düğmeleri çalışmamalıdır.
- **Konum ve gizlilik** · Yatay, düşey ve köşeden kırpma ile ters yönden geri dönüşleri sınayın. Görünüm özetleri otomatik işaretlere, saklanan duraklara veya tarayıcı deposuna yazılmamalıdır. Çöp kutusu değişken katmanda kalmalı, mağaza ve giriş kendiliğinden durak olmamalıdır.

### 0.18 · Koniye farklı açılardan bakış

Aşağıdaki komutlar önceki bölümdeki tarayıcı kurulumunu kullanır. Geometri ve görünüm testlerini ayrı değerlendirin. [Deney açıklaması](xr-orbit18.md) iki farklı sentetik kamera yolunu, 0.17 ile karşılaştırmayı ve gerçek videolardaki renk ölçümlerini içerir.

```sh
node --test demo/cone-view.test.mjs demo/cone-appearance.test.mjs demo/cone-orbit18.test.mjs
node tests/xr_orbit18.mjs
node tests/xr_orbit18.mjs --holdout
python tests/cone_view_xr_smoke.py
python tests/orbit18_smoke.py
python tests/sliders_smoke.py
python scripts/build_demo.py AtlasSense.html
python tests/orbit18_smoke.py --html AtlasSense.html
```

1. **Canlı tanıma → 0.18 · Konilere farklı açılardan bak** ekranında sürgünün her 15°’de bir değiştiğini, klavyeyle iki uca gidilebildiğini ve açı bilgisinin ekran okuyuculara aktarıldığını kontrol edin. 90°’de yalnız 26 numara güncel olmalı. 120°’de 25 numara geri gelmeli. Örnek kamera izni istememelidir.
2. WebXR testinde renkli doku ve iki koni için kutular yapaydır. Gerçek WebGL ve tarayıcı görüntü okuma yolunda iki farklı renkten gelen geçmiş, eşit uzaklıktaki tek ölçümü ayırabilmelidir. Aynı renk veya eksik geçmiş durumunda belirsiz ölçüm hiçbir kaydı güncellememelidir. Sıfırlama ve oturumun kapatılması geçici kayıtları temizlemelidir.
3. Kontrollü cihaz deneyi için aynı renkte, farklı renkte ve farklı şeritli konileri ayrı ayrı inceleyin. Telefonu önce yerinde döndürüp sonra sabit bir düzenekte farklı görüş noktalarına taşıyın. Algılama eksiklerini, ilk geçerli merkez tahminini, örtülmeden sonra numara değişimini ve konum hatasını ayrı kaydedin. Yürürken test etmeyin. Bu adım gerçek cihaz gerektirir.

### 0.17 · Hareketli kamerada koni konumları

[Karşılaştırma ve sınırlar](xr-cones17.md) ile [küçük konilerin derinlik deneyi](xr-cones17.md#küçük-koni-için-derinlik-örnekleme) kamera izni, eğitim verisi ve model indirmesi gerektirmez. Aşağıdaki komutları depo kökünde çalıştırın.

```sh
node --test demo/cone-map.test.mjs demo/cone-lab17.test.mjs demo/semantic-map.test.mjs
node tests/xr_cones17.mjs
node tests/xr_cones17.mjs --holdout
node tests/xr_cone_tiles.mjs
python tests/cone_motion_xr_smoke.py
python tests/pair_example_smoke.py
python scripts/build_demo.py AtlasSense.html
python tests/pair_example_smoke.py --html AtlasSense.html
```

- **Otomatik konum** · Tarayıcıda sahte cihaz, gerçek WebGL yolu ve hazırlanmış koni kutuları kullanılır. Gecikmeli tespitin çekildiği andaki pozla işlendiğini, takip sıfırlandığında eski sonucun atıldığını ve derinlik kesildiğinde işaretin güncel kalmadığını denetleyin.
- **Elle işaretleme** · Aynı koniye tekrar basıldığında kayıt çoğalmamalı. Çok yakındaki ikinci koni listede kalmalı. Geri alma otomatik işareti kendi numarası ve süresiyle görünür kılmalı. Hafıza sarayına koni eklenmemeli.
- **Erişilebilir deneme** · Canlı tanıma sekmesinde iki koni örneğini açın ve **0.17 · Çift tespit deneyi** kutusunu işaretleyin. Klavyeyle tüm adımları geçin. Dördüncü adımda son görülen kayıt ile yeni ölçüm metinden de ayrılabilmeli. Değişken katmanını kapatıp açın. Geri gidip yeniden ilerlediğinizde aynı numaraları görmelisiniz.
- **Gerçek cihazda ayrıca doğrulanmalı** · Uyumlu telefonda kontrollü, boş bir alanda ve yerinizde sabit durarak telefonu döndürün. Bilinen aralıklardaki iki koniyi, tek koninin kısa süre örtülmesini ve farklı arka planları deneyin. Eşleşmeyen konumları, numara değişimlerini, fazla kayıtları ve gecikmeyi ayrı sayın. Cihaz modeli ve tarayıcı sürümünü kaydedin. Otomatik deneyler bu kontrolleri kapsamaz.

### 0.16 · Kareler arası koni kontrolü

1. **Canlı tanıma → Videoda konileri karşılaştır** ile bir MP4 veya WebM dosyası seçin. Karşılaştırmayı başlatmadan model yüklenmemeli. Her örnekleme zamanı için yalnız bir tarama yapılmalı. Sonuçlar klavyeyle incelenebilmeli. Mobil 0.15 ham, eski tekrar kontrolü ve yeni takip aynı kutuları kullanmalı.
2. İncelemeyi durdurmayı, başka bir dosya seçmeyi, bölümü kapatmayı ve sekme değiştirmeyi deneyin. Önceki dosya, çizim ve sayılar yeni oturuma karışmamalı. Mikrofon, kamera, sesli oynatma, dosya yükleme ve kalıcı kayıt kullanılmamalı. Model çalışma dosyaları ilk seferde indirilebilir.
3. **Canlı tanıma** içinde sokak modelini açın. Yeni takip kutusu yalnızca Mobil 0.15’in iki seçeneğinde görünmeli. Yeni takibi açmak genel kontrolü de açmalı. Genel seçeneği kapatmak alt seçeneği de kapatmalı. Kamerayı durdurup fotoğrafa geçtiğinizde fotoğraf tek kare olarak taranmalı. AR eski eşleştirme kurallarını korumalı.
4. [Ölçüm yönergesini](../ml/README.md#yeniden-üretim) izleyin. Gerçek video, yapay hareket ve tek fotoğrafın sonuçlarını ayrı tutun. Hem en az bir karede bulunan farklı etiketleri hem de kare başına kayıp ve kazanımları inceleyin.

Aşağıdaki komutları depo kökünde çalıştırın. Video testleri FFmpeg ve libvpx gerektirir. `ORT` yerel ONNX Runtime Web 1.23.2 dağıtım dizinidir. Son işlem [test grubunun](../ml/video16.md) bisiklet yarışından dört kareyi geçici, sessiz bir WebM dosyasına dönüştürür. Bu akış arayüzü ve videonun çözülebilmesini sınar. Yeniden kodlanan kareler doğruluk karşılaştırmasına katılmaz.

```bash
node --test demo/cone-track.test.mjs demo/clip-review.test.mjs demo/street-temporal.test.mjs
python tests/test_temporal16_eval.py
python tests/test_video16.py
python tests/clip_review_smoke.py
python tests/clip_review_smoke.py --ort "$ORT"
python scripts/build_demo.py AtlasSense.html
python tests/clip_review_smoke.py --ort "$ORT" --html AtlasSense.html
python tests/clip_review_smoke.py --ort "$ORT" --html AtlasSense.html --video ml/data/video16/data.jsonl
```

### 0.15 · Küçük koniler ve yanlış tespitler

1. **Kamera ve fotoğraf → Fotoğrafı etiketle** altında bir küçük ve bir büyük koni ekleyin. Trafik konisini incelenen tür olarak işaretleyin. **Mobil 0.15 ve Mobil 0.14** ile karşılaştırın. Küçük koni özetinde bu gruba yalnızca genişliği veya yüksekliği %8’den küçük olan etiket girmeli. Her iki sürümün de bulduğu, yalnız birinin bulduğu ve ikisinin de kaçırdığı etiketlerin toplamı o gruptaki etiket sayısı olmalı.
2. **Mobil 0.15 Sıkı** karşılaştırmasını açın. Önceki sonuçları temizlemeli. Sonra canlı kamera, durdurulmuş fotoğraf ve kamerasız hız testinde iki yeni seçeneği de deneyin. AR’de ek tarama yapılmamalı. Model değişiminde haritaya karşılaştırma kutuları eklenmemeli.
3. `node --test demo/street15.test.mjs` ve `python tests/test_street15.py` ile model ağırlıklarını, JavaScript ve Python hesabını, önceki sınıfları ve etiket eşleşmelerini denetleyin. [Yeniden üretim](../ml/v0.15.md#yeniden-üretim) bölümünde eğitim, doğrulama, fotoğraf, tarayıcı, hareket ve ayrı 14 fotoğrafın komutları yer alıyor. Sıkı seçenek ana test görüldükten sonra geliştirildi.
4. [Kendi etiketli fotoğraflarınızda](../ml/field-set.md) aynı veriyle `--street15` ve `--strict15` kullanın. Doğru ve yanlış toplamlarının yanında kaybolan ve geri gelen etiketleri ayrı sayın.

### 0.14 · Yakın nesneler ve isteğe bağlı filtre

1. **Canlı tanıma → İki koniyi adım adım izle** ile başlayın. Yalnızca klavye kullanarak ilerleyin. Üçüncü adımda iki numara olmalı. Beşinci adımda 26 yalnız geçmişte kalmalı, altıncı adımda aynı numara güncel listeye dönmeli. Katmanı gizleyip tekrar açın. Örneğe dönünce önceki örneğin işaretleri kalmamalı. Kamera izni istenmemeli. Altıncı tarayıcı testi bu akışı 320 ve 1024 pikselde çalıştırır. Tek dosya için `python tests/pair_example_smoke.py --html AtlasSense.html` kullanın.
2. [3B deney yönergesindeki](xr-recovery.md#yeniden-çalıştırma) komutlarla 0.13 kaynaklarını geçici bir dizine çıkarın. `node tests/xr_recovery.mjs "$base/demo"` çıktısını [kayıtlı sayılarla](xr-recovery.json) karşılaştırın. Her iki algoritma aynı yapay ölçümleri almalı.
3. **Mobil 0.14 · Filtreli sokak** ile canlı tarama, durdurulmuş fotoğraf, AR ve kamerasız hız testini deneyin. Sonuçlar aynı girdide 0.13 kutularının alt kümesi olmalı. **Mobil 0.14 ve Mobil 0.13** karşılaştırmasında aynı fotoğrafı iki kez işleyin. Seçim ve işaretler bir sonraki fotoğrafın sonuçlarına karışmamalı.
4. [Deney komutları](../ml/v0.14.md#yeniden-üretim) seçimi, sabit test fotoğraflarını, tarayıcıyı ve hareket denemesini kapsar. 13 yeni fotoğrafın yalnız mağaza ve giriş etiketlerini değerlendirin. Ana hız ölçümüne bu grubu eklemeyin.

### 0.13 · Yeniden eğitilmiş sokak modeli

1. **Canlı tanıma** altında **Mobil 0.13 · Sokak** seçin. İlk işlem 500 ms’yi geçerse ek tarama atlanmalı. AR’de ek tarama hiç çalışmamalı. Durdurulan kareyi açınca model seçimi korunmalı.
2. **Kamerasız hız testi** ile önce 0.13, ardından 0.12 için ölçüm yapın. Her iki model için ayrı süreler ve ek bölge sayıları görünmeli. İzin istemeden ve kullanıcı fotoğraflarına erişmeden tamamlanmalı.
3. **Kamera ve fotoğraf** altında aynı fotoğrafta iki koniyi etiketleyin. **Mobil 0.13 ve Mobil 0.12** karşılaştırmasında ortak, tek modele özgü ve kaçan etiket sayılarının toplamı iki olmalı. İki model aynı sayıda farklı nesne bulduğunda bunun metinden anlaşılabildiğini denetleyin. Bir kutuyu değiştirince eski sonuçlar silinmeli.
4. [Yerel saha aracı](../ml/field-set.md) ile etiketli görüntüleri karşılaştırın. Tanımlı bir türde boş kutu listesi negatif örnektir. Kontrol edilmeyen türler yanlış işaret üretmemeli. Özgün adlar ve konum bilgileri raporda yer almamalı.
5. [Model kartındaki](../ml/v0.13.md#kendi-fotoğrafların-ve-yeniden-üretim) dört komutla doğrulama, bağımsız tutulan fotoğraflar, tarayıcı ve beş karelik kaydırma deneyini çalıştırın. İmza ve eşik testleri seçim raporunu tarayıcı ve Python ayarlarıyla karşılaştırır. Süreler donanıma ve yüke göre değişebilir.

### 0.12 · Seçici tarama ve kutu incelemesi

1. **Canlı tanıma** ekranında isteğe bağlı sokak modelini açıp **Mobil 0.12 · Seçici tarama** seçin. Normal kamerada ilk geçiş en çok 500 ms sürdüğünde bir koni sinyali varsa tek bölge taranabilir. 3B AR akışında aynı dokunun ikinci kez okunmadığını kontrol edin.
2. Bir kareyi durdurun. Fotoğrafta 0.12 seçimi korunmalı. Tek bir bölgeyi veya bölge seçilmediğini görebilmelisiniz. Yeni karede önceki seçim ekranda kalmamalı. En az bir türü elle denetleyip **Mobil 0.12 ve Mobil 0.11** çiftini seçin.
3. Kutuları klavyeyle değiştirin. Tahmin ile kullanıcı etiketini ayıran Türkçe konum açıklaması, renkler ve çizgi deseni birlikte değişmeli. Küçük bir kutuda **Seçili kutuyu büyüt** görünümü değiştirmeli, asıl koordinatlar ve sayılar aynı kalmalı. Model değişince büyütme sıfırlanmalı. Bunlar yeni bir model çalıştırmamalı. Etikette veya model çiftinde değişiklik karşılaştırmayı temizlemeli.
4. **Kamerasız hız testi** için 0.12’yi seçin. Isınmadan sonraki on geçişin kaçında yakın tarama yapıldığını kontrol edin. İsteğe bağlı tarama hatası hızlı bir deneme olarak raporlanmamalı.

```bash
python tests/photo_review_smoke.py
python tests/mobile_device_smoke.py --ort "$ORT"
python tests/street_camera_smoke.py
python tests/mobile_device_smoke.py --ort "$ORT" --html dist/AtlasSense.html
```

[Model kartı](../ml/README.md) sabit veri kümelerindeki Python, Chromium ve kaydırma deneylerini açıklar. `tests/cone_browser.py --adaptive` aynı fotoğrafta 0.11 ve 0.12 taramalarının sırasını değiştirir. On iki görüntüde bir yeni tarayıcı açılır. İşleyici kapanırsa o grubun tamamı en çok iki kez yeniden denenir. Her grupta ilk çift hız hesabının dışında tutulur. Ana testte 242 fotoğrafın hepsi puanlanır ve süreler 221 çift üzerinden hesaplanır.

### 0.11 · Küçük koniler, son ölçüm ve sekmeler

1. **Canlı tanıma** ekranında kamera iznini reddedin. Örnek nesneler ve mesafeler kaybolmalı. Odak **Kamerayı yeniden dene** düğmesine gelmeli. Örnekler yalnızca **Örneği aç** ile dönmeli. Liste adı örnekleri açıkça belirtmeli.
2. **Mobil 0.11** ile normal kamera görüntüsünü durdurun. Fotoğraf ekranında aynı seçenek korunmalı. İki yakın tarama bölgesi bulunmalı. Mobil 0.9 ile karşılaştırdığınızda seçimi veya etiketi değiştirince tablo silinmeli. Kamerasız hız testi bir ısınma ve on denemede toplam 22 ek tarama yapmalı.
3. Sabit adayın iki ölçümünden sonra görüntüyü, tespiti ve derinliği ayrı ayrı kesin. Son görülen yer listede kalabilir. Düğme kaybolmalı, önceki düğme ve eski aday nesnesiyle yeni kayıt oluşturulamamalı. Odak kaybolan düğmedeyse AR çıkışına taşınmalı.
4. Aynı kökende iki sekme açın. Geçici sekmeden ekleme cihaz kaydını etkilememeli. Saklama açık iki sekmede bağımsız eklemeler birleşmeli. Eski listeyle silme girişiminde iki liste korunmalı. Depolama hatasında kayıt durumu ve yeniden deneme görünmeli.

```sh
python tests/palace_tabs_smoke.py
python tests/sliders_smoke.py
python tests/live_camera_smoke.py
python tests/street_camera_smoke.py
python tests/recognition_xr_smoke.py
python tests/mobile_device_smoke.py --ort "$ORT"
python tests/cone_browser.py --objects ml/data/objects/data.jsonl --facades ml/data/facades/data.jsonl \
  --turkiye ml/data/turkiye/data.jsonl --cones ml/data/cones/data.jsonl \
  --external ml/data/turkiye/external.jsonl --ort "$ORT" --output ml/work/cone-browser.json
```

`$ORT` dizinindeki ONNX Runtime dosyaları aşağıdaki Mobil 0.9 bölümünde listelenir. `palace_tabs_smoke.py` ve `mobile_device_smoke.py` tek dosyalık sürümü de `--html dist/AtlasSense.html` ile sınar. İlki iki sayfada aynı deneme kökenini, ikincisi yerel dosya adresini kullanır. Bu testler tarayıcı ve donanım desteğinin her telefonda bulunduğunu göstermez.

[3B hareket deneyi](xr-stability.json) için önceki sürümü ayrı bir geçici dizine çıkarın. Aşağıdaki karşılaştırma eski kodu da çalıştırır. Yalnızca güvendiğiniz kaynak dizinini kullanın.

```sh
base=$(mktemp -d)
git archive 6716d5a demo | tar -x -C "$base"
node tests/xr_stability.mjs "$base/demo"
```

Her koşulda 250 ms aralıklı 100 yapay poz kullanılır. Nesne sabit, kamera hareketlidir. Hata eklenen dizide 12 kareye poz, derinlik veya arka plan sapması uygulanır. Geçmiş konumlar da hata hesabına dahildir. Yinelenen işaret varsa en son ölçüm kullanılır ve yinelenen kare sayısı ayrıca raporlanır. Sabit girişin ilk ölçümünü donduran eski sürümde, hata eklenmeyen dizide kareler arası hareket sıfırdı. Yeni sürümde ölçümler düzeltildikçe bu değer 0,58 cm oldu. Gerçek kullanıcı, sensör ve sokak deneyi bulunmuyor.

### 0.9 küçük nesnelerde derinlik

`recognition_xr_smoke.py` görüntü genişliğinin %4’ünü kaplayan bir giriş kutusunu üç kez gönderir. İlkinde yalnızca görüntüde görünür. Sonraki karede yeterli derinlikle konum alır. Üçüncü karede ikinci geçerli ölçüm gelince onay düğmesi açılır. Model tahminleri ve sensörler bu testte simüle edilir. `demo/live-pipeline.test.mjs` değişen poz, kayıp görüntü, yetersiz derinlik ve örnek sayısı sınırını da denetler.

### Mobil 0.10 ve kullanıcı etiketleri

1. **Kamera ve fotoğraf** bölümüne yerel bir fotoğraf seçin. Örnek ve canlı çekim akışlarında **Fotoğrafı etiketle** bölümü görünmemelidir.
2. Modeli çalıştırmadan iki köşeye dokunarak bir kutu oluşturun. Alternatif olarak **Nesne ekle** ile yüzdeleri girin. Ters veya eksik sınırlar kaydedilmemelidir. Bir öneriyi düzeltmek veya silmek, tür onayını kaldırmalıdır. Sadece kontrol edilen türler için etiket indirilebilmelidir.
3. **İki mobil modeli karşılaştır** yalnız kontrol edilmiş türleri değerlendirmelidir. Tahminleri farklı fotoğrafla karşılaştırmamak için fotoğraf veya etiket değişikliğinde sonuçların silindiğini kontrol edin. Fotoğrafı kaldırınca panel kapanmalı, cihaz belleğindeki düzenlemeler temizlenmelidir.
4. **Canlı tanıma** bölümünde aynı yapay sahneyi kamerayı açmadan iki modelle ayrı ayrı ölçün. Sonuçlar birlikte görünmelidir. Mobil 0.10 modelini seçip canlı kamerayı başlatın ve durdurulan karenin fotoğraf incelemesinde aynı seçimi koruduğunu kontrol edin. Bu testler görme engelli kullanıcılarla yürüyüşte doğrulama yerine geçmez.

[Model kartındaki](../ml/v0.15.md#yeniden-üretim) ortamı, verileri ve aşağıdaki 0.9 bölümündeki yerel ONNX Runtime dosyalarını hazırlayın. İlk iki komutun ağ ve model indirme gereksinimi yoktur. Kaynak testinde tahminler taklit edilir. Tek HTML testinde elle etiketleme sınanır.

```sh
python tests/photo_review_smoke.py
python tests/photo_review_smoke.py --html dist/AtlasSense.html
python tests/mobile_device_smoke.py --ort "$ORT" --html dist/AtlasSense.html
python tests/paired_speed.py --ort "$ORT" \
  --objects ml/data/objects/data.jsonl --output ml/work/compact-paired-speed.json
python tests/compact_browser.py --ort "$ORT" --speed \
  --objects ml/data/objects/data.jsonl --output ml/work/compact-speed.json
python tests/compact_browser.py --ort "$ORT" \
  --objects ml/data/objects/data.jsonl --facades ml/data/facades/data.jsonl \
  --turkiye ml/data/turkiye/data.jsonl --cones ml/data/cones/data.jsonl \
  --external ml/data/turkiye/external.jsonl --output ml/work/compact-browser.json
```

Cihaz süresi yalnız sokak modeliyle ilgilidir. Karşılaştırmada aynı fiziksel cihaz, tarayıcı ve görüntüler kullanılmalıdır. Yüklemeyi, ısınmayı, sürekli kullanımda termal yavaşlamayı, tam kare gecikmesini ve kaçan nesneleri ayrı ayrı değerlendirin.

### 0.9 Mobil model

1. **Canlı tanıma** sekmesinde sokak seçeneği kapalıyken **Mobil modeli bu cihazda ölç** ile başlayın. İzin penceresi açılmamalı. Bir ısınma ve on denemeden sonra ortanca ile en uzun süre görünmeli. Sayfadan ayrılmak devam eden ölçümü iptal etmeli. Model indirmeyi engellediğinizde tekrar deneyebilmelisiniz.
2. Sokak seçeneğini açın. Mobil modda DINOv2 indirilmemeli. Canlı görüntüyü durdurup fotoğrafa geçtiğinizde Mobil seçili kalmalı. Mobil fotoğraf analizinde yakın tarama bölgeleri olmamalı. **v0.7 Ayrıntılı** seçeneğine geçin ve yeniden analiz edin.
3. Hız karşılaştırmasında aynı fiziksel cihaz, tarayıcı ve görüntüleri kullanın. Model yükleme, ısınma, yalnızca sokak tahmini, tam kamera analizi ve kaçırılan kareleri ayrı kaydedin. Düşük pil, ısınma, zayıf ışık ve kamera hareketini ayrıca deneyin. Masaüstü sonuçlarını fiziksel telefon ölçümü olarak kullanmayın.

Hız ölçümünün ardından **Mobil model örnekte neleri buldu?** bölümünü açın. İşaretlerin biçimi ve metin tablosu tutarlı olmalı. Doğru ve kaçan sayılarının toplamı konide 2, çöp kutusunda 1, mağaza bölgelerinde 6, girişlerde 2 olmalı. Ölçümü tekrarlayın. Eski sonuçlar kalmamalı ve örnekten haritaya işaret aktarılmamalı.

Playwright ve Chromium ile aşağıdaki ek kontroller gerçek ağırlıkları yerel dosyalardan çalıştırır. İki sürümde de aynı WebAssembly çalışma ortamı kullanılır. Veri manifestleri için [model kartını](../ml/README.md) izleyin.

```sh
mkdir -p ml/work
git show f0b16ad:demo/mobile-weights.mjs > ml/work/v08.mjs
npm install --prefix ml/work/js onnxruntime-web@1.23.2 esbuild
ORT=ml/work/js/node_modules/onnxruntime-web/dist
ESBUILD=ml/work/js/node_modules/.bin/esbuild python scripts/build_demo.py dist/AtlasSense.html
python tests/mobile_device_smoke.py --ort "$ORT"
python tests/mobile_device_smoke.py --ort "$ORT" --html dist/AtlasSense.html
python tests/mobile_browser_eval.py --ort "$ORT" --baseline ml/work/v08.mjs \
  --objects ml/data/objects/data.jsonl --facades ml/data/facades/data.jsonl \
  --turkiye ml/data/turkiye/data.jsonl --cones ml/data/cones/data.jsonl \
  --output ml/work/distill-browser.json
python tests/mobile_benchmark.py --objects ml/data/objects/data.jsonl \
  --baseline ml/work/v08.mjs --ort "$ORT" --output ml/work/distill-speed.json
```

Süre ölçümü iki ayrı tarayıcı bağlamı ve 10 LVIS karesi kullanır. Modeller üç tur boyunca sırayla çalışır. Ölçümü ağır başka işlemler çalışmıyorken yapın. Doğruluk deneyi her mobil model için uzun kenarı en fazla 640 piksele indirilmiş kareleri kullanır. İki deney de temel algılayıcı, kamera veya AR çalıştırmaz. Değişik bir aday için son iki komuta `--weights ml/work/candidate.mjs` eklenebilir. Eski 0.7 ve 0.8 karşılaştırmasını yeniden çalıştırmak için [0.8 test planındaki](https://github.com/muratcan-ates/AtlasSense/blob/f0b16ad/tests/README.md) iki ölçüm komutuna `--weights ml/work/v08.mjs` ekleyin.

## Canlı model ve cihaz kontrolü

1. HTTPS veya localhost üzerinden **Canlı tanıma** ekranını açın. Örnek görünümde kamera izni istenmemeli. Sabit bir konumda, kişilerin rızasıyla ve kontrollü bir sahnede önce **Kamerayı başlat** seçeneğini deneyin. Kare numarası artmalı. Görüntüdeki nesnelerin adlarını ve tahminlerini elle karşılaştırın. Göreli derinlik hazır olana kadar kadrana nokta konmamalı.
2. Kamerayı kapatıp **Deneysel sokak modelini de kullan** seçeneğini işaretleyin. Ayrı ayrı yakın ve uzak koni, çöp kutusu, vitrin ve bina girişi içeren kareleri deneyin. Dört sınıfın da bulunmadığı görüntülerdeki yanlış işaretleri kaydedin. Bir fotoğrafı **Kamera ve fotoğraf** bölümünde aynı seçenekle deneyin. Yakın taramadan gelen kutular özgün görüntü koordinatlarında görünmeli.
3. Kamerayı kapatıp **3B AR ile tanı** seçeneğini açın. Bilinen mesafedeki bir bankı farklı açılardan ölçün. Yalnızca iki tutarlı ölçümden sonra elle onay mümkün olmalı. Kişi işaretleri için bu seçenek hiç görünmemeli. Oturumu kapatınca yalnızca seçtiğiniz durak hafıza sarayında kalmalı.
4. Ölçümü aynı açı ve farklı açılar için ayrı kaydedin. Gerçek mesafeye göre konum hatasını, işaret sayısını, atlanan nesneleri, yanlış sınıfları, göreli gecikmeyi ve takip kesintilerini ölçün. İşaret çıkmayan alanları boş kabul etmeyin. İzin verilmediğinde, derinlik yokken ve bağlantı kesilince durumu kontrol edin.

## Hareket deneyi

1. Simülasyonda ileri konumu 1 m yapın. Çarşı girişinin sabit dünya koordinatı korunmalı, göreli mesafe 5 m’den 4 m’ye düşmeli. Yönü 180° yapın. Giriş kadrajdan çıkmalı ve saat 6 yönünde kalmalı. İlk konuma dönün.
2. Kontrollü ve sabit bir düzende gerçek cihazla aynı fiziksel noktaya yönelin. Başlangıç uzaklığını kaydedin. Ayaklarınız sabitken telefonu sağa ve sola kaydırıp hedefi kadrajdan çıkarın. Geri geldiğinizde aynı fiziksel ayrıntıya yeniden yönelin. WebXR modunda **Son sabit noktayı karşılaştır** ile farkı okuyun. En az beş tekrarda farkları, cihazı, ışığı, konum kaybını ve yanlış hedeflemeyi ayrı kaydedin.
3. Takip kesilince, uygulama arka plana gidince ve oturum sıfırlanınca eski işaretler geri gelmemeli. Cihazda konum desteği yokken dönüş bilgisinden derinlik veya öteleme türetilmemeli. Derinlik gelmeyen tarayıcıda yalnızca kararlı düzlem kesişimi varsa işaretleme mümkün olmalı.
4. Unity **Motion Map** örneğinde hem yatay hem dikey ekranı sınayın. Güven düzlemi ve görüntü zamanları eşleşmediğinde kare reddedilmeli. Oturum izlemeyi kaybettiğinde eski konumlara yeni ölçümler eklenmemeli.

## Tarayıcıda tekrarlanabilir senaryolar

- 320, 390, 768 ve 1280 piksel genişlikte sayfayı klavyeyle baştan sona gezin. Kazara yatay kaydırma ve erişilemeyen denetim olmamalı. Yakın işaretleri metin listesinden de seçin.
- Düşük hareket tercihinde dalga animasyonunun durduğunu doğrulayın. Anlık katmanı kapatınca yayanın hem listeden hem kadrandan kalkması gerekir.
- Koniyi yaklaştırın. Yatay uzaklık azalmalı. 60° sağa dönüşte başlangıçtaki koni sola geçmeli. 3B görünümde yüksekliğin işareti değişmemeli.
- Bir anlık ve bir değişken nesneyi seçin. Kalıcı kayıt formu görünmemeli. Üç sabit durağı ekleyin, sıralayın, tersten çalışın ve duraklardan birini çıkarın.
- Saklama kapalıyken sayfayı yenileyin. Kayıt kalmamalı. Açıkken yenileyip ipucunun döndüğünü, depoda görüntü veya ham koordinat bulunmadığını ve saklama kapatıldığında kaydın silindiğini doğrulayın.
- Kameraya izin vermeyin. Fotoğraf seçimi çalışmaya devam etmeli. İzni verip tek kare alın. Kamera aktarımı durmalı. Görüntü kaldırıldıktan sonra gecikmiş tahminler ekrana geri gelmemeli.
- Nesne algılayıcıyı yükleyip derinlik modelini engelleyin. Nesneler metin listesinde görünmeli, tahmini metre veya kadran işareti üretilmemeli.
- Aynı karede sabit noktaları elle işaretleyin. Farklı bir fotoğrafa geçince önceki koordinatlar yeni görüntü üzerinde gösterilmemeli.

- Çarşı girişini özel bir adla kaydedin. **3. gözlem** sırasında bariyer bu durakla ilişkilendirilmeli. İlk gözleme dönüldüğünde geçici bulgu kalkmalı, durak korunmalı.
- Ayrıntılı bir görüntüdeki giriş ve çöp kutusunu elle işaretleyin, girişi doğrulayın ve kaydedin. Referans seçin. Benzer bir kadrajda girişi tekrar işaretleyip kutuyu başka yerde, bir bariyeri girişin yanında işaretleyin. İki olası fark görünmeli. **Karede göster** görüntüye odağı taşımalı. Kaydı silmeden referansı silin, rapor ve eski konumlar kaybolmalı.
- İkinci fotoğrafı tek renkli veya farklı açıdan seçin. Karşılaştırma durmalı. Aynı tipten iki giriş, kesik nesne kutusu veya düşük skorlu bir tahmin için kesin eşleme yapılmamalı.

## Unity örneği

Palace Lab içinde üç durağı doğrulayıp ikinci gözlemi karşılaştırın. Bina girişindeki koninin konum değişikliği ve metro girişinde görülen bariyer listelenmeli. Sırayı tersine çevirin ve yeniden başlatın. Eski farklar sıfırlanmalı. C# testleri farklı haritaların, eski ölçümlerin, bekleyen sabit nokta değişikliklerinin ve kişi kayıtlarının dışarıda bırakıldığını denetler.

## Henüz gerekli olan cihaz ve kullanıcı testleri

Fiziksel telefonlarda derinlik desteği, çevrim dışı davranış, izinler, sıcaklık ve pil tüketimi kontrol edilmeli. TalkBack ve VoiceOver ile, görme engelli katılımcıların onayıyla masa başında sıra hatırlama ve yanlış işaretleri fark etme ölçülmeli. Otomatik erişilebilirlik denetimi bunların yerini tutmaz.
