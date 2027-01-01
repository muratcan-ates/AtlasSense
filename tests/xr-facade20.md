# 0.20 · Geniş mağaza cephelerinin 3B merkezi

Bu deney yalnız haritalama mantığını sınar. Modelin görüntüden doğru kutuyu üretme başarısı ölçülmez. V0.19'un [sokak deneyini](xr-street19.md) aynı girdilerle yeniden çalıştırır.

```sh
base=$(mktemp -d)
git archive e9e49720c219149d09948d484954f581d4bfe948 demo | tar -x -C "$base"
node tests/xr_street19.mjs "$base/demo"
node --test demo/facade-center.test.mjs
```

Geniş ve büyük ölçüde örtüşen aynı sınıftan iki mağaza kutusu için, yalnız ölçülmüş ve bir düzlemle uyumlu derinlik noktaları değerlendirilir. İki yatay kenar da farklı derinlik olarak doğrulanırsa merkez daraltılır. Kenarlar doğrulanamazsa merkez yaklaşık kabul edilir, kullanıcı onayı açılmaz. Önceki merkezle tutarlı olan taze ölçümler kısa bir pencere içinde birleştirilir.

[Sayısal sonuçlar](xr-facade20.json) her senaryoda yeni ve önceki sürümü ayrı içerir. Başarı ölçütü güncel işaretin gerçek sentetik nesne merkezinden en fazla 12 cm uzak olmasıdır.

| Hazır kutu girişi | 0.19 | 0.20 |
| --- | ---: | ---: |
| Geniş mağaza, ilk karşılaşma | 23/40 | 37/40 |
| Tüm doğrudan verilen sokak gözlemleri | 646/672 | 660/672 |
| Küçük yinelenen kutular | 238/240 | 238/240 |
| Model kutusu bastırma işleminden sonra | 528/672 | 528/672 |
| Bastırma, hatalı kutu önce geldiğinde | 538/672 | 538/672 |

Tüm bu karşılaştırmalarda ek işaret oluşturulan kare sayısı sıfırdır. Geniş mağazada yalnız eşleştirilen ölçümlerin RMSE'si 7,00 cm'den 9,01 cm'ye yükselmiştir; daha fazla kare eşleştirildiği için RMSE paydası değişmiştir. Yeni sürümde üç ölçüm hâlâ 12 cm sınırını karşılamaz. Bastırma işleminden önceki kazanç uçtan uca tanıma kazancı değildir. İki kutudan biri önceden kaybolursa yeni yöntem düzeltme yapamaz.

Düz cephe varsayımı girinti, cam yansımaları, eksik derinlik ve gerçek mağaza sınırları için güvenilir olmayabilir. Bu nedenle doğrulanmamış merkezler kesin bina konumu olarak kullanılmamalı ve gerçek telefonlarla bağımsız doğrulama yapılmalıdır.
