# Türkiye · v0.14 ek fotoğraf testi

Bu grupta Wikimedia Commons’tan seçilmiş 13 gerçek fotoğraf var. Dokuzunda dükkân veya vitrin, dördünde yalnızca bina kapısı görülüyor. Beş fotoğraf eczane cephelerinden. İstanbul ve Ankara’daki örnekler de dahil bu seçki, Türkiye’deki sokak çeşitliliğini temsil etmiyor. Bazı kareler aynı fotoğrafçıya ait. Bunlar farklı fiziksel cepheler olsa da çekim tercihleri benzer olabilir.

Fotoğraflar ve kutular model tahminleri incelenmeden seçildi. Bu grup yalnızca ayrı bir doğruluk testi için hazırlandı. Eğitim, doğrulama ve eşik seçiminde kullanılmadı. [Özgün görüntü listesi](turkiye.jsonl) ve [önceki ek grup](turkiye-external.jsonl) ile dosya kimliği, başlık, sahne grubu ve SHA-256 özeti çakışmaları kontrol edilir. Özetler aynı sahnenin bütün olası yakın kopyalarını yakalayamaz.

## Etiketleme

Yapay zekâ ajanı, kırpılmamış görüntülerin önizlemelerinde kutu koordinatlarını belirledi. Kutular görüntülere çizilerek ikinci kez kontrol edildi. Bağımsız insan doğrulaması yapılmadı. Eksik veya tartışmalı kutular olabilir. Boyutlar soldan konum, üstten konum, genişlik ve yükseklik sırasıyla ilgili resim boyutuna bölünmüş değerlerdir.

| İncelenen tür | Etiket | Küçük etiket | Negatif fotoğraf |
| --- | ---: | ---: | ---: |
| Mağaza bölgesi | 42 | 10 | 4 |
| Dış giriş | 13 | 2 | 2 |

Mağaza kutusu görünür tabela, reklam veya vitrin içindir. Tek bir işletmede birden fazla kutu olabilir. Dış giriş, gözle seçilen kapı veya giriş açıklığıdır. Kepenk arkasındaki olası kapılar tahmin edilmedi. Kapının açık, erişilebilir veya güvenli olması değerlendirilmedi. Bir kutunun genişlik ya da yükseklik oranı %8’in altındaysa küçük kabul edilir. Koni ve çöp kutusu incelenmedi. Bu iki tür için negatif örnek çıkarılamaz.

## Yerel hazırlık

Depo kökünde [model ortamını](README.md) kullanarak komutları çalıştırın.

```bash
python ml/turkiye14.py ml/data/turkiye14 --download
python ml/turkiye14.py ml/data/turkiye14
python tests/test_turkiye14.py
```

İlk komut eksik dosyaları Wikimedia Commons üzerinden indirir. İkinci komut ağ bağlantısı kurmadan dosyaları doğrular. Hazırlanan `external14.jsonl` dosyasını Python’da `turkiye14.external_rows` ile okuyun. Her kayıtta `external_test` değeri doğrudur. Önceki Türkiye listelerini değiştirmeyin. Bir Commons dosyası değişir veya kaldırılırsa özgün veri olmadan aynı deney tamamlanamayabilir. Etiketleri yeni bir sürüme incelemeden aktarmayın.

## Kaynak ve atıflar

[Kaynak listesi](turkiye14.jsonl) her kare için dosya sayfası, indirme bağlantısı, eser sahibi, lisans ve dosya özetini içerir. Fotoğraflar depoya eklenmedi. Her görüntünün lisansı ayrı geçerlidir. Görüntülerdeki açık adresler, iletişim bilgileri veya plakalar otomatik olarak gizlenmez. Tekrar yayımlamadan önce görüntü içeriğini ve kullanım koşullarını ayrıca kontrol edin.

| Kaynaktaki dosya | Eser sahibi | Lisans |
| --- | --- | --- |
| [Shop in Istanbul city.JPG](https://commons.wikimedia.org/wiki/File:Shop_in_Istanbul_city.JPG) | [Ibrahim Husain Meraj](https://commons.wikimedia.org/wiki/User:Ibrahim_Husain_Meraj) | [CC BY-SA 3.0](https://creativecommons.org/licenses/by-sa/3.0) |
| [Cat sits in the doorway of an antique shop in Cihanghir, Istanbul.jpg](https://commons.wikimedia.org/wiki/File:Cat_sits_in_the_doorway_of_an_antique_shop_in_Cihanghir,_Istanbul.jpg) | [Jwslubbock](https://commons.wikimedia.org/wiki/User:Jwslubbock) | [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0) |
| [2026 yılında Medine Eczanesi.jpg](https://commons.wikimedia.org/wiki/File:2026_y%C4%B1l%C4%B1nda_Medine_Eczanesi.jpg) | [Türkdüzenlemeci28](https://commons.wikimedia.org/wiki/User:T%C3%BCrkd%C3%BCzenlemeci28) | [CC0](https://creativecommons.org/publicdomain/zero/1.0) |
| [Yenikent Eczanesi.jpg](https://commons.wikimedia.org/wiki/File:Yenikent_Eczanesi.jpg) | [Türkdüzenlemeci28](https://commons.wikimedia.org/wiki/User:T%C3%BCrkd%C3%BCzenlemeci28) | [CC0](https://creativecommons.org/publicdomain/zero/1.0) |
| [İstanbul Güneş Eczanesi.jpg](https://commons.wikimedia.org/wiki/File:%C4%B0stanbul_G%C3%BCne%C5%9F_Eczanesi.jpg) | [Türkdüzenlemeci28](https://commons.wikimedia.org/wiki/User:T%C3%BCrkd%C3%BCzenlemeci28) | [CC0](https://creativecommons.org/publicdomain/zero/1.0) |
| [Ada Market Tuna sk Alibeyköy Eyüp İstanbul - panoramio (1).jpg](https://commons.wikimedia.org/wiki/File:Ada_Market_Tuna_sk_Alibeyk%C3%B6y_Ey%C3%BCp_%C4%B0stanbul_-_panoramio_(1).jpg) | [Ümit şimşek](https://web.archive.org/web/20161019140945/http://www.panoramio.com/user/3555812?with_photo_id=51811257) | [CC BY 3.0](https://creativecommons.org/licenses/by/3.0) |
| [Sıhhat Eczanesi.jpg](https://commons.wikimedia.org/wiki/File:S%C4%B1hhat_Eczanesi.jpg) | [Satirdan kahraman](https://commons.wikimedia.org/wiki/User:Satirdan_kahraman) | [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0) |
| [Çaylıoğlu Eczanesi - Mart 2014 - panoramio.jpg](https://commons.wikimedia.org/wiki/File:%C3%87ayl%C4%B1o%C4%9Flu_Eczanesi_-_Mart_2014_-_panoramio.jpg) | [Ulvi Yelen](https://web.archive.org/web/20161028233111/http://www.panoramio.com/user/8231412?with_photo_id=104994028) | [CC BY 3.0](https://creativecommons.org/licenses/by/3.0) |
| [Bookstore - panoramio.jpg](https://commons.wikimedia.org/wiki/File:Bookstore_-_panoramio.jpg) | [M. PINARCI](https://web.archive.org/web/20161017174421/http://www.panoramio.com/user/2938773?with_photo_id=49396769) | [CC BY-SA 3.0](https://creativecommons.org/licenses/by-sa/3.0) |
| [20131208 Istanbul 071.jpg](https://commons.wikimedia.org/wiki/File:20131208_Istanbul_071.jpg) | [Mark Ahsmann](https://commons.wikimedia.org/wiki/User:Mark_Ahsmann) | [CC BY-SA 3.0](https://creativecommons.org/licenses/by-sa/3.0) |
| [Darphane dcp 2822.jpg](https://commons.wikimedia.org/wiki/File:Darphane_dcp_2822.jpg) | [Nevit Dilmen](https://commons.wikimedia.org/wiki/User:Nevit) | [CC BY-SA 3.0](https://creativecommons.org/licenses/by-sa/3.0/) |
| [Kale, Altındağ (2023) 49.jpg](https://commons.wikimedia.org/wiki/File:Kale,_Alt%C4%B1nda%C4%9F_(2023)_49.jpg) | [Gargarapalvin](https://commons.wikimedia.org/wiki/User:Gargarapalvin) | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0) |
| [St. Térèse Kilisesi 10.jpg](https://commons.wikimedia.org/wiki/File:St._T%C3%A9r%C3%A8se_Kilisesi_10.jpg) | [Gargarapalvin](https://commons.wikimedia.org/wiki/User:Gargarapalvin) | [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0) |
