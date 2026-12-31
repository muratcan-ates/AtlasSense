# AtlasSense v0.15 için bağımsız koni kontrolü

Wikimedia Commons’tan seçilen 14 gerçek fotoğrafın 12’sinde toplam 34 koni
işaretlendi. Bunların **25 tanesi küçük**. Küçük koni ölçütü, kutu
genişliğinin fotoğraf genişliğine veya kutu yüksekliğinin fotoğraf
yüksekliğine oranının 0,08’in altında olmasıdır. Diğer iki karede
(Sekbanbaşı ve ekskavatörlü yol çalışması) koni yok. Bu kareler yanlış
tespitleri kontrol etmek için dahil edildi.

## Kapsam ve sınırlar

- Seçim ve görsel etiketleme, AtlasSense tahminleri görülmeden yapay zekâ
  tarafından yapıldı. Bağımsız insan incelemesi henüz yapılmadı.
- Koniler doğal boyutlarında. Kadraja kısmen giren konilerin görünen kısmı,
  renkli etkinlik konileri ve uzaktaki küçük koniler de işaretlendi. Üst üste
  dizilmiş, yalnızca bir gövdesi görünen koniler tek nesne sayıldı.
  Kutular sol üst köşe ve boyut olarak, görüntüye oranlanmış `[x, y, w, h]`
  biçiminde. Özellikle birkaç piksellik konilerde sınır belirsizliği yüksek.
- Yalnızca `traffic cone` sınıfı incelendi. Başka bir sınıfın etiketi
  yoksa o sınıfın bulunmadığı sonucu çıkarılamaz. Küçük, amaçlı seçilmiş
  bu örneklem Türkiye sokaklarını veya telefonla yürürken alınan video
  karelerini temsil etmez.
- `external_test` bütün kareleri test için ayırır. Eğitim, eşik ayarı
  veya model seçimi için kullanmayın. Önceki üç Commons listesiyle
  kimlik, dosya adı, grup ve SHA-256 çakışması denetlenir. Hazırlıkta önceki
  eğitim, doğrulama ve test listelerindeki 2.848 görsel de SHA-256 ile
  karşılaştırıldı. Aynı baytlara sahip dosya bulunmadı. Farklı kodlanmış
  kopyaları bu yöntem tek başına ayıramaz.

## Yerel hazırlık

Depo kökünde, ML bağımlılıklarıyla çalıştırın. Fotoğraflar depoya eklenmez.

```sh
python ml/traffic15.py ml/data/traffic15 --download
python ml/traffic15.py ml/data/traffic15
python tests/test_traffic15.py
```

İlk komut eksik fotoğrafların Commons önizlemelerini indirir. İkinci komut
çevrimdışı doğrular. Bir dosyanın baytları değişirse işlem durur. Kayıtları
`traffic15.external_rows("ml/data/traffic15/traffic15.jsonl")` ile okuyun.
Doğrulayıcı, fotoğrafları, kaynak bilgisini ve etiketleri sabitlenmiş
[referans listesi](traffic15.jsonl) ile karşılaştırır.

## Kaynaklar

Lisanslar fotoğraf başına geçerlidir. Fotoğraf adları Commons kaynak
sayfalarına bağlanır. Fotoğrafların lisansları proje kodundan ayrıdır.

| Fotoğraf | Eser sahibi | Lisans | Koni |
| --- | --- | --- | ---: |
| [500px photo (175596225).jpeg](<https://commons.wikimedia.org/wiki/File:500px_photo_(175596225).jpeg>) | [Tobias Spitaler](<https://500px.com/Tobiass7>) | [CC BY 3.0](https://creativecommons.org/licenses/by/3.0) | 1 |
| [Calles del pueblo de Teguz, HN.jpg](<https://commons.wikimedia.org/wiki/File:Calles_del_pueblo_de_Teguz,_HN.jpg>) | [Sasha India](<https://www.flickr.com/photos/sasha-india/>) | [CC BY 2.0](https://creativecommons.org/licenses/by/2.0) | 1 |
| [DOM Las Terrenas, Calle Duarte 0019.jpg](<https://commons.wikimedia.org/wiki/File:DOM_Las_Terrenas,_Calle_Duarte_0019.jpg>) | [-wuppertaler](<https://commons.wikimedia.org/wiki/User:-wuppertaler>) | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0) | 4 |
| [Bike parking-Shibuya-20071001.jpg](<https://commons.wikimedia.org/wiki/File:Bike_parking-Shibuya-20071001.jpg>) | [Joi Ito from Inbamura, Japan](<https://www.flickr.com/people/35034362831@N01>) | [CC BY 2.0](https://creativecommons.org/licenses/by/2.0) | 5 |
| [The cutest cone ever - Kami-soshigaya, Tokyo (9798511).jpg](<https://commons.wikimedia.org/wiki/File:The_cutest_cone_ever_-_Kami-soshigaya,_Tokyo_(9798511).jpg>) | [andreas](<https://www.flickr.com/people/44124449414@N01>) | [CC BY 2.0](https://creativecommons.org/licenses/by/2.0) | 1 |
| [ゆめが丘 (6199389216).jpg](<https://commons.wikimedia.org/wiki/File:%E3%82%86%E3%82%81%E3%81%8C%E4%B8%98_(6199389216).jpg>) | [tkaige](<https://www.flickr.com/people/60907837@N07>) | [CC BY 2.0](https://creativecommons.org/licenses/by/2.0) | 6 |
| [Dumpster for building repairs outside of Washington National Cathedral 4.jpg](<https://commons.wikimedia.org/wiki/File:Dumpster_for_building_repairs_outside_of_Washington_National_Cathedral_4.jpg>) | [Ser Amantio di Nicolao](<https://commons.wikimedia.org/wiki/User:Ser_Amantio_di_Nicolao>) | [CC0](https://creativecommons.org/publicdomain/zero/1.0) | 1 |
| [Felled tree by Great Western Road - geograph.org.uk - 655794.jpg](<https://commons.wikimedia.org/wiki/File:Felled_tree_by_Great_Western_Road_-_geograph.org.uk_-_655794.jpg>) | [Stephen Sweeney](<https://www.geograph.org.uk/profile/9409>) | [CC BY-SA 2.0](https://creativecommons.org/licenses/by-sa/2.0) | 1 |
| [Flame-scarfing of temporary road surface marking.jpg](<https://commons.wikimedia.org/wiki/File:Flame-scarfing_of_temporary_road_surface_marking.jpg>) | [Spielvogel](<https://commons.wikimedia.org/wiki/User:Spielvogel>) | [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0) | 4 |
| [Cleanup efforts after storm Xavier. Spielvogel 1.jpg](<https://commons.wikimedia.org/wiki/File:Cleanup_efforts_after_storm_Xavier._Spielvogel_1.jpg>) | [Spielvogel](<https://de.wikipedia.org/wiki/Benutzer:Spielvogel>) | [CC BY-SA 3.0](https://creativecommons.org/licenses/by-sa/3.0) | 2 |
| [Heede - Pinnincks-Allee + Linde-Baumpflege-2020 01 ies.jpg](<https://commons.wikimedia.org/wiki/File:Heede_-_Pinnincks-Allee_%2B_Linde-Baumpflege-2020_01_ies.jpg>) | [Frank Vincentz](<https://commons.wikimedia.org/wiki/User:Ies>) | [CC BY-SA 3.0](https://creativecommons.org/licenses/by-sa/3.0) | 3 |
| [Roadwork in Sekbanbaşı.jpg](<https://commons.wikimedia.org/wiki/File:Roadwork_in_Sekbanba%C5%9F%C4%B1.jpg>) | [Aykhan Zayedzadeh](<https://commons.wikimedia.org/wiki/User:Aykhan_Zayedzadeh>) | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0) | 0 |
| [2011-09 Wiederitzsch 2.jpg](<https://commons.wikimedia.org/wiki/File:2011-09_Wiederitzsch_2.jpg>) | [Ralf Lotys (Sicherlich)](<https://commons.wikimedia.org/wiki/User:Sicherlich>) | [CC BY 3.0](https://creativecommons.org/licenses/by/3.0) | 5 |
| [Road under construction - panoramio.jpg](<https://commons.wikimedia.org/wiki/File:Road_under_construction_-_panoramio.jpg>) | [arjenD](<https://web.archive.org/web/20161013005212/http://www.panoramio.com/user/973989?with_photo_id=17697912>) | [CC BY-SA 3.0](https://creativecommons.org/licenses/by-sa/3.0) | 0 |
