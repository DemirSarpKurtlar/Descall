"use strict";

/**
 * Yönetici bildirimleri (lib/adminNotify) server copy in the 7 live languages: push and the
 * in-app list entry, `push.admn.*` in every backend/i18n/<locale>.js (push(lang) below).
 * Same keys and placeholders in every language; the app twin is src/i18n/locales/admn.<locale>.js
 * (lib/adminNotify/rules.selftest.cjs compares both). Codes, counts and fixed labels only, no emoji.
 */

const L = (tr, en, de, es, fr, ptBR, ru) => Object.freeze({ tr, en, de, es, fr, "pt-BR": ptBR, ru });

const KINDS = Object.freeze({
  reportNew: Object.freeze({
    name: L("Yeni raporlar", "New reports", "Neue Meldungen", "Nuevos reportes", "Nouveaux signalements", "Novas denúncias", "Новые жалобы"),
    title: L("Yeni rapor", "New report", "Neue Meldung", "Nuevo reporte", "Nouveau signalement", "Nova denúncia", "Новая жалоба"),
    body: L("Sebep: {reason}.", "Reason: {reason}.", "Grund: {reason}.", "Motivo: {reason}.", "Motif : {reason}.", "Motivo: {reason}.", "Причина: {reason}."),
  }),
  reportUrgent: Object.freeze({
    name: L("Acil raporlar", "Urgent reports", "Dringende Meldungen", "Reportes urgentes", "Signalements urgents", "Denúncias urgentes", "Срочные жалобы"),
    title: L("Acil rapor", "Urgent report", "Dringende Meldung", "Reporte urgente", "Signalement urgent", "Denúncia urgente", "Срочная жалоба"),
    body: L("Sebep: {reason}. Hemen incele.", "Reason: {reason}. Review it now.", "Grund: {reason}. Bitte sofort prüfen.", "Motivo: {reason}. Revísalo ahora.", "Motif : {reason}. À examiner maintenant.", "Motivo: {reason}. Analise agora.", "Причина: {reason}. Проверьте сейчас."),
  }),
  reportHot: Object.freeze({
    name: L("Çok raporlanan hesaplar", "Accounts with many reports", "Häufig gemeldete Konten", "Cuentas con muchos reportes", "Comptes très signalés", "Contas com muitas denúncias", "Аккаунты с множеством жалоб"),
    title: L("Çok raporlanan hesap", "Account with many reports", "Häufig gemeldetes Konto", "Cuenta con muchos reportes", "Compte très signalé", "Conta com muitas denúncias", "Аккаунт с множеством жалоб"),
    body: L("Bir hesabın {count} açık raporu var.", "One account has {count, plural, one {# open report} other {# open reports}}.", "Ein Konto hat {count, plural, one {# offene Meldung} other {# offene Meldungen}}.", "Una cuenta tiene {count, plural, one {# reporte abierto} other {# reportes abiertos}}.", "Un compte a {count, plural, one {# signalement ouvert} other {# signalements ouverts}}.", "Uma conta tem {count, plural, one {# denúncia aberta} other {# denúncias abertas}}.", "Открытых жалоб на один аккаунт: {count}."),
  }),
  queueOverdue: Object.freeze({
    name: L("Geciken rapor kuyruğu", "Overdue report queue", "Überfällige Meldungen", "Cola de reportes atrasada", "File de signalements en retard", "Fila de denúncias atrasada", "Просроченные жалобы"),
    title: L("Raporlar çok bekledi", "Reports waiting too long", "Meldungen warten zu lange", "Reportes esperando demasiado", "Signalements en attente trop longue", "Denúncias esperando demais", "Жалобы ждут слишком долго"),
    body: L("{count} rapor yanıt süresini aştı.", "{count, plural, one {# report is} other {# reports are}} past the response time.", "{count, plural, one {# Meldung hat} other {# Meldungen haben}} die Antwortzeit überschritten.", "{count, plural, one {# reporte superó} other {# reportes superaron}} el tiempo de respuesta.", "{count, plural, one {# signalement a dépassé} other {# signalements ont dépassé}} le délai de réponse.", "{count, plural, one {# denúncia passou} other {# denúncias passaram}} do prazo de resposta.", "Жалоб с превышенным временем ответа: {count}."),
  }),
  appealNew: Object.freeze({
    name: L("Yasak itirazları", "Ban appeals", "Sperreinsprüche", "Apelaciones de baneo", "Recours contre les bannissements", "Recursos de banimento", "Апелляции на блокировку"),
    title: L("Yeni yasak itirazı", "New ban appeal", "Neuer Sperreinspruch", "Nueva apelación de baneo", "Nouveau recours contre un bannissement", "Novo recurso de banimento", "Новая апелляция на блокировку"),
    body: L("Yasaklı bir kullanıcı itiraz gönderdi.", "A banned user sent an appeal.", "Ein gesperrter Nutzer hat Einspruch eingelegt.", "Un usuario baneado envió una apelación.", "Un utilisateur banni a envoyé un recours.", "Um usuário banido enviou um recurso.", "Заблокированный пользователь отправил апелляцию."),
  }),
  flaggedContent: Object.freeze({
    name: L("İşaretlenen mesajlar", "Flagged messages", "Markierte Nachrichten", "Mensajes marcados", "Messages signalés par le filtre", "Mensagens sinalizadas", "Отмеченные сообщения"),
    title: L("İşaretlenen mesaj", "Flagged message", "Markierte Nachricht", "Mensaje marcado", "Message signalé par le filtre", "Mensagem sinalizada", "Отмеченное сообщение"),
    body: L("İçerik filtresi bir mesajı işaretledi.", "The content filter flagged a message.", "Der Inhaltsfilter hat eine Nachricht markiert.", "El filtro de contenido marcó un mensaje.", "Le filtre de contenu a signalé un message.", "O filtro de conteúdo sinalizou uma mensagem.", "Фильтр контента отметил сообщение."),
  }),
  mediaBlockedCsam: Object.freeze({
    name: L("Engellenen çocuk istismarı içeriği", "Blocked child abuse material", "Blockiertes Missbrauchsmaterial mit Kindern", "Material de abuso infantil bloqueado", "Contenu pédocriminel bloqué", "Material de abuso infantil bloqueado", "Заблокированные материалы с насилием над детьми"),
    title: L("Acil: engellenen yükleme", "Urgent: blocked upload", "Dringend: blockierter Upload", "Urgente: subida bloqueada", "Urgent : envoi bloqué", "Urgente: envio bloqueado", "Срочно: загрузка заблокирована"),
    body: L("Otomatik kontrol, reşit olmayanları içerebilecek cinsel bir yüklemeyi engelledi ve karantinaya aldı. Hesap acil incelemede.", "The automatic check blocked and quarantined a sexual upload that may involve minors. The account is waiting for urgent review.", "Die automatische Prüfung hat einen sexuellen Upload, der Minderjährige zeigen könnte, blockiert und in Quarantäne verschoben. Das Konto wartet auf eine dringende Prüfung.", "La revisión automática bloqueó y puso en cuarentena una subida sexual que podría involucrar a menores. La cuenta espera una revisión urgente.", "Le contrôle automatique a bloqué et mis en quarantaine un envoi sexuel pouvant impliquer des mineurs. Le compte attend un examen urgent.", "A verificação automática bloqueou e colocou em quarentena um envio sexual que pode envolver menores. A conta aguarda revisão urgente.", "Автоматическая проверка заблокировала и поместила в карантин сексуальную загрузку, которая может касаться несовершеннолетних. Аккаунт ждёт срочной проверки."),
  }),
  mediaFlagged: Object.freeze({
    name: L("İşaretlenen medya", "Flagged media", "Markierte Medien", "Archivos marcados", "Médias signalés", "Mídias sinalizadas", "Отмеченные файлы"),
    title: L("İşaretlenen medya", "Flagged media", "Markiertes Medium", "Archivo marcado", "Média signalé", "Mídia sinalizada", "Отмеченный файл"),
    body: L("Otomatik kontrol bir görsel veya videoyu işaretledi. Moderasyon masasındaki Medya kuyruğunda bekliyor.", "The automatic check flagged an image or video. It is waiting in the Media queue of the moderation desk.", "Die automatische Prüfung hat ein Bild oder Video markiert. Es wartet in der Medien-Warteschlange der Moderation.", "La revisión automática marcó una imagen o un video. Espera en la cola de Archivos de la mesa de moderación.", "Le contrôle automatique a signalé une image ou une vidéo. Elle attend dans la file Médias du bureau de modération.", "A verificação automática sinalizou uma imagem ou vídeo. Ela aguarda na fila de Mídia da mesa de moderação.", "Автоматическая проверка отметила изображение или видео. Оно ждёт в очереди «Медиа» на столе модерации."),
  }),
  feedbackNew: Object.freeze({
    name: L("Yeni geri bildirimler", "New feedback", "Neues Feedback", "Nuevos comentarios", "Nouveaux retours", "Novos feedbacks", "Новые отзывы"),
    title: L("Yeni geri bildirim", "New feedback", "Neues Feedback", "Nuevos comentarios", "Nouveau retour", "Novo feedback", "Новый отзыв"),
    body: L("Bir kullanıcı yeni geri bildirim gönderdi.", "A user sent new feedback.", "Ein Nutzer hat neues Feedback gesendet.", "Un usuario envió nuevos comentarios.", "Un utilisateur a envoyé un nouveau retour.", "Um usuário enviou um novo feedback.", "Пользователь отправил новый отзыв."),
  }),
  feedbackReply: Object.freeze({
    name: L("Geri bildirim yanıtları", "Feedback replies", "Feedback-Antworten", "Respuestas a comentarios", "Réponses aux retours", "Respostas de feedback", "Ответы в отзывах"),
    title: L("Geri bildirim yanıtı", "Feedback reply", "Antwort auf Feedback", "Respuesta en comentarios", "Réponse à un retour", "Resposta em feedback", "Ответ в отзыве"),
    body: L("Bir kullanıcı geri bildirim konuşmasına yanıt yazdı.", "A user replied in a feedback thread.", "Ein Nutzer hat in einem Feedback-Verlauf geantwortet.", "Un usuario respondió en un hilo de comentarios.", "Un utilisateur a répondu dans une discussion de retour.", "Um usuário respondeu em uma conversa de feedback.", "Пользователь ответил в обсуждении отзыва."),
  }),
  errorSpike: Object.freeze({
    name: L("Hata artışları", "Error spikes", "Fehleranstiege", "Aumentos de errores", "Pics d'erreurs", "Aumentos de erros", "Всплески ошибок"),
    title: L("Hata artışı", "Error spike", "Fehleranstieg", "Aumento de errores", "Pic d'erreurs", "Aumento de erros", "Всплеск ошибок"),
    body: L("Son {minutes} dakikada {count} istemci hatası.", "{count, plural, one {# client error} other {# client errors}} in the last {minutes} minutes.", "{count, plural, one {# Client-Fehler} other {# Client-Fehler}} in den letzten {minutes} Minuten.", "{count, plural, one {# error de cliente} other {# errores de cliente}} en los últimos {minutes} minutos.", "{count, plural, one {# erreur client} other {# erreurs client}} au cours des {minutes} dernières minutes.", "{count, plural, one {# erro de cliente} other {# erros de cliente}} nos últimos {minutes} minutos.", "Ошибок клиента за последние {minutes} мин.: {count}."),
  }),
  errorIssueSpike: Object.freeze({
    name: L("Tekrarlanan hatalar", "Repeating errors", "Wiederholte Fehler", "Errores repetidos", "Erreurs répétées", "Erros repetidos", "Повторяющиеся ошибки"),
    title: L("Bir hata tekrarlanıyor", "One error is repeating", "Ein Fehler wiederholt sich", "Un error se repite", "Une erreur se répète", "Um erro está se repetindo", "Ошибка повторяется"),
    body: L("Aynı hata 10 dakikada {count} kez görüldü.", "The same error occurred {count, plural, one {# time} other {# times}} in 10 minutes.", "Derselbe Fehler trat in 10 Minuten {count, plural, one {# Mal} other {# Mal}} auf.", "El mismo error ocurrió {count, plural, one {# vez} other {# veces}} en 10 minutos.", "La même erreur s'est produite {count, plural, one {# fois} other {# fois}} en 10 minutes.", "O mesmo erro ocorreu {count, plural, one {# vez} other {# vezes}} em 10 minutos.", "Одна и та же ошибка за 10 минут, повторов: {count}."),
  }),
  errorRegression: Object.freeze({
    name: L("Geri dönen hatalar", "Regressions", "Regressionen", "Regresiones", "Régressions", "Regressões", "Регрессии"),
    title: L("Çözülen hata geri döndü", "Resolved error is back", "Behobener Fehler ist zurück", "Volvió un error resuelto", "Une erreur résolue est revenue", "Erro resolvido voltou", "Исправленная ошибка вернулась"),
    body: L("Çözüldü olarak işaretlenen bir sorun yeniden görüldü ({platform}).", "An issue marked resolved appeared again ({platform}).", "Ein als behoben markiertes Problem ist wieder aufgetreten ({platform}).", "Un problema marcado como resuelto apareció de nuevo ({platform}).", "Un problème marqué comme résolu est réapparu ({platform}).", "Um problema marcado como resolvido apareceu de novo ({platform}).", "Проблема, отмеченная как решённая, появилась снова ({platform})."),
  }),
  dbBreakerOpen: Object.freeze({
    name: L("Veritabanı devre kesicisi", "Database breaker", "Datenbank-Schutzschalter", "Cortacircuitos de la base de datos", "Disjoncteur de la base de données", "Disjuntor do banco de dados", "Предохранитель базы данных"),
    title: L("Veritabanı yük altında", "Database under load", "Datenbank unter Last", "Base de datos bajo carga", "Base de données sous charge", "Banco de dados sob carga", "База данных под нагрузкой"),
    body: L("Veritabanı devre kesicisi açıldı. İstekler bekletiliyor.", "The database circuit breaker opened. Requests are being held back.", "Der Datenbank-Schutzschalter hat ausgelöst. Anfragen werden zurückgehalten.", "Se abrió el cortacircuitos de la base de datos. Las solicitudes se están reteniendo.", "Le disjoncteur de la base de données s'est ouvert. Les requêtes sont retenues.", "O disjuntor do banco de dados abriu. As solicitações estão sendo retidas.", "Сработал предохранитель базы данных. Запросы задерживаются."),
  }),
  dbBreakerRecovered: Object.freeze({
    name: L("Veritabanı toparlanması", "Database recovery", "Datenbank-Erholung", "Recuperación de la base de datos", "Rétablissement de la base de données", "Recuperação do banco de dados", "Восстановление базы данных"),
    title: L("Veritabanı toparlandı", "Database recovered", "Datenbank erholt", "Base de datos recuperada", "Base de données rétablie", "Banco de dados recuperado", "База данных восстановлена"),
    body: L("Veritabanı devre kesicisi yeniden kapandı.", "The database circuit breaker closed again.", "Der Datenbank-Schutzschalter ist wieder geschlossen.", "El cortacircuitos de la base de datos se cerró de nuevo.", "Le disjoncteur de la base de données s'est refermé.", "O disjuntor do banco de dados fechou novamente.", "Предохранитель базы данных снова закрыт."),
  }),
  jobFailed: Object.freeze({
    name: L("Başarısız işler", "Failed jobs", "Fehlgeschlagene Jobs", "Tareas fallidas", "Tâches en échec", "Tarefas com falha", "Сбои задач"),
    title: L("Arka plan işi başarısız", "Background job failed", "Hintergrundjob fehlgeschlagen", "Falló una tarea en segundo plano", "Échec d'une tâche de fond", "Tarefa em segundo plano falhou", "Сбой фоновой задачи"),
    body: L("{job} işi başarısız oldu.", "Job {job} failed.", "Job {job} ist fehlgeschlagen.", "La tarea {job} falló.", "La tâche {job} a échoué.", "A tarefa {job} falhou.", "Задача {job} завершилась с ошибкой."),
  }),
  voiceQualityDrop: Object.freeze({
    name: L("Ses kalitesi", "Voice quality", "Sprachqualität", "Calidad de voz", "Qualité vocale", "Qualidade de voz", "Качество голоса"),
    title: L("Ses kalitesi düştü", "Voice quality dropped", "Sprachqualität gesunken", "Bajó la calidad de voz", "Baisse de la qualité vocale", "Qualidade de voz caiu", "Качество голоса снизилось"),
    body: L("Ses bağlantı kalitesi olağan seviyenin altında.", "Voice connection quality is below the usual level.", "Die Qualität der Sprachverbindungen liegt unter dem üblichen Niveau.", "La calidad de las conexiones de voz está por debajo de lo habitual.", "La qualité des connexions vocales est inférieure à la normale.", "A qualidade das conexões de voz está abaixo do normal.", "Качество голосовых соединений ниже обычного."),
  }),
  maintenanceStarted: Object.freeze({
    name: L("Bakım başlangıcı", "Maintenance start", "Wartungsbeginn", "Inicio de mantenimiento", "Début de maintenance", "Início da manutenção", "Начало обслуживания"),
    title: L("Bakım başladı", "Maintenance started", "Wartung gestartet", "Comenzó el mantenimiento", "Maintenance commencée", "Manutenção iniciada", "Обслуживание началось"),
    body: L("Bir bakım penceresi şu an aktif.", "A maintenance window is now active.", "Ein Wartungsfenster ist jetzt aktiv.", "Una ventana de mantenimiento está activa.", "Une fenêtre de maintenance est active.", "Uma janela de manutenção está ativa.", "Окно обслуживания активно."),
  }),
  maintenanceEnded: Object.freeze({
    name: L("Bakım bitişi", "Maintenance end", "Wartungsende", "Fin de mantenimiento", "Fin de maintenance", "Fim da manutenção", "Конец обслуживания"),
    title: L("Bakım bitti", "Maintenance ended", "Wartung beendet", "Terminó el mantenimiento", "Maintenance terminée", "Manutenção encerrada", "Обслуживание завершено"),
    body: L("Bakım penceresi sona erdi.", "The maintenance window is over.", "Das Wartungsfenster ist vorbei.", "La ventana de mantenimiento terminó.", "La fenêtre de maintenance est terminée.", "A janela de manutenção terminou.", "Окно обслуживания закончилось."),
  }),
  nodesAlert: Object.freeze({
    name: L("Sunucu Ağı", "Server network", "Servernetz", "Red de servidores", "Réseau de serveurs", "Rede de servidores", "Сеть серверов"),
    title: L("Sunucu Ağı uyarısı", "Server network alert", "Servernetz-Warnung", "Alerta de red de servidores", "Alerte du réseau de serveurs", "Alerta da rede de servidores", "Предупреждение сети серверов"),
    body: L("{node}.", "{node}.", "{node}.", "{node}.", "{node}.", "{node}.", "{node}."),
  }),
  perfRegression: Object.freeze({
    name: L("Performans", "Performance", "Leistung", "Rendimiento", "Performance", "Desempenho", "Производительность"),
    title: L("Performans gerilemesi", "Performance regression", "Leistungsrückgang", "Regresión de rendimiento", "Régression de performance", "Regressão de desempenho", "Снижение производительности"),
    body: L("{platform} üzerinde {metric} %{pct} kötüleşti.", "{metric} on {platform} got {pct}% worse.", "{metric} auf {platform} ist um {pct} % schlechter geworden.", "{metric} en {platform} empeoró un {pct} %.", "{metric} sur {platform} s'est dégradé de {pct} %.", "{metric} em {platform} piorou {pct}%.", "{metric} на {platform} ухудшилась на {pct}%."),
  }),
  rateLimitStorm: Object.freeze({
    name: L("Hız sınırı fırtınası", "Rate limit storm", "Ratenlimit-Sturm", "Tormenta de límites de velocidad", "Tempête de limitations", "Tempestade de limite de taxa", "Шторм ограничений"),
    title: L("Hız sınırı fırtınası", "Rate limit storm", "Ratenlimit-Sturm", "Tormenta de límites de velocidad", "Tempête de limitations", "Tempestade de limite de taxa", "Шторм ограничений"),
    body: L("10 dakikada {count} istek hız sınırına takıldı.", "{count, plural, one {# request was} other {# requests were}} rate-limited in 10 minutes.", "{count, plural, one {# Anfrage wurde} other {# Anfragen wurden}} in 10 Minuten begrenzt.", "{count, plural, one {# solicitud fue limitada} other {# solicitudes fueron limitadas}} en 10 minutos.", "{count, plural, one {# requête a été limitée} other {# requêtes ont été limitées}} en 10 minutes.", "{count, plural, one {# solicitação foi limitada} other {# solicitações foram limitadas}} em 10 minutos.", "Запросов ограничено за 10 минут: {count}."),
  }),
  stepUpFailures: Object.freeze({
    name: L("Başarısız yönetici doğrulaması", "Failed admin verification", "Fehlgeschlagene Admin-Bestätigung", "Verificación de admin fallida", "Échecs de vérification admin", "Verificação de admin com falha", "Неудачные подтверждения администратора"),
    title: L("Yanlış yönetici kodları", "Wrong admin codes", "Falsche Admin-Codes", "Códigos de admin incorrectos", "Codes admin incorrects", "Códigos de admin errados", "Неверные коды администратора"),
    body: L("Bir yönetici için 15 dakikada {count} yanlış doğrulama kodu girildi.", "{count, plural, one {# wrong verification code} other {# wrong verification codes}} for one admin in 15 minutes.", "{count, plural, one {# falscher Bestätigungscode} other {# falsche Bestätigungscodes}} für einen Admin in 15 Minuten.", "{count, plural, one {# código de verificación incorrecto} other {# códigos de verificación incorrectos}} de un admin en 15 minutos.", "{count, plural, one {# code de vérification incorrect} other {# codes de vérification incorrects}} pour un admin en 15 minutes.", "{count, plural, one {# código de verificação errado} other {# códigos de verificação errados}} de um admin em 15 minutos.", "Неверных кодов подтверждения для одного администратора за 15 минут: {count}."),
  }),
  tokenAlert: Object.freeze({
    name: L("Admin Token", "Admin token", "Admin-Token", "Token de admin", "Jeton admin", "Token de admin", "Токен администратора"),
    title: L("Admin Token uyarısı", "Admin token alert", "Admin-Token-Warnung", "Alerta de token de admin", "Alerte de jeton admin", "Alerta de token de admin", "Предупреждение о токене администратора"),
    body: L("Yönetici anahtarı uyarısı: {token}.", "Admin token: {token}.", "Admin-Token: {token}.", "Token de admin: {token}.", "Jeton admin : {token}.", "Token de admin: {token}.", "Токен администратора: {token}."),
  }),
  accessBanSpike: Object.freeze({
    name: L("Erişim yasağı denemeleri", "Access ban hits", "Zugriffssperren-Treffer", "Bloqueos de acceso", "Blocages d'accès", "Bloqueios de acesso", "Срабатывания запретов доступа"),
    title: L("Erişim yasağı denemeleri arttı", "Access ban hits rising", "Mehr Zugriffssperren-Treffer", "Más bloqueos de acceso", "Hausse des blocages d'accès", "Aumento de bloqueios de acesso", "Больше срабатываний запретов доступа"),
    body: L("Erişim yasakları 10 dakikada {count} denemeyi engelledi.", "Access bans blocked {count, plural, one {# attempt} other {# attempts}} in 10 minutes.", "Zugriffssperren haben in 10 Minuten {count, plural, one {# Versuch} other {# Versuche}} blockiert.", "Las prohibiciones de acceso bloquearon {count, plural, one {# intento} other {# intentos}} en 10 minutos.", "Les interdictions d'accès ont bloqué {count, plural, one {# tentative} other {# tentatives}} en 10 minutes.", "As proibições de acesso bloquearam {count, plural, one {# tentativa} other {# tentativas}} em 10 minutos.", "Попыток, заблокированных запретами доступа за 10 минут: {count}."),
  }),
  antibotAlert: Object.freeze({
    name: L("Şüpheli davranışlar", "Suspicious activity", "Verdächtige Aktivität", "Actividad sospechosa", "Activité suspecte", "Atividade suspeita", "Подозрительная активность"),
    title: L("Şüpheli DesCoin hareketi", "Suspicious DesCoin activity", "Verdächtige DesCoin-Aktivität", "Actividad sospechosa de DesCoin", "Activité DesCoin suspecte", "Atividade suspeita de DesCoin", "Подозрительная активность DesCoin"),
    body: L("İncelenecek {count} yeni vaka.", "{count, plural, one {# new case} other {# new cases}} to review.", "{count, plural, one {# neuer Fall} other {# neue Fälle}} zu prüfen.", "{count, plural, one {# caso nuevo} other {# casos nuevos}} por revisar.", "{count, plural, one {# nouveau cas} other {# nouveaux cas}} à examiner.", "{count, plural, one {# caso novo} other {# casos novos}} para analisar.", "Новых случаев для проверки: {count}."),
  }),
  signupSuspicious: Object.freeze({
    name: L("Şüpheli kayıtlar", "Suspicious sign-ups", "Verdächtige Registrierungen", "Registros sospechosos", "Inscriptions suspectes", "Cadastros suspeitos", "Подозрительные регистрации"),
    title: L("Şüpheli kayıt", "Suspicious sign-up", "Verdächtige Registrierung", "Registro sospechoso", "Inscription suspecte", "Cadastro suspeito", "Подозрительная регистрация"),
    body: L("Yeni bir hesapta uyarı sinyalleri var.", "A new account shows warning signals.", "Ein neues Konto zeigt Warnsignale.", "Una cuenta nueva muestra señales de alerta.", "Un nouveau compte présente des signaux d'alerte.", "Uma conta nova mostra sinais de alerta.", "Новый аккаунт показывает тревожные признаки."),
  }),
  signupSurge: Object.freeze({
    name: L("Kayıt artışları", "Sign-up surges", "Registrierungsanstiege", "Aumentos de registros", "Hausses des inscriptions", "Aumentos de cadastros", "Всплески регистраций"),
    title: L("Kayıt artışı", "Sign-up surge", "Registrierungsanstieg", "Aumento de registros", "Hausse des inscriptions", "Aumento de cadastros", "Всплеск регистраций"),
    body: L("Son bir saatte {count} yeni hesap.", "{count, plural, one {# new account} other {# new accounts}} in the last hour.", "{count, plural, one {# neues Konto} other {# neue Konten}} in der letzten Stunde.", "{count, plural, one {# cuenta nueva} other {# cuentas nuevas}} en la última hora.", "{count, plural, one {# nouveau compte} other {# nouveaux comptes}} au cours de la dernière heure.", "{count, plural, one {# conta nova} other {# contas novas}} na última hora.", "Новых аккаунтов за последний час: {count}."),
  }),
  economyBigGrant: Object.freeze({
    name: L("Büyük DesCoin vermeleri", "Large grants", "Große Vergaben", "Grandes entregas", "Gros dons", "Grandes concessões", "Крупные выдачи"),
    title: L("Büyük DesCoin verme", "Large DesCoin grant", "Große DesCoin-Vergabe", "Gran entrega de DesCoin", "Gros don de DesCoin", "Grande concessão de DesCoin", "Крупная выдача DesCoin"),
    body: L("Bir yönetici {amount} DesCoin verdi.", "An admin granted {amount} DesCoin.", "Ein Admin hat {amount} DesCoin vergeben.", "Un admin entregó {amount} DesCoin.", "Un admin a donné {amount} DesCoin.", "Um admin concedeu {amount} DesCoin.", "Администратор выдал {amount} DesCoin."),
  }),
  shop2SetLive: Object.freeze({
    name: L("Mağaza setleri", "Shop sets", "Shop-Sets", "Sets de la tienda", "Sets de boutique", "Conjuntos da loja", "Наборы магазина"),
    title: L("Mağaza seti yayında", "Shop set is live", "Shop-Set ist live", "Set de la tienda publicado", "Set de boutique en ligne", "Conjunto da loja publicado", "Набор магазина опубликован"),
    body: L("Zamanlanmış bir mağaza seti yayınlandı.", "A scheduled shop set was published.", "Ein geplantes Shop-Set wurde veröffentlicht.", "Se publicó un set programado de la tienda.", "Un set de boutique programmé a été publié.", "Um conjunto agendado da loja foi publicado.", "Запланированный набор магазина опубликован."),
  }),
  premiumPaymentFailed: Object.freeze({
    name: L("Başarısız ödemeler", "Failed payments", "Fehlgeschlagene Zahlungen", "Pagos fallidos", "Paiements échoués", "Pagamentos com falha", "Неудачные платежи"),
    title: L("Ödeme başarısız", "Payment failed", "Zahlung fehlgeschlagen", "Pago fallido", "Paiement échoué", "Pagamento falhou", "Платёж не прошёл"),
    body: L("Bir Descall+ ödemesi başarısız oldu.", "A Descall+ payment failed.", "Eine Descall+-Zahlung ist fehlgeschlagen.", "Falló un pago de Descall+.", "Un paiement Descall+ a échoué.", "Um pagamento do Descall+ falhou.", "Платёж Descall+ не прошёл."),
  }),
  premiumRefund: Object.freeze({
    name: L("İadeler", "Refunds", "Rückerstattungen", "Reembolsos", "Remboursements", "Reembolsos", "Возвраты"),
    title: L("İade", "Refund", "Rückerstattung", "Reembolso", "Remboursement", "Reembolso", "Возврат"),
    body: L("Bir Descall+ ödemesi iade edildi.", "A Descall+ payment was refunded.", "Eine Descall+-Zahlung wurde erstattet.", "Se reembolsó un pago de Descall+.", "Un paiement Descall+ a été remboursé.", "Um pagamento do Descall+ foi reembolsado.", "Платёж Descall+ возвращён."),
  }),
  premiumWebhookFailed: Object.freeze({
    name: L("Ödeme olayları", "Payment events", "Zahlungsereignisse", "Eventos de pago", "Événements de paiement", "Eventos de pagamento", "События оплаты"),
    title: L("Ödeme olayı işlenemedi", "Payment event failed", "Zahlungsereignis fehlgeschlagen", "Error en evento de pago", "Échec d'un événement de paiement", "Falha em evento de pagamento", "Сбой события оплаты"),
    body: L("Ödeme sağlayıcısından gelen bir olay işlenemedi.", "A payment provider event could not be processed.", "Ein Ereignis des Zahlungsanbieters konnte nicht verarbeitet werden.", "No se pudo procesar un evento del proveedor de pagos.", "Un événement du prestataire de paiement n'a pas pu être traité.", "Um evento do provedor de pagamento não pôde ser processado.", "Не удалось обработать событие платёжного провайдера."),
  }),
  auditAnomaly: Object.freeze({
    name: L("Olağan dışı yönetici hareketi", "Unusual admin activity", "Ungewöhnliche Admin-Aktivität", "Actividad de admin inusual", "Activité admin inhabituelle", "Atividade de admin incomum", "Необычная активность администратора"),
    title: L("Olağan dışı yönetici hareketi", "Unusual admin activity", "Ungewöhnliche Admin-Aktivität", "Actividad de admin inusual", "Activité admin inhabituelle", "Atividade de admin incomum", "Необычная активность администратора"),
    body: L("{rule} ({count} işlem).", "{rule} ({count, plural, one {# action} other {# actions}}).", "{rule} ({count, plural, one {# Aktion} other {# Aktionen}}).", "{rule} ({count, plural, one {# acción} other {# acciones}}).", "{rule} ({count, plural, one {# action} other {# actions}}).", "{rule} ({count, plural, one {# ação} other {# ações}}).", "{rule} (действий: {count})."),
  }),
  auditChainBroken: Object.freeze({
    name: L("İşlem kaydı bütünlüğü", "Audit log integrity", "Integrität des Aktionsprotokolls", "Integridad del registro de acciones", "Intégrité du journal des actions", "Integridade do registro de ações", "Целостность журнала действий"),
    title: L("İşlem kaydı bütünlüğü", "Audit log integrity", "Integrität des Aktionsprotokolls", "Integridad del registro de acciones", "Intégrité du journal des actions", "Integridade do registro de ações", "Целостность журнала действий"),
    body: L("İşlem kaydı zincir kontrolü başarısız oldu.", "The audit log chain check failed.", "Die Kettenprüfung des Aktionsprotokolls ist fehlgeschlagen.", "Falló la verificación de la cadena del registro de acciones.", "La vérification de la chaîne du journal des actions a échoué.", "A verificação da cadeia do registro de ações falhou.", "Проверка цепочки журнала действий не пройдена."),
  }),
  kvkkRequest: Object.freeze({
    name: L("Veri talepleri", "Data requests", "Datenanfragen", "Solicitudes de datos", "Demandes de données", "Solicitações de dados", "Запросы данных"),
    title: L("Yeni veri talebi", "New data request", "Neue Datenanfrage", "Nueva solicitud de datos", "Nouvelle demande de données", "Nova solicitação de dados", "Новый запрос данных"),
    body: L("Bir kullanıcı kişisel veri (KVKK) talebinde bulundu.", "A user filed a personal data (KVKK) request.", "Ein Nutzer hat eine Anfrage zu personenbezogenen Daten (KVKK) gestellt.", "Un usuario presentó una solicitud de datos personales (KVKK).", "Un utilisateur a déposé une demande sur ses données personnelles (KVKK).", "Um usuário fez uma solicitação de dados pessoais (KVKK).", "Пользователь подал запрос о персональных данных (KVKK)."),
  }),
  staffChanged: Object.freeze({
    name: L("Erişimim", "My access", "Mein Zugriff", "Mi acceso", "Mon accès", "Meu acesso", "Мой доступ"),
    title: L("Yönetici erişimin değişti", "Your admin access changed", "Dein Admin-Zugriff wurde geändert", "Tu acceso de admin cambió", "Ton accès admin a changé", "Seu acesso de admin mudou", "Ваш доступ администратора изменён"),
    body: L("Panel bölümlerin güncellendi.", "Your panel sections were updated.", "Deine Panel-Bereiche wurden aktualisiert.", "Se actualizaron tus secciones del panel.", "Tes sections du panneau ont été mises à jour.", "Suas seções do painel foram atualizadas.", "Ваши разделы панели обновлены."),
  }),
  staffAdded: Object.freeze({
    name: L("Yönetici rolü", "Admin role", "Admin-Rolle", "Rol de admin", "Rôle admin", "Função de admin", "Роль администратора"),
    title: L("Artık yöneticisin", "You are now an admin", "Du bist jetzt Admin", "Ahora eres admin", "Tu es maintenant admin", "Agora você é admin", "Теперь вы администратор"),
    body: L("Yönetici Paneli'ne erişimin var.", "You have access to the admin panel.", "Du hast Zugriff auf das Admin-Panel.", "Tienes acceso al panel de administración.", "Tu as accès au panneau d'administration.", "Você tem acesso ao painel de administração.", "У вас есть доступ к панели администратора."),
  }),
  healthDigest: Object.freeze({
    name: L("Durum raporu (3 saatte bir)", "Status report (every 3 hours)", "Statusbericht (alle 3 Stunden)", "Informe de estado (cada 3 horas)", "Rapport d'état (toutes les 3 heures)", "Relatório de status (a cada 3 horas)", "Отчёт о состоянии (каждые 3 часа)"),
    title: L("Durum raporu: {state}", "Status report: {state}", "Statusbericht: {state}", "Informe de estado: {state}", "Rapport d'état : {state}", "Relatório de status: {state}", "Отчёт о состоянии: {state}"),
    body: L("Veritabanı {db} · Sunucu {server} · Site {site} · Son 1 saatte {errors} hata · Şu an {online} bağlantı", "Database {db} · Server {server} · Site {site} · {errors, plural, one {# error} other {# errors}} in the last hour · {online, plural, one {# connection} other {# connections}} now", "Datenbank {db} · Server {server} · Website {site} · {errors, plural, one {# Fehler} other {# Fehler}} in der letzten Stunde · {online, plural, one {# Verbindung} other {# Verbindungen}} jetzt", "Base de datos {db} · Servidor {server} · Sitio {site} · {errors, plural, one {# error} other {# errores}} en la última hora · {online, plural, one {# conexión} other {# conexiones}} ahora", "Base de données {db} · Serveur {server} · Site {site} · {errors, plural, one {# erreur} other {# erreurs}} dans la dernière heure · {online, plural, one {# connexion} other {# connexions}} maintenant", "Banco de dados {db} · Servidor {server} · Site {site} · {errors, plural, one {# erro} other {# erros}} na última hora · {online, plural, one {# conexão} other {# conexões}} agora", "База данных {db} · Сервер {server} · Сайт {site} · Ошибок за последний час: {errors} · Подключений сейчас: {online}"),
  }),
  platformDown: Object.freeze({
    name: L("Kritik kesintiler", "Critical outages", "Kritische Ausfälle", "Caídas críticas", "Pannes critiques", "Quedas críticas", "Критические сбои"),
    title: L("Kritik: {part} çalışmıyor", "Critical: {part} is down", "Kritisch: {part} ist ausgefallen", "Crítico: {part} está caído", "Critique : {part} est en panne", "Crítico: {part} está fora do ar", "Критично: {part} не работает"),
    body: L("{minutes} dakikadır yanıt vermiyor. Hemen kontrol et.", "Not responding for {minutes, plural, one {# minute} other {# minutes}}. Check it now.", "Seit {minutes, plural, one {# Minute} other {# Minuten}} keine Antwort. Bitte sofort prüfen.", "Sin respuesta desde hace {minutes, plural, one {# minuto} other {# minutos}}. Revísalo ahora.", "Aucune réponse depuis {minutes, plural, one {# minute} other {# minutes}}. À vérifier maintenant.", "Sem resposta há {minutes, plural, one {# minuto} other {# minutos}}. Verifique agora.", "Нет ответа уже {minutes} мин. Проверьте сейчас."),
  }),
  platformRecovered: Object.freeze({
    name: L("Kesinti bitti", "Outage over", "Ausfall behoben", "Caída resuelta", "Panne terminée", "Queda resolvida", "Сбой устранён"),
    title: L("{part} yeniden çalışıyor", "{part} is back", "{part} läuft wieder", "{part} vuelve a funcionar", "{part} fonctionne à nouveau", "{part} voltou a funcionar", "{part} снова работает"),
    body: L("Yaklaşık {minutes} dakika sonra toparlandı.", "Recovered after about {minutes, plural, one {# minute} other {# minutes}}.", "Nach etwa {minutes, plural, one {# Minute} other {# Minuten}} wieder da.", "Se recuperó tras unos {minutes, plural, one {# minuto} other {# minutos}}.", "Rétabli après environ {minutes, plural, one {# minute} other {# minutes}}.", "Recuperado após cerca de {minutes, plural, one {# minuto} other {# minutos}}.", "Восстановлено примерно через {minutes} мин."),
  }),
  test: Object.freeze({
    name: L("Test", "Test", "Test", "Prueba", "Test", "Teste", "Тест"),
    title: L("Test bildirimi", "Test notification", "Testbenachrichtigung", "Notificación de prueba", "Notification de test", "Notificação de teste", "Тестовое уведомление"),
    body: L("Yönetici bildirimleri bu cihaza ulaşıyor.", "Admin notifications reach this device.", "Admin-Benachrichtigungen erreichen dieses Gerät.", "Las notificaciones de admin llegan a este dispositivo.", "Les notifications admin arrivent sur cet appareil.", "As notificações de admin chegam a este dispositivo.", "Уведомления администратора приходят на это устройство."),
  }),
});

const LABELS = Object.freeze({
  reason: Object.freeze({
    harassment: L("Taciz", "Harassment", "Belästigung", "Acoso", "Harcèlement", "Assédio", "Домогательства"),
    hate_speech: L("Nefret söylemi", "Hate speech", "Hassrede", "Discurso de odio", "Discours haineux", "Discurso de ódio", "Язык вражды"),
    threats: L("Tehdit", "Threats", "Drohungen", "Amenazas", "Menaces", "Ameaças", "Угрозы"),
    spam: L("Spam", "Spam", "Spam", "Spam", "Spam", "Spam", "Спам"),
    scam: L("Dolandırıcılık", "Scam", "Betrug", "Estafa", "Arnaque", "Golpe", "Мошенничество"),
    impersonation: L("Kimlik taklidi", "Impersonation", "Identitätsmissbrauch", "Suplantación de identidad", "Usurpation d'identité", "Falsificação de identidade", "Выдача себя за другого"),
    nsfw: L("Uygunsuz içerik", "Explicit content", "Anstößige Inhalte", "Contenido explícito", "Contenu explicite", "Conteúdo explícito", "Откровенный контент"),
    doxxing: L("Kişisel bilgi ifşası", "Doxxing", "Doxxing", "Doxxing", "Divulgation d'informations personnelles", "Exposição de dados pessoais", "Раскрытие личных данных"),
    self_harm: L("Kendine zarar", "Self-harm", "Selbstverletzung", "Autolesión", "Automutilation", "Automutilação", "Самоповреждение"),
    child_safety: L("Çocuk güvenliği", "Child safety", "Kinderschutz", "Seguridad infantil", "Sécurité des enfants", "Segurança infantil", "Безопасность детей"),
    other: L("Diğer", "Other", "Sonstiges", "Otro", "Autre", "Outro", "Другое"),
  }),
  node: Object.freeze({
    pcDown: L("PC düğümüne ulaşılamıyor", "The PC node is down", "Der PC-Knoten ist ausgefallen", "El nodo PC está caído", "Le nœud PC est hors ligne", "O nó PC caiu", "Узел ПК недоступен"),
    kvFull: L("Key Value dolmak üzere", "Key Value is almost full", "Key Value ist fast voll", "Key Value está casi lleno", "Key Value est presque plein", "Key Value está quase cheio", "Key Value почти заполнен"),
    kvDown: L("Key Value yanıt vermiyor", "Key Value is unreachable", "Key Value ist nicht erreichbar", "Key Value no responde", "Key Value est injoignable", "Key Value está inacessível", "Key Value недоступен"),
    render90: L("Render belleği %90 dolu", "Render memory is at 90%", "Render-Speicher bei 90 %", "La memoria de Render está al 90 %", "La mémoire Render est à 90 %", "A memória do Render está em 90%", "Память Render заполнена на 90%"),
    test: L("Test uyarısı", "Test alert", "Testwarnung", "Alerta de prueba", "Alerte de test", "Alerta de teste", "Тестовое предупреждение"),
    bootstrap: L("PC düğüm ayarlarını aldı", "The PC fetched its node settings", "Der PC hat seine Knoteneinstellungen abgerufen", "El PC obtuvo su configuración de nodo", "Le PC a récupéré ses réglages de nœud", "O PC obteve as configurações do nó", "ПК получил настройки узла"),
  }),
  token: Object.freeze({
    new_ip: L("Yeni IP adresi", "New IP address", "Neue IP-Adresse", "Nueva dirección IP", "Nouvelle adresse IP", "Novo endereço IP", "Новый IP-адрес"),
    new_country: L("Yeni ülke", "New country", "Neues Land", "Nuevo país", "Nouveau pays", "Novo país", "Новая страна"),
    burst: L("Ani istek artışı", "Request burst", "Plötzlich viele Anfragen", "Ráfaga de solicitudes", "Pic de requêtes", "Pico de solicitações", "Всплеск запросов"),
  }),
  rule: Object.freeze({
    ban_burst: L("Kısa sürede çok sayıda yasaklama", "Many bans in a short time", "Viele Sperren in kurzer Zeit", "Muchos baneos en poco tiempo", "Beaucoup de bannissements en peu de temps", "Muitos banimentos em pouco tempo", "Много блокировок за короткое время"),
    timeout_burst: L("Kısa sürede çok sayıda susturma", "Many timeouts in a short time", "Viele Timeouts in kurzer Zeit", "Muchos silenciamientos en poco tiempo", "Beaucoup de mises en sourdine en peu de temps", "Muitos silenciamentos em pouco tempo", "Много ограничений за короткое время"),
    denied_repeat: L("Tekrarlanan erişim reddi", "Repeated access denials", "Wiederholte Zugriffsverweigerungen", "Accesos denegados repetidos", "Refus d'accès répétés", "Acessos negados repetidos", "Повторные отказы в доступе"),
    economy_burst: L("Kısa sürede çok sayıda ekonomi işlemi", "Many economy actions in a short time", "Viele Wirtschaftsaktionen in kurzer Zeit", "Muchas acciones de economía en poco tiempo", "Beaucoup d'actions économiques en peu de temps", "Muitas ações de economia em pouco tempo", "Много экономических действий за короткое время"),
    sensitive_reads: L("Çok sayıda hassas içerik görüntüleme", "Many sensitive reads", "Viele Zugriffe auf sensible Inhalte", "Muchas lecturas sensibles", "Nombreuses consultations sensibles", "Muitas leituras sensíveis", "Много просмотров конфиденциальных данных"),
  }),
  state: Object.freeze({
    ok: L("her şey sağlıklı", "all healthy", "alles in Ordnung", "todo en orden", "tout va bien", "tudo certo", "всё в порядке"),
    warn: L("dikkat gereken bir şey var", "something needs attention", "etwas braucht Aufmerksamkeit", "algo requiere atención", "un point demande votre attention", "algo precisa de atenção", "что-то требует внимания"),
    down: L("bir şey çalışmıyor", "something is down", "etwas ist ausgefallen", "algo está caído", "quelque chose est en panne", "algo está fora do ar", "что-то не работает"),
  }),
  db: Object.freeze({
    ok: L("sağlıklı", "healthy", "in Ordnung", "bien", "opérationnelle", "saudável", "в порядке"),
    slow: L("yavaş", "slow", "langsam", "lenta", "lente", "lento", "медленная"),
    busy: L("yük altında", "under load", "unter Last", "bajo carga", "sous charge", "sob carga", "под нагрузкой"),
    down: L("erişilemiyor", "unreachable", "nicht erreichbar", "inaccesible", "injoignable", "inacessível", "недоступна"),
  }),
  server: Object.freeze({
    ok: L("sağlıklı", "healthy", "in Ordnung", "bien", "opérationnel", "saudável", "в порядке"),
    busy: L("zorlanıyor", "struggling", "überlastet", "con dificultades", "en difficulté", "com dificuldades", "перегружен"),
    down: L("bir düğüm kapalı", "a node is down", "ein Knoten ist ausgefallen", "un nodo está caído", "un nœud est hors ligne", "um nó caiu", "узел недоступен"),
  }),
  site: Object.freeze({
    ok: L("açık", "up", "erreichbar", "en línea", "en ligne", "no ar", "доступен"),
    slow: L("yavaş", "slow", "langsam", "lento", "lent", "lento", "медленный"),
    down: L("açılmıyor", "down", "nicht erreichbar", "caído", "hors ligne", "fora do ar", "недоступен"),
  }),
  part: Object.freeze({
    database: L("Veritabanı (Supabase)", "Database (Supabase)", "Datenbank (Supabase)", "Base de datos (Supabase)", "Base de données (Supabase)", "Banco de dados (Supabase)", "База данных (Supabase)"),
    api: L("Sunucu (API)", "Server (API)", "Server (API)", "Servidor (API)", "Serveur (API)", "Servidor (API)", "Сервер (API)"),
    site: L("Site (descall.com)", "Site (descall.com)", "Website (descall.com)", "Sitio (descall.com)", "Site (descall.com)", "Site (descall.com)", "Сайт (descall.com)"),
    storage: L("Dosya depolama", "File storage", "Dateispeicher", "Almacenamiento de archivos", "Stockage des fichiers", "Armazenamento de arquivos", "Хранилище файлов"),
  }),
});

const WITH_MORE = L("{text} (+{count} daha)", "{text} (+{count} more)", "{text} (+{count} weitere)", "{text} (+{count} más)", "{text} (+{count} de plus)", "{text} (+{count} a mais)", "{text} (+{count} ещё)");

/** The `push.admn` block of one locale catalog. */
function push(lang) {
  const pick = (l) => l[lang] ?? l.en;
  const out = { withMore: pick(WITH_MORE), label: {} };
  for (const [kind, c] of Object.entries(KINDS)) out[kind] = { title: pick(c.title), body: pick(c.body) };
  for (const [name, codes] of Object.entries(LABELS)) {
    out.label[name] = {};
    for (const [code, l] of Object.entries(codes)) out.label[name][code] = pick(l);
  }
  return out;
}

module.exports = { KINDS, LABELS, WITH_MORE, push };
