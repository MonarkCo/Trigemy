# Trigemy · Video Takibi

Trigemy eğitim videolarının kurgu sürecini gösteren takip sayfası.
Adres: **https://monarkco.github.io/Trigemy/**

- **Giriş:** Linki açan herkesin önüne anahtar ekranı gelir. Kullanıcı adı yok, yalnız `XXXX-XXXX-XXXX-XXXX` biçiminde bir erişim anahtarı girilir.
- **Ana sayfa "ne yapmam gerekiyor?" sırasıyla:** *Sizi bekleyen videolar* (ilk kurgusu hazır, izlenip not bırakılacak) → *Şu an hazırlananlar* (kurguda ya da düzeltiliyor; "Şu an: Renk ayarı yapılıyor" gibi canlı adım) → *Sırada bekleyenler* → *Tamamlananlar*. Üstteki beş kutu aşamaları, ne demek olduklarını ve sayılarını gösterir; basınca yalnız o aşama kalır.
- **Aşamalar (ekrandaki ad → verideki kimlik):** Sırada (`bekliyor`) → Kurguda (`montajda`) → Kontrolünüzde (`montajlandi`) → Düzeltiliyor (`revize`) → Tamamlandı (`yayinda`). Ekip (yönetici / düzenleme modu) hocanın kontrol aşamasını görmez: hocaya gönderilen video ekipte Tamamlandı sayılır (4 aşama); hocalar 5 aşamayı görür.
- **Video sayfası:** Bir videoya basınca tam sayfa açılır (adres `#v=<çekim>`, paylaşılabilir). Solda video, sağda **Notlar**. Hoca videoyu durdurup notunu yazar; not o ana bağlanır ve videonun altındaki çubukta işaret olur. Notlar önce bu cihazda taslak kalır, **Notları montaj ekibine gönder** ile gider (her not ayrı bir revize kaydı olur). Word / PDF / metin dosyası da eklenebilir. Değişiklik gerekmiyorsa **Değişiklik gerekmiyor, onaylıyorum**: kart Tamamlandı'ya geçer (`<çekim>/onay/` kaydı). Notun yanında yazanın adı görünür: bu ad, kişinin erişim anahtarına verilen addır.
- **Düzeltme listesi:** Claude notları maddelere ayırıp uyguladıkça her madde hocaya *Sırada · ✓ Yapıldı · Yapılamadı (+ neden)* olarak görünür (`r.duzeltme`, `pano.mjs madde` yazar; iç notlar kopyalanmaz).
- **Yabancı dil eğitmenleri:** Ana sayfadaki *Türkçe eğitmenler / Yabancı dil eğitmenleri* düğmeleri. Kartın **Dil** alanına Türkçe dışında bir dil yazılırsa kart yabancı dil tarafına geçer. Linkin sonuna `#yabanci` eklenirse sayfa doğrudan orada açılır.
- **Vimeo:** Videoyu Vimeo'ya yükle, Düzenle açıkken video sayfasındaki *Videoyu hocaya gönder* kutusuna linki yapıştır: video sayfada oynar, kart kendiliğinden Kontrolünüzde'ye geçer. Düzeltilen videoda yeni link (ya da *Aynı linkte değiştirdim, tamamla*) kartı Tamamlandı'ya alır. Render bitince yapılacaklar kutusunda *video hazır · Link ekle* çıkar. Liste dışı (unlisted) linkler ve gömme kodu da olur. Videoda Vimeo'nun gömme izni *Belirli alan adları* ise `monarkco.github.io` ekli olmalı.
- **Yönetici (sen):** Üstte *Sizin yapmanız gerekenler* kutusu (yeni not geldi, plan onay bekliyor, hoca onayladı, Vimeo linki eksik, günlerdir not gelmedi, teslim geçti). **Düzenle** ile video sayfasının altındaki *Yönetim* kutusundan aşamayı, Vimeo linkini ve bilgileri değiştirir; *Yeni çekim ekle* ve **Erişim anahtarları** ana sayfada. Düzenle düğmesi yalnız yönetici anahtarıyla görünür (diğerleri için sayfanın altında *Düzenleme modu*).

## Güvenlik nasıl sağlanıyor

- Bütün veriler (`data.json`) şifreli: AES-256-GCM, anahtar türetme PBKDF2. Depo herkese açık olsa da anahtarı olmayan hiçbir şey okuyamaz.
- Her kişinin anahtarı ayrı. Bir anahtarı silersen o kişi bir daha giremez, diğerleri etkilenmez.
- Yorumlar, revize istekleri ve dosyaları ayrı bir depoya (`Trigemy-revize`) yine şifreli yazılır; her kayıt ayrı dosyadır. Hocalar yalnız o depoya yazabilir; panoyu değiştiremez.
- Sayfanın kodu (HTML/CSS/JS) herkese açıktır; içerik değildir.

## Kurulum (bir kez)

1. **İki depo oluştur (ikisi de Public):**
   - `MonarkCo/Trigemy`: bu klasördeki dosyalar.
   - `MonarkCo/Trigemy-revize`: boş depo; revize dosyaları buraya gelir.
2. **Verileri şifrele:** Bu klasörde `node sifrele.mjs` çalıştır. Ekrana **yönetici erişim anahtarın** çıkar; bir şifre yöneticisine kaydet. Bu adım `data.json`'ı yayından önce şifreler.
3. **Pages'i aç:** `Trigemy` deposunda `Settings → Pages → Deploy from a branch`, dal `main`, klasör `/ (root)`.
4. **Yönetici GitHub anahtarı** (Düzenle için): GitHub → `Settings → Developer settings → Fine-grained tokens → Generate new token`
   - Repository access: **Trigemy** ve **Trigemy-revize**
   - Permissions → **Contents: Read and write**
5. **Yükleme anahtarı** (hocaların dosya yüklemesi için): aynı yerden ikinci bir anahtar oluştur.
   - Repository access: **yalnız Trigemy-revize**
   - Permissions → **Contents: Read and write**
6. Siteyi aç, yönetici erişim anahtarınla gir → **Düzenle** → yönetici GitHub anahtarını yapıştır → **Erişim anahtarları** → en alttaki *Revize dosyası yükleme* bölümüne yükleme anahtarını gir.
7. Aynı panelden her hoca için **Anahtar üret** → **Link + anahtar mesajını kopyala** → hocaya gönder.

## Notlar

- GitHub anahtarlarının süresi dolunca (oluştururken seçtiğin süre) yenisini üretip aynı yerlere girmen yeterli.
- Yönetici erişim anahtarını kaybedersen: başka bir geçerli anahtarla girip panelden yeni bir yönetici anahtarı üret. Bütün anahtarlar kaybolursa veriler açılamaz.
- Sayfa 3 dakikada bir kendini tazeler (düzenleyen kişide de: kaydedilmemiş değişiklik ya da açık pencere yokken). İzleyiciler veriyi sitedeki kopyadan okur; bir değişiklik onlara ~1 dk sonra görünür. Böylece aynı ofisten bakanlar GitHub'ın saatte 60 isteklik anahtarsız sınırına takılmaz.
- Birden çok kişi aynı anda düzenleyebilir: kayıt sırasında başkası araya girdiyse güncel hal okunur, yalnız senin değiştirdiğin kartlar onun üstüne yazılır.
- Depo herkese açık olduğu için kayıt açıklaması her zaman "Pano güncellendi"dir; hoca adı yazılmaz.
- Durumlar: Montaj Bekliyor → Montajda → Montajlandı → Revizede → Yayında. Kart Montajlandı'ya taşınınca Vimeo linki sorulur; hocalar o videoyu izleyip revize yazar. Revizeden sonra Vimeo'daki videoyu yeni haliyle değiştir (aynı link kalır) ya da yeni linki gir; Yayında, bitmiş son haldir.
- **Otomatik Revizede:** Montajlandı ya da Yayında'daki bir karta revize isteği gelince kart herkeste kendiliğinden Revizede sütununa geçer. Düzenleme modundayken ya da yerel revize bekçisi çalışınca bu kalıcı kaydedilir, geçmişe "revize gelince otomatik" diye düşer. Kartın altındaki adımlar herkese görünür: Revize geldi → İnceleniyor → İşleniyor → Hazır.
- **Yönetici planı:** Claude revize maddelerini okuyup kurgudaki yerlerine eşler ve bir plan yazar. Plan `ozel.json`'da, ayrı bir anahtarla şifrelidir; yalnız *Yönetici* işaretli erişim anahtarları açar (hocaların anahtarı açamaz). Plan kutusundaki *Onayla, başla* düzenleme modunda çalışır; onayı Claude görür ve işe başlar. `ozel.json` pano sahibi düzenleme moduna ilk girdiğinde kendiliğinden kurulur.
- **Claude bağlantısı:** *Erişim anahtarları* → adı "Claude", *Yönetici anahtarı* işaretli → üret. Anahtarı ve bu depoya yazabilen GitHub anahtarını bilgisayardaki yerel anahtar dosyasına `erisim=` / `github=` satırları olarak yaz (depoya asla koyma).
- Dosyalar: `index.html` (sayfa ve depo ayarı), `style.css`, `app.js`, `data.json` (şifreli veri), `ozel.json` (şifreli yönetici planları), `logo.png`, `sifrele.mjs` (ilk şifreleme).
