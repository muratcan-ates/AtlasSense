# Ardışık karelerde koni kontrolü

Altı ayrı Wikimedia Commons videosundan alınan 104 gerçek karede yalnızca trafik konileri etiketlendi. Her video 500 ms aralıkla örneklendi. Özgün görüntü boyutu, zaman ve koni kimliği korunur. Birbirini izleyen kareler aynı nesneyi içerebildiği için **kutu sayısı ile farklı koni sayısı ayrıdır**.

| Grup | Kayıt | Seçilen zaman (sn) | Boyut | Kare | Koni kutusu | Küçük kutu | Farklı koni |
| --- | --- | --- | --- | ---: | ---: | ---: | ---: |
| Geliştirme | night | 17,5–29 | 202 × 360 | 24 | 24 | 0 | 1 |
| Geliştirme | truck | 5,5–15 | 640 × 360 | 20 | 0 | 0 | 0 |
| Geliştirme | berlin | 3–9,5 | 640 × 360 | 14 | 35 | 35 | 3 |
| Test | boston | 25,5–31 | 640 × 360 | 12 | 41 | 41 | 6 |
| Test | rutas | 4,5–9 | 640 × 360 | 10 | 64 | 63 | 13 |
| Test | bruges | 6–17,5 | 320 × 240 | 24 | 0 | 0 | 0 |

## Kapsam

- Geliştirme grubunda gece, duman ve yakın koni görülen bir kayıt, turuncu kamyon ve çizgili yol levhaları içeren konisiz bir şantiye ve Berlin’deki yarış alanı var. Gece kaydı bir protesto sırasında çekildi. İnsanlar etiketlenmedi.
- Test grubunda araç içinden görülen Boston Maratonu başlangıcı, bisiklet yarışında sarı bariyerlerin önündeki ve arkasındaki koniler ve Brugge’deki konisiz asfalt çalışması var. Aynı kaynaktan alınan görüntüler iki gruba bölünmedi. Altı videonun eser sahipleri de farklı.
- Geliştirmede 58 kare, 59 kutu, 4 farklı koni bulunuyor. Testte 46 kare, 105 kutu, 19 farklı koni var. Geçici görünmeyen bir koni yeniden seçilebiliyorsa aynı kimliği alır. Kimlik yalnızca kendi videosu içinde geçerlidir.
- Bu görüntüler video takip deneyi için seçildi. Önceki sürümlerdeki fotoğraf testleriyle veya yapay hareket deneyiyle birleştirilmemeli. Örneklem Türkiye’de yürüyen bir kişinin telefon kullanımını temsil etmez. Hareket hızı, derinlik, 3B konum ve güvenli geçiş burada doğrulanamaz.

## Etiketleme ve belirsizlik

Kareler ve kutular o gruptaki model tahminleri görülmeden yapay zekâ ile görsel olarak seçildi. Bağımsız insan kontrolü yapılmadı. Kısmen örtülü veya çerçeve sınırındaki belirgin konilerin görünen kısmı işaretlendi. Tanımlanamayan renk lekeleri, çizgili levhalar, dubaya benzer dikmeler ve geniş sarı yol bariyerleri koni sayılmadı. Özellikle araç camından görülen çok uzak kutularda ve kalabalığın arkasındaki konilerde eksik etiket veya konum hatası olabilir. Birkaç piksellik fark küçük kutularda eşleşme kararını değiştirebilir.

[Kaynak listesinde](video16.jsonl) kare başına renkli piksel özeti ve sol üst köşe ile sağ alt sınır piksel koordinatları bulunur. Sağ ve alt sınır kutuya dahil değildir. [Hazırlama kodu](video16.py) bunları görüntüye göre normalleştirilmiş `[x, y, genişlik, yükseklik]` biçimine çevirir. Genişlik veya yükseklik oranı 0,08’den küçükse kutu küçük kabul edilir. Zaman, FFmpeg’in 2 Hz örnekleme çizelgesindeki konumdur. Kaynak kameranın kare zamanı bundan biraz farklı olabilir.

## Yerel hazırlık

Python ve Pillow yanında FFmpeg gerekir. Deneyde FFmpeg 7.1.6 kullanıldı. Depo kökünde önce geliştirme grubunu hazırlayın. Yeni bir model veya eşik seçerken test grubunu kararlar sabitlendikten sonra açın.

```bash
python ml/video16.py ml/data/video16 --fold train --download
python ml/video16.py ml/data/video16 --fold test --download
python tests/test_video16.py
```

İlk iki komut ilgili video kopyalarını yerelde saklar, yalnızca görüntü akışını RGB karelerine dönüştürür ve sırasıyla `train.jsonl` ile `data.jsonl` üretir. Ses değerlendirmede kullanılmaz. Hazır dosyalarda `--download` kaldırılarak çevrimdışı doğrulama yapılabilir. Kaynak videonun veya çözülmüş piksellerin SHA-256 özeti değişirse işlem durur. Yeni FFmpeg sürümlerinde oluşabilecek farklılıkları incelemeden kontrolü kaldırmayın.

Python içinden geliştirme grubunu `video16.development_rows(path)`, test grubunu `video16.external_rows(path)` ile okuyun. İşlevler görüntü sırasını, zamanları, etiketleri, grup bilgisini ve RGB piksellerini kontrol eder. Her yeni kayıt başında takip belleğini sıfırlayın.

## Kaynaklar ve lisanslar

Her satır kaynağın Commons sayfasına ve kendi lisansına bağlanır. Video ve kare dosyaları depoya veya uygulamaya eklenmedi. Değerlendirmede Commons’ın dönüştürdüğü kopyalardan belirtilen bölümler örneklendi ve ayrı kutu etiketleri oluşturuldu.

| Kayıt | Kaynak | Eser sahibi | Lisans |
| --- | --- | --- | --- |
| night | [Delaney Hall tear gas May 29.webm](<https://commons.wikimedia.org/wiki/File:Delaney_Hall_tear_gas_May_29.webm>) | Jwswikiuser191 | [CC0](https://creativecommons.org/publicdomain/zero/1.0/deed.en) |
| truck | [Building site Ljubljana 2.webm](<https://commons.wikimedia.org/wiki/File:Building_site_Ljubljana_2.webm>) | Sounds of Changes | [CC BY 3.0](https://creativecommons.org/licenses/by/3.0) |
| berlin | [Berlin-Marathon 26 September 2021 am Friedrich-Wilhelm-Platz Video 2.webm](<https://commons.wikimedia.org/wiki/File:Berlin-Marathon_26_September_2021_am_Friedrich-Wilhelm-Platz_Video_2.webm>) | IgorCalzone1 | [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0) |
| boston | [Crossing the Start Line (in a car) before 2016 Boston Marathon 1080p.webm](<https://commons.wikimedia.org/wiki/File:Crossing_the_Start_Line_(in_a_car)_before_2016_Boston_Marathon_1080p.webm>) | Todd Van Hoosear | [CC BY-SA 2.0](https://creativecommons.org/licenses/by-sa/2.0) |
| rutas | [Rutas de América Femenina 2019 - Contrarreloj 10.webm](<https://commons.wikimedia.org/wiki/File:Rutas_de_Am%C3%A9rica_Femenina_2019_-_Contrarreloj_10.webm>) | NaBUru38 | [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0) |
| bruges | [Road tear up.ogv](<https://commons.wikimedia.org/wiki/File:Road_tear_up.ogv>) | AJ Mac | [CC BY-SA 3.0](https://creativecommons.org/licenses/by-sa/3.0) |
