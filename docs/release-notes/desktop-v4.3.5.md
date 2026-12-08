# Descall 4.3.5

## Yeni: Yardım merkezi (support.descall.com)
- Descall'un kendi yardım sitesi açıldı. Tasarım: onaylanan taslak A "Gece camı" (açık / koyu tema düğmesi, makalelerde önceki / sonraki bağlantıları, ana sayfada hızlı çözüm kısayolları).
- İçerik:
  - Yardım makaleleri: en çok sorulan 15 konu, 7 dilde (Türkçe, İngilizce, Almanca, İspanyolca, Fransızca, Portekizce, Rusça). Arama Türkçe karakterlere duyarsız ("sifre" yazınca "şifre" bulunur). Her makalenin altında "Bu yazı işine yaradı mı?" oyu var.
  - Destek talebi formu: giriş yapmış kullanıcılar uygulamadaki hesaplarıyla, girişsiz ziyaretçiler e-postalarına gelen kodla ve robot doğrulamasıyla talep gönderebiliyor.
  - Sistem durumu: servislerin anlık durumu ve geçmiş olaylar.
  - Sürüm notları: her sürümde neyin değiştiği, sürüm notu dosyalarından otomatik üretiliyor.
- Yapay zeka asistanı yok; yalnızca arama var.
  - Nerede: web (support.descall.com). descall.com/support, /help ve /yardim adresleri oraya yönleniyor.
  - Nasıl denenir: support.descall.com/tr adresini aç, "şifre" ara, bir makale aç, dili değiştir, "Talep gönder"e bas. Beklenen: sonuçlar Türkçe karakter olmadan da çıkıyor, dil değişince aynı sayfa o dilde açılıyor.

## Uygulamadan yardım merkezine giriş
- Yardım merkezinde "Giriş yap" denince tarayıcıda descall.com açılıyor (giriş yapılmamışsa önce giriş ekranı), ardından 2 dakikalık, tek kullanımlık bir kodla yardım sitesine geri dönülüyor. Uygulamanın oturum anahtarı hiçbir zaman yardım sitesine geçmiyor; site yalnızca kendi sınırlı anahtarını alıyor ve bu anahtar uygulamanın geri kalanında çalışmıyor.
  - Nerede: web (descall.com ve support.descall.com).
  - Nasıl denenir: support.descall.com'da "Giriş yap"a bas. Beklenen: descall.com açılıyor, birkaç saniye içinde yardım sitesine adınla dönüyorsun.

## Geri bildirimlerim: "Yardım merkezi" etiketi
- Yardım merkezinden gönderilen talepler uygulamada Geri bildirimlerim listesinde "Yardım merkezi" etiketiyle görünüyor; yanıtlar aynı yerden okunup yanıtlanabiliyor.
  - Nerede: tüm platformlar.

## Yönetici Paneli: Yardım merkezi bölümü
- Makaleleri yazma, düzenleme, yayından kaldırma; 7 dil için çeviri; dil başına kapsama ve "kaynak değişti" uyarısı (Türkçe kaynak değişince diğer diller eskimiş olarak işaretleniyor); sistem durumu olayları. Her değişiklik işlem kaydına yazılıyor.
- Bölüm hassas olarak işaretli: yalnızca sahibi verebilir.
  - Nerede: Yönetici Paneli › Yardım merkezi.

## Güvenlik
- Oturum anahtarlarının doğrulanmasında hangi yöntemin kullanılacağı artık her anahtar için sunucuda sabit; anahtarın kendi içindeki bilgiye bakılmıyor.
- Yardım merkezindeki iki metin kalıbı özel hazırlanmış girdilerle yavaşlatılamayacak şekilde yeniden yazıldı.

## Notlar
- Veritabanı: yardım merkezi tabloları ve 15 başlangıç makalesi canlı veritabanına eklendi (yalnızca ekleme; mevcut hiçbir şey değişmedi).
- support.descall.com adresinin çalışması için Cloudflare Pages'e özel alan adı olarak eklenmesi ve Turnstile alan adları listesine yazılması gerekiyor (sahibi yapar).
- App Store'a gönderim yalnızca sahibi isterse yapılacak.
