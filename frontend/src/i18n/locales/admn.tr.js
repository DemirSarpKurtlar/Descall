/** Yönetici bildirimleri ("admn.*"): admin panel bell, inbox and Bildirimler card. Same keys in every admn.<locale>.js; kind / label / withMore mirror backend/i18n/adminNotify.js. */
export const ADMN_TR = {
  "kind": {
    "reportNew": {
      "name": "Yeni raporlar",
      "title": "Yeni rapor",
      "body": "Sebep: {reason}."
    },
    "reportUrgent": {
      "name": "Acil raporlar",
      "title": "Acil rapor",
      "body": "Sebep: {reason}. Hemen incele."
    },
    "reportHot": {
      "name": "Çok raporlanan hesaplar",
      "title": "Çok raporlanan hesap",
      "body": "Bir hesabın {count} açık raporu var."
    },
    "queueOverdue": {
      "name": "Geciken rapor kuyruğu",
      "title": "Raporlar çok bekledi",
      "body": "{count} rapor yanıt süresini aştı."
    },
    "appealNew": {
      "name": "Yasak itirazları",
      "title": "Yeni yasak itirazı",
      "body": "Yasaklı bir kullanıcı itiraz gönderdi."
    },
    "flaggedContent": {
      "name": "İşaretlenen mesajlar",
      "title": "İşaretlenen mesaj",
      "body": "İçerik filtresi bir mesajı işaretledi."
    },
    "mediaBlockedCsam": {
      "name": "Engellenen çocuk istismarı içeriği",
      "title": "Acil: engellenen yükleme",
      "body": "Otomatik kontrol, reşit olmayanları içerebilecek cinsel bir yüklemeyi engelledi ve karantinaya aldı. Hesap acil incelemede."
    },
    "mediaFlagged": {
      "name": "İşaretlenen medya",
      "title": "İşaretlenen medya",
      "body": "Otomatik kontrol bir görsel veya videoyu işaretledi. Moderasyon masasındaki Medya kuyruğunda bekliyor."
    },
    "feedbackNew": {
      "name": "Yeni geri bildirimler",
      "title": "Yeni geri bildirim",
      "body": "Bir kullanıcı yeni geri bildirim gönderdi."
    },
    "feedbackReply": {
      "name": "Geri bildirim yanıtları",
      "title": "Geri bildirim yanıtı",
      "body": "Bir kullanıcı geri bildirim konuşmasına yanıt yazdı."
    },
    "errorSpike": {
      "name": "Hata artışları",
      "title": "Hata artışı",
      "body": "Son {minutes} dakikada {count} istemci hatası."
    },
    "errorIssueSpike": {
      "name": "Tekrarlanan hatalar",
      "title": "Bir hata tekrarlanıyor",
      "body": "Aynı hata 10 dakikada {count} kez görüldü."
    },
    "errorRegression": {
      "name": "Geri dönen hatalar",
      "title": "Çözülen hata geri döndü",
      "body": "Çözüldü olarak işaretlenen bir sorun yeniden görüldü ({platform})."
    },
    "dbBreakerOpen": {
      "name": "Veritabanı devre kesicisi",
      "title": "Veritabanı yük altında",
      "body": "Veritabanı devre kesicisi açıldı. İstekler bekletiliyor."
    },
    "dbBreakerRecovered": {
      "name": "Veritabanı toparlanması",
      "title": "Veritabanı toparlandı",
      "body": "Veritabanı devre kesicisi yeniden kapandı."
    },
    "jobFailed": {
      "name": "Başarısız işler",
      "title": "Arka plan işi başarısız",
      "body": "{job} işi başarısız oldu."
    },
    "voiceQualityDrop": {
      "name": "Ses kalitesi",
      "title": "Ses kalitesi düştü",
      "body": "Ses bağlantı kalitesi olağan seviyenin altında."
    },
    "maintenanceStarted": {
      "name": "Bakım başlangıcı",
      "title": "Bakım başladı",
      "body": "Bir bakım penceresi şu an aktif."
    },
    "maintenanceEnded": {
      "name": "Bakım bitişi",
      "title": "Bakım bitti",
      "body": "Bakım penceresi sona erdi."
    },
    "nodesAlert": {
      "name": "Sunucu Ağı",
      "title": "Sunucu Ağı uyarısı",
      "body": "{node}."
    },
    "perfRegression": {
      "name": "Performans",
      "title": "Performans gerilemesi",
      "body": "{platform} üzerinde {metric} %{pct} kötüleşti."
    },
    "rateLimitStorm": {
      "name": "Hız sınırı fırtınası",
      "title": "Hız sınırı fırtınası",
      "body": "10 dakikada {count} istek hız sınırına takıldı."
    },
    "stepUpFailures": {
      "name": "Başarısız yönetici doğrulaması",
      "title": "Yanlış yönetici kodları",
      "body": "Bir yönetici için 15 dakikada {count} yanlış doğrulama kodu girildi."
    },
    "tokenAlert": {
      "name": "Admin Token",
      "title": "Admin Token uyarısı",
      "body": "Yönetici anahtarı uyarısı: {token}."
    },
    "accessBanSpike": {
      "name": "Erişim yasağı denemeleri",
      "title": "Erişim yasağı denemeleri arttı",
      "body": "Erişim yasakları 10 dakikada {count} denemeyi engelledi."
    },
    "antibotAlert": {
      "name": "Şüpheli davranışlar",
      "title": "Şüpheli DesCoin hareketi",
      "body": "İncelenecek {count} yeni vaka."
    },
    "signupSuspicious": {
      "name": "Şüpheli kayıtlar",
      "title": "Şüpheli kayıt",
      "body": "Yeni bir hesapta uyarı sinyalleri var."
    },
    "signupSurge": {
      "name": "Kayıt artışları",
      "title": "Kayıt artışı",
      "body": "Son bir saatte {count} yeni hesap."
    },
    "economyBigGrant": {
      "name": "Büyük DesCoin vermeleri",
      "title": "Büyük DesCoin verme",
      "body": "Bir yönetici {amount} DesCoin verdi."
    },
    "shop2SetLive": {
      "name": "Mağaza setleri",
      "title": "Mağaza seti yayında",
      "body": "Zamanlanmış bir mağaza seti yayınlandı."
    },
    "premiumPaymentFailed": {
      "name": "Başarısız ödemeler",
      "title": "Ödeme başarısız",
      "body": "Bir Descall+ ödemesi başarısız oldu."
    },
    "premiumRefund": {
      "name": "İadeler",
      "title": "İade",
      "body": "Bir Descall+ ödemesi iade edildi."
    },
    "premiumWebhookFailed": {
      "name": "Ödeme olayları",
      "title": "Ödeme olayı işlenemedi",
      "body": "Ödeme sağlayıcısından gelen bir olay işlenemedi."
    },
    "auditAnomaly": {
      "name": "Olağan dışı yönetici hareketi",
      "title": "Olağan dışı yönetici hareketi",
      "body": "{rule} ({count} işlem)."
    },
    "auditChainBroken": {
      "name": "İşlem kaydı bütünlüğü",
      "title": "İşlem kaydı bütünlüğü",
      "body": "İşlem kaydı zincir kontrolü başarısız oldu."
    },
    "kvkkRequest": {
      "name": "Veri talepleri",
      "title": "Yeni veri talebi",
      "body": "Bir kullanıcı kişisel veri (KVKK) talebinde bulundu."
    },
    "staffChanged": {
      "name": "Erişimim",
      "title": "Yönetici erişimin değişti",
      "body": "Panel bölümlerin güncellendi."
    },
    "staffAdded": {
      "name": "Yönetici rolü",
      "title": "Artık yöneticisin",
      "body": "Yönetici Paneli'ne erişimin var."
    },
    "healthDigest": {
      "name": "Durum raporu (3 saatte bir)",
      "title": "Durum raporu: {state}",
      "body": "Veritabanı {db} · Sunucu {server} · Site {site} · Son 1 saatte {errors} hata · Şu an {online} bağlantı"
    },
    "platformDown": {
      "name": "Kritik kesintiler",
      "title": "Kritik: {part} çalışmıyor",
      "body": "{minutes} dakikadır yanıt vermiyor. Hemen kontrol et."
    },
    "platformRecovered": {
      "name": "Kesinti bitti",
      "title": "{part} yeniden çalışıyor",
      "body": "Yaklaşık {minutes} dakika sonra toparlandı."
    },
    "test": {
      "name": "Test",
      "title": "Test bildirimi",
      "body": "Yönetici bildirimleri bu cihaza ulaşıyor."
    }
  },
  "label": {
    "reason": {
      "harassment": "Taciz",
      "hate_speech": "Nefret söylemi",
      "threats": "Tehdit",
      "spam": "Spam",
      "scam": "Dolandırıcılık",
      "impersonation": "Kimlik taklidi",
      "nsfw": "Uygunsuz içerik",
      "doxxing": "Kişisel bilgi ifşası",
      "self_harm": "Kendine zarar",
      "child_safety": "Çocuk güvenliği",
      "other": "Diğer"
    },
    "node": {
      "pcDown": "PC düğümüne ulaşılamıyor",
      "kvFull": "Key Value dolmak üzere",
      "kvDown": "Key Value yanıt vermiyor",
      "render90": "Render belleği %90 dolu",
      "test": "Test uyarısı",
      "bootstrap": "PC düğüm ayarlarını aldı"
    },
    "token": {
      "new_ip": "Yeni IP adresi",
      "new_country": "Yeni ülke",
      "burst": "Ani istek artışı"
    },
    "rule": {
      "ban_burst": "Kısa sürede çok sayıda yasaklama",
      "timeout_burst": "Kısa sürede çok sayıda susturma",
      "denied_repeat": "Tekrarlanan erişim reddi",
      "economy_burst": "Kısa sürede çok sayıda ekonomi işlemi",
      "sensitive_reads": "Çok sayıda hassas içerik görüntüleme"
    },
    "state": {
      "ok": "her şey sağlıklı",
      "warn": "dikkat gereken bir şey var",
      "down": "bir şey çalışmıyor"
    },
    "db": {
      "ok": "sağlıklı",
      "slow": "yavaş",
      "busy": "yük altında",
      "down": "erişilemiyor"
    },
    "server": {
      "ok": "sağlıklı",
      "busy": "zorlanıyor",
      "down": "bir düğüm kapalı"
    },
    "site": {
      "ok": "açık",
      "slow": "yavaş",
      "down": "açılmıyor"
    },
    "part": {
      "database": "Veritabanı (Supabase)",
      "api": "Sunucu (API)",
      "site": "Site (descall.com)",
      "storage": "Dosya depolama"
    }
  },
  "withMore": "{text} (+{count} daha)",
  "severity": {
    "info": "Bilgi",
    "warning": "Uyarı",
    "critical": "Kritik"
  },
  "ui": {
    "bell": "Yönetici bildirimleri",
    "bellUnread": "Yönetici bildirimleri, {count} okunmamış",
    "inbox": "Gelen kutusu",
    "settings": "Ayarlar",
    "close": "Kapat",
    "empty": "Henüz yönetici bildirimi yok.",
    "loadFailed": "Bildirimler yüklenemedi.",
    "retry": "Tekrar dene",
    "markAll": "Tümünü okundu say",
    "open": "Bölümü aç",
    "memoryOnly": "Kalıcı liste henüz hazır değil: bu liste sunucu yeniden başlayınca sıfırlanır.",
    "prefsTitle": "Bildirimler",
    "prefsHint": "Hangi yönetici olaylarının telefonuna ve panele geleceğini seç. Kritik olaylar sessiz saatlerde de gelir.",
    "notReady": "Bildirim ayarları henüz kaydedilemiyor: veritabanı güncellemesi bekleniyor. Şimdilik varsayılanlar geçerli.",
    "masterPush": "Telefon ve tarayıcı bildirimleri",
    "masterInApp": "Panel içi bildirimler",
    "colPush": "Telefon",
    "colInApp": "Panel",
    "quietTitle": "Sessiz saatler",
    "quietHint": "Bu saatlerde telefona bildirim gönderilmez; kritik olaylar hariç.",
    "quietOn": "Sessiz saatleri kullan",
    "quietStart": "Başlangıç",
    "quietEnd": "Bitiş",
    "save": "Kaydet",
    "saving": "Kaydediliyor",
    "saved": "Kaydedildi",
    "saveFailed": "Kaydedilemedi",
    "test": "Test bildirimi gönder",
    "testSent": "Test bildirimi gönderildi",
    "testFailed": "Test bildirimi gönderilemedi",
    "kindsTitle": "Olaylar",
    "newToast": "Yeni yönetici bildirimi"
  }
};
