# Kendi fotoğraflarınla yerel saha değerlendirmesi

Bu isteğe bağlı araç, elle etiketlediğin fotoğraflarda iki modeli karşılaştırmak için ayrı bir küme hazırlar. Görüntüler ve etiketler bilgisayarında kalır. Araç ağ bağlantısı kurmaz, modeli eğitmez ve yayımlanmış test kümelerini değiştirmez.

**Fotoğraflar anonim değildir.** Konum veya kamera bilgilerini taşıyan üstverilerin temizlenmesi, görünen yüzleri, plakaları, adresleri ya da mağaza adlarını gizlemez. Yalnızca kullanma iznin olan görüntüleri seç. Katılımcılara neyin hangi amaçla, nerede ve ne kadar süre saklanacağını anlatıp onaylarını al. Tanınabilir kişilerin bulunduğu görüntüleri dışarıda bırak veya etiketlemeden önce hassas alanları yerel olarak gizle. Çekimi güvenli ve sabit bir noktada yap.

## 1. Fotoğraf ve etiket dosyalarını eşleştir

1. **Kamera ve fotoğraf → Fotoğrafı etiketle** bölümünde bir dosya aç. Türleri tek tek denetle. Doğru kutuları onayla, hataları düzelt ve eksik nesneleri ekle.
2. Yalnızca tamamını kontrol ettiğin türleri işaretle. İşaretlediğin bir türde kutu yoksa fotoğraf o tür için negatif örnek sayılır. İşaretlemediğin türler puanlanmaz.
3. **Etiketleri indir (JSON)** ile her fotoğraf için ayrı bir dosya kaydet. Dışa aktarılan etiketler fotoğraf kimliği içermez. Doğru eşleşmeyi kendin kontrol et. Etiketledikten sonra fotoğrafı kesme veya döndürme.
4. Örneğin her çifti `ml/work/private/` altında ayrı bir alt klasöre koy. `ml/work/private/pairs.jsonl` içinde her satıra tek bir JSON nesnesi yaz.

```jsonl
{"path":"a/kare.jpg","annotations":"a/AtlasSense-etiketler.json","group":"sahne-1"}
{"path":"b/kare.png","annotations":"b/AtlasSense-etiketler.json","group":"sahne-1"}
{"path":"c/kare.webp","annotations":"c/AtlasSense-etiketler.json","group":"sahne-2"}
```

Aynı girişin veya sokağın benzer açılardan çekilmiş görüntülerine aynı grup kodunu ver. Farklı sahneleri ayrı gruplara koy. Grup adlarında kişi ve konum bilgileri kullanma. Sonuçlar kare bazında sayılır. Tek sahnenin çok sayıda karesi toplamları etkileyebilir.

Dosya yolları listenin bulunduğu klasöre göre yazılır. Dizinleri `/` ile ayır. Mutlak yollar, üst klasöre geçişler, sembolik bağlantılar ve birden çok çiftte kullanılan aynı dosya reddedilir. Fotoğraflar en fazla 20 MB boyutunda tek kare JPEG, PNG veya WebP olabilir.

## 2. Hazırla ve karşılaştır

[Python bağımlılıklarını](requirements.txt) kurduktan sonra depo kökünde çalıştır.

```bash
python ml/field_set.py ml/work/private/pairs.jsonl ml/work/field
python ml/field_eval.py ml/work/field/data.jsonl
```

İlk komut, tüm çiftler doğrulanınca yeni bir klasör oluşturur. Mevcut klasörün üzerine yazmaz. EXIF yönünü uygular, uzun kenarı en çok 768 piksele indirir ve RGB piksellerini yeni PNG dosyalarına yazar. Girişteki adlar, grup metinleri ve orijinal yollar çıktı dosyalarına eklenmez. Aynı işlenmiş piksel içeriği ikinci kez kabul edilmez. Farklı sıkıştırılmış veya yakın açılardan çekilmiş benzer fotoğrafları ayrıca gözden geçir.

Klasörde numaralı görüntüler, doğrulanmış etiketler ve `data.jsonl` listesi bulunur. Her kayıt `external_test: true` olarak işaretlenir. Gruplar ilk görülme sırasına göre yeniden numaralanır. Görüntü ve etiket dosyalarının özetleri, hazırladıktan sonra yanlışlıkla değişmiş çiftleri fark etmeye yarar. İlk eşleştirmeyi doğrulayamaz.

İkinci komut terminalde JSON biçiminde toplu doğru tespit, yanlış işaret, kaçan nesne ve farklı grup sayılarını gösterir. Küçük bir kümenin sonucu diğer sokaklara genellenemez. Model ayarı için kullandığın görüntüleri bağımsız saha değerlendirmesi olarak sunma.

### Mobil 0.13 ve 0.14 filtresini karşılaştır

Varsayılan karşılaştırma Mobil 0.12 ve 0.13 içindir. Aynı hazırlanan fotoğraflarda Mobil 0.14 filtresini denemek için şu komutu kullan.

```bash
python ml/field_eval.py ml/work/field/data.jsonl --street14
```

Her fotoğrafta tam kare ve varsa ek koni bölgesi birer kez taranır. `street13` ilk tahminleri, `street14` aynı tahminlerden filtrenin koruduklarını puanlar. Yanlış işaretlerin yanı sıra kaçan nesne sayısına da bak. Filtre bazı doğru tespitleri de eleyebilir.

## 3. Kayıtları yönet

`ml/work/` Git tarafından varsayılan olarak yok sayılır. Bu ayar dosyaları şifrelemez ve bulut yedeklemelerini engellemez. Özgün fotoğraflar, indirilen etiketler ve giriş listesi de yerel diskte kalır. Bu dosyaları açık depoya gönderme. İhtiyaç bittiğinde özgün ve hazırlanmış kopyaları, indirmeleri ve varsa yedekleri kendi saklama planına göre kaldır.

Çıktıda `adaptive` Mobil 0.12’yi, `street13` Mobil 0.13’ü, `street14` Mobil 0.14’ü gösterir. Yalnızca seçilen çift raporlanır. Model başına `tp` doğru işaretleri, `fp` yanlış işaretleri, `fn` kaçan etiketleri sayar. `reviewed_frames` her türün kaç fotoğrafta değerlendirildiğini bildirir. İki kutu aynı türdeyse ve kesişim alanının birleşim alanına oranı en az 0,50 ise bir defa eşleşebilir. Bir sınıfı hiç kontrol etmediysen o sınıf için başarı puanı üretilmez. Python ve tarayıcı görüntüyü farklı ölçekleyebildiğinden sonuçlar bire bir örtüşmeyebilir.

## İki model aynı koniyi mi buldu?

`paired` bölümünde her türün `all` satırı tüm etiketleri, `small` satırı yalnızca genişliği fotoğraf genişliğinin %8’inden veya yüksekliği fotoğraf yüksekliğinin %8’inden küçük kutuları içerir. Aynı türdeki farklı koniler ayrı ayrı izlenir. Bir nesne farklı fotoğraflarda görünürse her fotoğrafta tekrar sayılır.

| Alan | Aynı fotoğraftaki anlamı |
| --- | --- |
| `both` | İki modelin de bulduğu etiket |
| `adaptive_only` | Varsayılan karşılaştırmada yalnız Mobil 0.12’nin bulduğu etiket |
| `street13_only` | Yalnız Mobil 0.13’ün bulduğu etiket |
| `street14_only` | `--street14` ile yalnız Mobil 0.14’ün eşleştiği etiket |
| `missed_both` | İki modelin de kaçırdığı etiket |

Örneğin iki koniden birini yalnız 0.12, diğerini yalnız 0.13 bulduysa iki model de bir doğru tespit yapar. Ortak bulunan koni sayısı ise sıfırdır. Yanlış işaretler bir etikete karşılık gelmediğinden ayrıca `fp` alanında tutulur.
