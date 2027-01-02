# v0.28 · Fiziksel nokta takibi: sentetik doğrulama

**Deneysel, gerçek cihaz sonucu değildir.** Bu deney kamera yeniden konumlandırmasını, nesne tanıma modelini, iki farklı yerin kimlik ayrımını ya da güvenli yönlendirmeyi doğrulamaz. v0.28'in ayrı, oturum içi fiziksel nokta bankası test edilir; v0.27 nesne konumu/poz grafiğiyle aynı niceliği ölçmez.

## Yöntem

- On senaryo, iki deterministik farklı doku/hareket bölümü (`development`, `alternate`), rota başına 10 kare: toplam 20 rota ve 200 kare. 196 karede `StructuralTracks.update`, derinlik kesilen dört karede `interrupt` çalışır.
- Her karede 640×480 RGBA görüntü, dünya koordinatında sabit dört farklı kademeli köşe motifi içeren iki cephe (mağaza ve giriş) düzleminden analitik kamera izdüşümüyle üretilir. Kamera ötelenmesi, küçük dönüşler, pozlama değişimi; diğer bölümde farklı desen, ters hareket ve küçük dikey kaydırma kullanılır. Tanıma kutuları yapaydır. Gerçek duvar dokusu, cam yansıması, kamera bulanıklığı, model hatası veya gerçek XR gürültüsü yoktur.
- Analitik CPU derinliği gerçek `snapshotDepth` yoluyla örneklenir. `structuralObservations` gerçek RGB özellik çıkarımını ve aynı kare derinlik doğrulamasını çalıştırır. `StructuralTracks` gerçek kimlik eşleme, bağımsız görüş ve geometrik doğrulama yolunu kullanır.
- 2.379 aynı kare RGB+derinlik özellik ölçümü; 1.118 doğrulanmış **güncel** nokta-kare sonucu. Aynı noktanın tekrar görüldüğü kareler ayrı sayılır; bunlar 1.118 benzersiz nesne değildir.
- Girdi SHA-256 (pose, kutular, gerçek konumlar, motifler, RGBA, 48×48 analitik derinlik örnekleri): `51e30153f404dd166c04bb9818e7ec61f59cd9d66ccf9af6b253b6ad34c91d00`. Sonuç ve takipçi durumu hash'in parçası değildir.

### Ölçütler

- **Kutu merkez hatası**: ölçülen kutunun 2B merkezinden, gerçek duvar düzlemine uzanan ışın ile gerçek nesne merkezi arasındaki fark. Bu, derinlik gürültüsünü değil kutu merkezinin yer değiştirmesini izole eder.
- **Nokta RMSE**: doğrulanmış güncel fiziksel nokta 3B tahmini ile o karede seçilen gerçek RGB konumunun gerçek ışın-düzlem kesişimi arasındaki fark. Motifin teorik merkezini değil, algılayıcının gerçekten seçtiği konumu temel alır.
- **Eşleşme kayması**: aynı nokta kimliğinin ilk gerçek ışın-düzlem konumu ile güncel gerçek konumu arasındaki fark. Algılanan pikseldeki birkaç piksellik değişim bu ölçüme dahildir.
- **Ham derinlik RMSE**: güncel RGB noktasının aynı kare tek derinlik ölçümü ile gerçek konumu arasındaki fark. Çok görüşlü medyanın her durumda ham ölçümden daha düşük hata verdiği iddia edilmez.
- Büyük hata tanısı: nokta konum hatası 10 cm'yi veya eşleşme kayması 7,5 cm'yi geçerse sayılır. Bu değerler güvenlik sınırı ya da kalibre edilmiş güven değildir.
- Kutu merkez hatası ve nokta RMSE **farklı hedeflere** aittir; bunların oranı v0.27→v0.28 iyileştirme yüzdesi değildir. Asıl karşılaştırma aynı fiziksel izlerin temiz ve oynayan kutu girdisindeki değişmezliğidir.

## Sonuçlar

Her satır iki rotayı birleştirir. “—” kabul edilen güncel doğrulanmış nokta yok demektir; sıfır hata değildir.

| Senaryo | Özellik ölçümü | Doğrulanmış güncel nokta-kare | Kutu merkez RMSE (cm) | Nokta RMSE (cm) | Ham derinlik RMSE (cm) | Eşleşme kayması RMSE (cm) | Son kare onay sayısı (iki rota) |
|---|---:|---:|---:|---:|---:|---:|---|
| Temiz | 308 | 198 | 0,122 | 0,635 | 0,148 | 0,721 | 13 / 12 |
| Kutu kayması | 308 | 198 | 7,284 | 0,635 | 0,148 | 0,721 | 13 / 12 |
| Yalnız dönüş | 313 | 0 | 1,626 | — | — | — | 0 / 0 |
| Tekrarlanan desen | 2 | 0 | 0,122 | — | — | — | 0 / 0 |
| Geçici örtülme | 276 | 169 | 0,122 | 0,640 | 0,147 | 0,738 | 12 / 12 |
| Hareketli cephe | 307 | 129 | 7,284 | 0,611 | 0,149 | 0,721 | 6 / 6 |
| Ortak derinlik yanlılığı | 308 | 198 | 7,284 | 4,897 | 4,889 | 0,721 | 13 / 12 |
| Derinlik kesintisi | 249 | 93 | 0,122 | 0,487 | 0,145 | 0,810 | 11 / 10 |
| Çift kutu | 0 | 0 | 1,339 | — | — | — | 0 / 0 |
| Takip sıfırlama | 308 | 133 | 0,122 | 0,608 | 0,144 | 0,789 | 13 / 11 |

- Kutunun merkezi oynatıldığında merkez hata RMSE'si 0,122'den 7,284 cm'ye yükselir. Aynı fiziksel noktalarda eşleşmeler ve hata (0,635 cm) temiz koşulla birebir aynıdır. Bu, yalnız bu kutu içi doku senaryolarında merkez değişimine dayanıklılıktır.
- Aynı kamera merkezinde dönüş, tekrarlanan dokular ve çakışan çift kutuların hiçbirinde güncel doğrulanmış nokta üretilmedi: 6 rota, 60 kare. Çift kutu reddi geçerli fiziksel noktaları da kaybettirir.
- Mağaza dokusu 32 cm kaydırıldığında 73 bekletilmiş eşleşme; değişim öncesi mağaza kimlikleri değişim sonrası doğrulanmış güncel olarak görünmedi. Geçici örtülmede örtülü mağazanın eski noktaları güncel olarak doğrulanmadı.
- Derinlik kesilen dört kare ve iki sıfırlama bankayı temizledi. Önceki kimlikler sıfırlamadan sonra güncel olarak kullanılmadı.
- 1.118 doğrulanmış güncel nokta-kare sonucunun hiçbiri belirtilen büyük hata eşiklerini geçmedi. Bununla birlikte temiz iki rotada 57 farklı takip kimliği açıldı, 37'si en az bir kez doğrulandı; kimlik bölünmesi kaybolma ve yeniden bulma hâllerinde mümkündür.
- **Başarısızlık sınırı**: ortak 4,7 cm derinlik yanlılığı fiziksel noktaları da etkiler. Nokta RMSE 4,897 cm, ham derinlik 4,889 cm: bu sürüm derinlik yanlılığını kendi başına gidermemektedir. v0.27 ışın üçgenlemesi bu durumu ayrı bir yapısal nesne tahmini üzerinde ele alır; v0.28 bu tahmine geri besleme yapmaz.

## Tekrar üretim

```sh
node tests/structural28_benchmark.mjs > /tmp/structural28.json
cmp /tmp/structural28.json tests/structural28.json
```

[Makine okunabilir rota ölçümleri](structural28.json) her karenin güncel doğrulanmış nokta sayısını, açılan kimliklerini, bekletilen sonuçlarını ve doğrulanmış fakat geçmişte kalan noktalarını içerir. Bu deney aynı yapay sahneyi kullanan kamera gerektirmeyen kullanıcı arayüzü demolarından ayrı çalışan ölçüm ve kontrol programıdır. Gerçek fiziksel nokta kimliğini, sürekli navigasyonu veya saha doğruluğunu garanti etmez; gerçek telefon ve güvenli kontrollü pilot gereklidir.
