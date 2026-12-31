# Doğrulama planı

## Otomatik kontroller

Depo kökünde `dotnet run --project tests/CoreTests.csproj -c Release` ve `node --test demo/*.test.*` çalıştırın. C# testleri Unity çalıştırıcısını gerektirmez. Derinlik düzlemleri, kamera iç parametreleri, zaman aşımı, çoklu gözlem, gizlilik, karar katmanları ve hafıza sarayının JSON dönüşümü kontrol edilir. Node testleri tarayıcı mantığını örnek ölçümlerle sınar.

## Tarayıcıda tekrarlanabilir senaryolar

- 320, 390, 768 ve 1280 piksel genişlikte sayfayı klavyeyle baştan sona gezin. Kazara yatay kaydırma ve erişilemeyen denetim olmamalı. Yakın işaretleri metin listesinden de seçin.
- Düşük hareket tercihinde dalga animasyonunun durduğunu doğrulayın. Anlık katmanı kapatınca yayanın hem listeden hem kadrandan kalkması gerekir.
- Koniyi yaklaştırın. Yatay uzaklık azalmalı. 60° sağa dönüşte başlangıçtaki koni sola geçmeli. 3B görünümde yüksekliğin işareti değişmemeli.
- Bir anlık ve bir değişken nesneyi seçin. Kalıcı kayıt formu görünmemeli. Üç sabit durağı ekleyin, sıralayın, tersten çalışın ve duraklardan birini çıkarın.
- Saklama kapalıyken sayfayı yenileyin. Kayıt kalmamalı. Açıkken yenileyip ipucunun döndüğünü, depoda görüntü veya ham koordinat bulunmadığını ve saklama kapatıldığında kaydın silindiğini doğrulayın.
- Kameraya izin vermeyin. Fotoğraf seçimi çalışmaya devam etmeli. İzni verip tek kare alın. Kamera aktarımı durmalı. Görüntü kaldırıldıktan sonra gecikmiş tahminler ekrana geri gelmemeli.
- Nesne algılayıcıyı yükleyip derinlik modelini engelleyin. Nesneler metin listesinde görünmeli, tahmini metre veya kadran işareti üretilmemeli.
- Aynı karede sabit noktaları elle işaretleyin. Farklı bir fotoğrafa geçince önceki koordinatlar yeni görüntü üzerinde gösterilmemeli.

## Henüz gerekli olan cihaz ve kullanıcı testleri

Fiziksel telefonlarda derinlik desteği, çevrim dışı davranış, izinler, sıcaklık ve pil tüketimi kontrol edilmeli. TalkBack ve VoiceOver ile, görme engelli katılımcıların onayıyla masa başında sıra hatırlama ve yanlış işaretleri fark etme ölçülmeli. Otomatik erişilebilirlik denetimi bunların yerini tutmaz.
