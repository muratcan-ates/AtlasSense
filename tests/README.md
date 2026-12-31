# Doğrulama planı

## Otomatik kontroller

Depo kökünde `dotnet run --project tests/CoreTests.csproj -c Release` ve `node --test demo/*.test.*` çalıştırın. C# testleri Unity çalıştırıcısını gerektirmez. Derinlik düzlemleri, kamera iç parametreleri, zaman aşımı, çoklu gözlem, gizlilik, karar katmanları ve hafıza sarayının JSON dönüşümü kontrol edilir. Node testleri tarayıcı mantığını örnek ölçümlerle sınar.

### Uçtan uca tarayıcı kontrolü

Python 3.9 veya üzeri bir sanal ortamda Playwright ve Chromium kuruluysa `python tests/browser_smoke.py` çalıştırın. Özel Chromium yolu için `CHROMIUM` ortam değişkeni kullanılabilir. Test yerel dosyaları ve üretilen iki görüntüyü kullanır. Kamera izni ve model ağırlıkları gerekmez.

```sh
python -m pip install playwright
python -m playwright install chromium
python tests/browser_smoke.py
```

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
