-- 60 more special badges (owner pick 18 Dec 2026, "birebir": drafts in
-- /mnt/project-files/descall-report/rozetler/, art in frontend/src/components/badges/specialBadgeArt.jsx):
--   #42-#71  earned automatically (rules in frontend/backend/lib/autoBadges/rules.js). Two are hidden
--            ("???" until earned): gecekusu (voice at 03:33 Istanbul) and gizligecit (in-app secret).
--   #72-#101 given only by hand from the admin panel.
-- All 60 are grant_mode 'admin_only', so a promo code can never carry them; admins can still give any
-- of them by hand. Yılın Oyuncusu has one holder at a time (max_holders 1).
--
-- Additive and idempotent: 60 catalog rows, 30 rule switches (every one OFF, like 20261205_auto_badges.sql),
-- and three read-only functions the rules use:
--   auto_badge_voice_sessions(user)       every voice session (DM call, group call seat with 2+ people,
--                                         server voice) in Istanbul wall-clock time, rows capped at 12 h
--   auto_badge_metric(metric, min, user)  user_id + value for everyone (or one person) at or over min
--   auto_badge_progress(user)             { metric: value } for the badge vault ("18/25")
-- Nothing is granted by this file. Service role only.

-- 1) Catalog.
INSERT INTO public.special_badges (id, no, name, tier, description, grant_mode, max_holders) VALUES
  ('cenedusuk', 42, 'Çene Düşük', 'nadir', 'Toplam 1.000 mesaj gönderenler.', 'admin_only', NULL),
  ('klavyecanavari', 43, 'Klavye Canavarı', 'epik', 'Toplam 10.000 mesaj gönderenler.', 'admin_only', NULL),
  ('seslinotcu', 44, 'Sesli Notçu', 'nadir', '25 sesli mesaj gönderenler.', 'admin_only', NULL),
  ('durtmeustasi', 45, 'Dürtme Ustası', 'nadir', '50 kez dürtenler.', 'admin_only', NULL),
  ('emojiyagmuru', 46, 'Emoji Yağmuru', 'nadir', '500 tepki bırakanlar.', 'admin_only', NULL),
  ('kamuoyu', 47, 'Kamuoyu', 'nadir', '5 anket açanlar.', 'admin_only', NULL),
  ('mikrofonisindi', 48, 'Mikrofon Isındı', 'nadir', 'Toplam 10 saat sesli sohbet edenler.', 'admin_only', NULL),
  ('maratoncu', 49, 'Maratoncu', 'epik', 'Tek seferde 5 saat kesintisiz arama yapanlar.', 'admin_only', NULL),
  ('ekranyildizi', 50, 'Ekran Yıldızı', 'nadir', 'Toplam 10 saat ekran paylaşanlar.', 'admin_only', NULL),
  ('kalabalikmasa', 51, 'Kalabalık Masa', 'nadir', '5 ya da daha kalabalık bir grup aramasına katılanlar.', 'admin_only', NULL),
  ('sabahkusu', 52, 'Sabah Kuşu', 'nadir', 'Sabah 06:00 ile 07:00 arası sesli sohbette olanlar.', 'admin_only', NULL),
  ('sosyalkelebek', 53, 'Sosyal Kelebek', 'nadir', '25 arkadaşı olanlar.', 'admin_only', NULL),
  ('mahallemuhtari', 54, 'Mahallenin Muhtarı', 'epik', '100 arkadaşı olanlar.', 'admin_only', NULL),
  ('cetelideri', 55, 'Çete Lideri', 'nadir', '3 grup kuranlar.', 'admin_only', NULL),
  ('kalesahibi', 56, 'Kale Sahibi', 'epik', 'Kurduğu sunucu 25 üyeye ulaşanlar.', 'admin_only', NULL),
  ('gezgin', 57, 'Gezgin', 'nadir', '10 sunucuya üye olanlar.', 'admin_only', NULL),
  ('kivilcim', 58, 'Kıvılcım', 'nadir', 'Bir arkadaşıyla 7 günlük seri yapanlar.', 'admin_only', NULL),
  ('kapiacan', 59, 'Kapı Açan', 'nadir', '3 arkadaşını davet edenler.', 'admin_only', NULL),
  ('stilikonu', 60, 'Stil İkonu', 'nadir', 'Aynı anda 5 mağaza ürünü kuşananlar.', 'admin_only', NULL),
  ('koleksiyoncu', 61, 'Koleksiyoncu', 'epik', '25 mağaza ürününe sahip olanlar.', 'admin_only', NULL),
  ('hediyepaketi', 62, 'Hediye Paketi', 'nadir', '3 hediye gönderenler.', 'admin_only', NULL),
  ('kasadolu', 63, 'Kasa Dolu', 'epik', 'Toplam 10.000 Descoin kazananlar.', 'admin_only', NULL),
  ('populer', 64, 'Popüler', 'epik', 'Profili 100 farklı kişi tarafından görüntülenenler.', 'admin_only', NULL),
  ('hikayeci', 65, 'Hikâyeci', 'nadir', '10 hikâye paylaşanlar.', 'admin_only', NULL),
  ('gundem', 66, 'Gündem', 'epik', 'Bir hikâyesi 50 kişiye ulaşanlar.', 'admin_only', NULL),
  ('mudavim', 67, 'Müdavim', 'nadir', '30 farklı gün aktif olanlar.', 'admin_only', NULL),
  ('gorevavcisi', 68, 'Görev Avcısı', 'nadir', '50 günlük görev tamamlayanlar.', 'admin_only', NULL),
  ('kalkan', 69, 'Kalkan', 'nadir', 'Passkey ya da 2 adımlı doğrulamayı açanlar.', 'admin_only', NULL),
  ('gecekusu', 70, 'Gece Kuşu', 'epik', 'Gizli rozet.', 'admin_only', NULL),
  ('gizligecit', 71, 'Gizli Geçit', 'efsanevi', 'Gizli rozet.', 'admin_only', NULL),
  ('altinkalp', 72, 'Altın Kalp', 'efsanevi', 'Toplulukta herkese yardım edenler.', 'admin_only', NULL),
  ('yilinoyuncusu', 73, 'Yılın Oyuncusu', 'tekil', 'Yılın en öne çıkan oyuncusu. Aynı anda tek kişide olur.', 'admin_only', 1),
  ('ayinyildizi', 74, 'Ayın Yıldızı', 'epik', 'O ayın öne çıkan kullanıcısı.', 'admin_only', NULL),
  ('bilgikupu', 75, 'Bilgi Küpü', 'epik', 'Descall bilgi yarışmasını kazananlar.', 'admin_only', NULL),
  ('fanart', 76, 'Fan Art', 'nadir', 'Descall için çizim yapanlar.', 'admin_only', NULL),
  ('yayinci', 77, 'Yayıncı', 'epik', 'Yayınında Descall''ı kullanan ya da tanıtanlar.', 'admin_only', NULL),
  ('kampuselcisi', 78, 'Kampüs Elçisi', 'epik', 'Okulunda Descall''ı tanıtanlar.', 'admin_only', NULL),
  ('rehber', 79, 'Rehber', 'nadir', 'Yeni gelenlere gönüllü yardım edenler.', 'admin_only', NULL),
  ('bekci', 80, 'Bekçi', 'nadir', 'Spam ve dolandırıcılığı yakalayıp bildirenler.', 'admin_only', NULL),
  ('testflightpilotu', 81, 'TestFlight Pilotu', 'nadir', 'iOS TestFlight sürümlerini test edenler.', 'admin_only', NULL),
  ('devkanali', 82, 'Dev Kanalı', 'nadir', 'Masaüstü Dev sürümünü kullanıp geri bildirim verenler.', 'admin_only', NULL),
  ('memelordu', 83, 'Meme Lordu', 'nadir', 'En iyi caps ve meme sahibi.', 'admin_only', NULL),
  ('sunucumimari', 84, 'Sunucu Mimarı', 'epik', 'En güzel tasarlanmış sunucunun sahibi.', 'admin_only', NULL),
  ('topluluklideri', 85, 'Topluluk Lideri', 'epik', 'Büyük bir topluluk sunucusunu yönetenler.', 'admin_only', NULL),
  ('espor', 86, 'E-Spor', 'epik', 'Descall e-spor takımının oyuncuları.', 'admin_only', NULL),
  ('kaptan', 87, 'Kaptan', 'efsanevi', 'E-spor takım kaptanı.', 'admin_only', NULL),
  ('hackathon', 88, 'Hackathon', 'epik', 'Descall hackathon''una katılanlar.', 'admin_only', NULL),
  ('kahraman', 89, 'Kahraman', 'efsanevi', 'Zor bir anda birine gerçekten yardım edenler.', 'admin_only', NULL),
  ('sponsor', 90, 'Sponsor', 'epik', 'Bir Descall etkinliğine sponsor olanlar.', 'admin_only', NULL),
  ('basin', 91, 'Basın', 'epik', 'Descall hakkında haber ve içerik yazanlar.', 'admin_only', NULL),
  ('sakaci', 92, 'Şakacı', 'nadir', '1 Nisan etkinliğinin yıldızı.', 'admin_only', NULL),
  ('hazineavcisi', 93, 'Hazine Avcısı', 'epik', 'Gizli hazine avı etkinliğini çözenler.', 'admin_only', NULL),
  ('dj', 94, 'DJ', 'nadir', 'Sesli kanalda müzik etkinliği yapanlar.', 'admin_only', NULL),
  ('sahne', 95, 'Sahne', 'nadir', 'Canlı etkinlikte sahneye çıkanlar.', 'admin_only', NULL),
  ('vip', 96, 'VIP', 'efsanevi', 'Özel davetliler.', 'admin_only', NULL),
  ('kanka', 97, 'Kanka', 'efsanevi', 'Kurucunun kankaları.', 'admin_only', NULL),
  ('arastirmaci', 98, 'Araştırmacı', 'nadir', 'Kullanıcı görüşmesine ya da anketine katılanlar.', 'admin_only', NULL),
  ('rozettasarimcisi', 99, 'Rozet Tasarımcısı', 'efsanevi', 'Tasarladığı rozet uygulamaya girenler.', 'admin_only', NULL),
  ('muzisyen', 100, 'Müzisyen', 'epik', 'Descall için ses ve müzik yapanlar.', 'admin_only', NULL),
  ('ayinsunucusu', 101, 'Ayın Sunucusu', 'epik', 'O ayın en iyi sunucusunun sahibi.', 'admin_only', NULL)
ON CONFLICT (id) DO UPDATE SET
  no = EXCLUDED.no, name = EXCLUDED.name, tier = EXCLUDED.tier, description = EXCLUDED.description,
  grant_mode = EXCLUDED.grant_mode, max_holders = EXCLUDED.max_holders;

-- 2) One switch per automatic badge, every one OFF.
INSERT INTO public.auto_badge_rules (badge_id, enabled)
SELECT id, false FROM public.special_badges
 WHERE id IN ('cenedusuk', 'klavyecanavari', 'seslinotcu', 'durtmeustasi', 'emojiyagmuru', 'kamuoyu', 'mikrofonisindi', 'maratoncu', 'ekranyildizi', 'kalabalikmasa', 'sabahkusu', 'sosyalkelebek', 'mahallemuhtari', 'cetelideri', 'kalesahibi', 'gezgin', 'kivilcim', 'kapiacan', 'stilikonu', 'koleksiyoncu', 'hediyepaketi', 'kasadolu', 'populer', 'hikayeci', 'gundem', 'mudavim', 'gorevavcisi', 'kalkan', 'gecekusu', 'gizligecit')
ON CONFLICT (badge_id) DO NOTHING;

-- 3) Voice sessions in Istanbul wall-clock time (timestamp without time zone), seconds capped at 12 h.
CREATE OR REPLACE FUNCTION public.auto_badge_voice_sessions(p_user_id uuid DEFAULT NULL)
RETURNS TABLE (user_id uuid, s timestamp, e timestamp, seconds integer)
LANGUAGE plpgsql
STABLE
SET search_path = public, pg_temp
AS $$
#variable_conflict use_column
BEGIN
  RETURN QUERY
  WITH raw AS (
    -- DM calls: started_at / ended_at are UTC without a zone; both people count.
    SELECT x.u, x.st, x.en
      FROM (
        SELECT c.caller_id AS u, c.started_at AS st,
               coalesce(c.ended_at, c.started_at + make_interval(secs => c.duration_seconds)) AS en
          FROM public.dm_calls c
         WHERE c.status = 'completed' AND c.duration_seconds > 0 AND c.started_at IS NOT NULL
        UNION ALL
        SELECT c.callee_id, c.started_at,
               coalesce(c.ended_at, c.started_at + make_interval(secs => c.duration_seconds))
          FROM public.dm_calls c
         WHERE c.status = 'completed' AND c.duration_seconds > 0 AND c.started_at IS NOT NULL
      ) x
     WHERE (p_user_id IS NULL OR x.u = p_user_id)
    UNION ALL
    -- Group call seats of calls that had 2+ people.
    SELECT p.user_id, p.joined_at, p.left_at
      FROM public.group_call_participants p
      JOIN public.group_calls g ON g.id = p.call_id AND g.participant_count >= 2
     WHERE p.joined_at IS NOT NULL AND p.left_at > p.joined_at
       AND (p_user_id IS NULL OR p.user_id = p_user_id)
    UNION ALL
    -- Server voice (timestamptz).
    SELECT v.user_id, v.joined_at AT TIME ZONE 'UTC', v.left_at AT TIME ZONE 'UTC'
      FROM public.server_voice_sessions v
     WHERE v.joined_at IS NOT NULL AND v.left_at > v.joined_at
       AND (p_user_id IS NULL OR v.user_id = p_user_id)
  )
  SELECT r.u,
         (r.st AT TIME ZONE 'UTC') AT TIME ZONE 'Europe/Istanbul',
         (least(r.en, r.st + interval '12 hours') AT TIME ZONE 'UTC') AT TIME ZONE 'Europe/Istanbul',
         least(43200, greatest(0, extract(epoch FROM (r.en - r.st))))::integer
    FROM raw r
   WHERE r.u IS NOT NULL AND r.en >= r.st;
END;
$$;

-- Does [s, e] (Istanbul wall clock) touch [day + p_from, day + p_to) on any day?
CREATE OR REPLACE FUNCTION public.auto_badge_touches(p_s timestamp, p_e timestamp, p_from interval, p_to interval)
RETURNS boolean
LANGUAGE sql
IMMUTABLE
AS $$
  SELECT EXISTS (
    SELECT 1 FROM generate_series(date_trunc('day', p_s), p_e, interval '1 day') d
     WHERE p_s < d + p_to AND p_e >= d + p_from
  );
$$;

-- 4) One number per person for each metric. p_min filters (counters use the badge threshold).
CREATE OR REPLACE FUNCTION public.auto_badge_metric(p_metric text, p_min numeric DEFAULT 1, p_user_id uuid DEFAULT NULL)
RETURNS TABLE (user_id uuid, value numeric)
LANGUAGE plpgsql
STABLE
SET search_path = public, pg_temp
AS $$
#variable_conflict use_column
BEGIN
  IF p_metric = 'messages' THEN
    RETURN QUERY SELECT m.u, count(*)::numeric FROM (
      SELECT d.from_user_id AS u FROM public.dm_messages d
       WHERE (d.media_type IS NULL OR d.media_type NOT IN ('poke', 'poll_end')) AND (p_user_id IS NULL OR d.from_user_id = p_user_id)
      UNION ALL
      SELECT g.sender_id FROM public.group_messages g
       WHERE coalesce(g.message_type, 'text') = 'text' AND (g.media_type IS NULL OR g.media_type <> 'poll_end')
         AND (p_user_id IS NULL OR g.sender_id = p_user_id)
      UNION ALL
      SELECT sm.sender_id FROM public.server_messages sm
       WHERE coalesce(sm.message_type, 'text') = 'text' AND (p_user_id IS NULL OR sm.sender_id = p_user_id)
    ) m WHERE m.u IS NOT NULL GROUP BY m.u HAVING count(*) >= p_min;
  ELSIF p_metric = 'voice_notes' THEN
    RETURN QUERY SELECT m.u, count(*)::numeric FROM (
      SELECT d.from_user_id AS u FROM public.dm_messages d WHERE d.media_type = 'voice' AND (p_user_id IS NULL OR d.from_user_id = p_user_id)
      UNION ALL SELECT g.sender_id FROM public.group_messages g WHERE g.media_type = 'voice' AND (p_user_id IS NULL OR g.sender_id = p_user_id)
      UNION ALL SELECT sm.sender_id FROM public.server_messages sm WHERE sm.media_type = 'voice' AND (p_user_id IS NULL OR sm.sender_id = p_user_id)
    ) m WHERE m.u IS NOT NULL GROUP BY m.u HAVING count(*) >= p_min;
  ELSIF p_metric = 'pokes' THEN
    RETURN QUERY SELECT d.from_user_id, count(*)::numeric FROM public.dm_messages d
      WHERE d.media_type = 'poke' AND (p_user_id IS NULL OR d.from_user_id = p_user_id)
      GROUP BY d.from_user_id HAVING count(*) >= p_min;
  ELSIF p_metric = 'reactions' THEN
    RETURN QUERY SELECT r.user_id, count(*)::numeric FROM public.reactions r
      WHERE r.user_id IS NOT NULL AND (p_user_id IS NULL OR r.user_id = p_user_id)
      GROUP BY r.user_id HAVING count(*) >= p_min;
  ELSIF p_metric = 'polls' THEN
    RETURN QUERY SELECT p.creator_id, count(*)::numeric FROM public.polls p
      WHERE p.creator_id IS NOT NULL AND (p_user_id IS NULL OR p.creator_id = p_user_id)
      GROUP BY p.creator_id HAVING count(*) >= p_min;
  ELSIF p_metric = 'voice_seconds' THEN
    RETURN QUERY SELECT v.user_id, sum(v.seconds)::numeric FROM public.auto_badge_voice_sessions(p_user_id) v
      GROUP BY v.user_id HAVING sum(v.seconds) >= p_min;
  ELSIF p_metric = 'longest_call' THEN
    RETURN QUERY SELECT v.user_id, max(v.seconds)::numeric FROM public.auto_badge_voice_sessions(p_user_id) v
      GROUP BY v.user_id HAVING max(v.seconds) >= p_min;
  ELSIF p_metric = 'voice_morning' THEN
    RETURN QUERY SELECT v.user_id, count(*)::numeric FROM public.auto_badge_voice_sessions(p_user_id) v
      WHERE public.auto_badge_touches(v.s, v.e, interval '6 hours', interval '7 hours')
      GROUP BY v.user_id HAVING count(*) >= p_min;
  ELSIF p_metric = 'voice_0333' THEN
    RETURN QUERY SELECT v.user_id, count(*)::numeric FROM public.auto_badge_voice_sessions(p_user_id) v
      WHERE public.auto_badge_touches(v.s, v.e, interval '3 hours 33 minutes', interval '3 hours 34 minutes')
      GROUP BY v.user_id HAVING count(*) >= p_min;
  ELSIF p_metric = 'screen_seconds' THEN
    RETURN QUERY SELECT x.user_id, round(sum(least(43200, extract(epoch FROM (x.ended_at - x.started_at)))))::numeric
      FROM public.screen_share_sessions x
      WHERE x.user_id IS NOT NULL AND x.ended_at > x.started_at AND (p_user_id IS NULL OR x.user_id = p_user_id)
      GROUP BY x.user_id HAVING sum(least(43200, extract(epoch FROM (x.ended_at - x.started_at)))) >= p_min;
  ELSIF p_metric = 'big_call' THEN
    RETURN QUERY SELECT p.user_id, count(DISTINCT p.call_id)::numeric
      FROM public.group_call_participants p JOIN public.group_calls g ON g.id = p.call_id AND g.participant_count >= 5
      WHERE (p_user_id IS NULL OR p.user_id = p_user_id)
      GROUP BY p.user_id HAVING count(DISTINCT p.call_id) >= p_min;
  ELSIF p_metric = 'friends' THEN
    RETURN QUERY SELECT f.u, count(DISTINCT f.o)::numeric FROM (
      SELECT a.user_id AS u, a.friend_id AS o FROM public.friendships a WHERE a.status = 'accepted'
      UNION ALL SELECT a.friend_id, a.user_id FROM public.friendships a WHERE a.status = 'accepted'
    ) f WHERE f.u IS NOT NULL AND f.o IS NOT NULL AND f.u <> f.o AND (p_user_id IS NULL OR f.u = p_user_id)
      GROUP BY f.u HAVING count(DISTINCT f.o) >= p_min;
  ELSIF p_metric = 'groups_created' THEN
    RETURN QUERY SELECT g.created_by, count(*)::numeric FROM public.groups g
      WHERE g.created_by IS NOT NULL AND (p_user_id IS NULL OR g.created_by = p_user_id)
      GROUP BY g.created_by HAVING count(*) >= p_min;
  ELSIF p_metric = 'own_server_members' THEN
    RETURN QUERY SELECT s.owner_id, max(c.n)::numeric FROM public.servers s
      JOIN LATERAL (SELECT count(*) AS n FROM public.server_members m WHERE m.server_id = s.id) c ON true
      WHERE s.owner_id IS NOT NULL AND (p_user_id IS NULL OR s.owner_id = p_user_id)
      GROUP BY s.owner_id HAVING max(c.n) >= p_min;
  ELSIF p_metric = 'servers_joined' THEN
    RETURN QUERY SELECT m.user_id, count(*)::numeric FROM public.server_members m
      WHERE (p_user_id IS NULL OR m.user_id = p_user_id)
      GROUP BY m.user_id HAVING count(*) >= p_min;
  ELSIF p_metric = 'best_streak' THEN
    RETURN QUERY SELECT b.u, max(b.best)::numeric FROM (
      SELECT st.user_a AS u, st.best FROM public.shared_streaks st
      UNION ALL SELECT st.user_b, st.best FROM public.shared_streaks st
    ) b WHERE b.u IS NOT NULL AND (p_user_id IS NULL OR b.u = p_user_id)
      GROUP BY b.u HAVING max(b.best) >= p_min;
  ELSIF p_metric = 'paid_invites' THEN
    RETURN QUERY SELECT r.inviter_id, count(*)::numeric FROM public.referral_rewards r
      WHERE r.status = 'paid' AND r.revoked_at IS NULL AND (p_user_id IS NULL OR r.inviter_id = p_user_id)
      GROUP BY r.inviter_id HAVING count(*) >= p_min;
  ELSIF p_metric = 'equipped_items' THEN
    RETURN QUERY SELECT u.id, x.n::numeric FROM public.users u
      CROSS JOIN LATERAL (SELECT num_nonnulls(
        nullif(u.equipped_avatar_frame_id::text, ''), nullif(u.equipped_banner_id::text, ''), nullif(u.equipped_background_id::text, ''),
        nullif(u.equipped_theme_id::text, ''), nullif(u.equipped_title_id::text, ''), nullif(u.equipped_name_effect_id::text, ''),
        nullif(u.equipped_avatar_effect_id::text, ''), nullif(u.equipped_chat_bubble_id::text, ''), nullif(u.equipped_presence_flare_id::text, ''),
        nullif(u.equipped_profile_aura_id::text, ''), nullif(u.equipped_sound_pack_id::text, ''), nullif(u.equipped_typing_flare_id::text, ''),
        nullif(u.equipped_reaction_burst_id::text, ''), nullif(u.equipped_call_overlay_id::text, ''), nullif(u.equipped_country_id::text, ''),
        nullif(u.equipped_profile_color_id::text, ''), nullif(u.equipped_voice_tile_id::text, ''), nullif(u.equipped_join_sound_id::text, '')) AS n) x
      WHERE u.deleted_at IS NULL AND (p_user_id IS NULL OR u.id = p_user_id) AND x.n >= p_min;
  ELSIF p_metric = 'owned_items' THEN
    RETURN QUERY SELECT i.user_id, count(*)::numeric FROM public.user_inventory i
      WHERE (p_user_id IS NULL OR i.user_id = p_user_id)
      GROUP BY i.user_id HAVING count(*) >= p_min;
  ELSIF p_metric = 'gifts_sent' THEN
    RETURN QUERY SELECT g.from_user, count(*)::numeric FROM public.shop2_gifts g
      WHERE g.recalled_at IS NULL AND g.delivered_at IS NOT NULL AND (p_user_id IS NULL OR g.from_user = p_user_id)
      GROUP BY g.from_user HAVING count(*) >= p_min;
  ELSIF p_metric = 'descoin_earned' THEN
    RETURN QUERY SELECT l.user_id, sum(l.amount)::numeric FROM public.descoin_ledger l
      WHERE l.amount > 0 AND l.reason NOT IN ('shop_refund', 'admin_grant') AND (p_user_id IS NULL OR l.user_id = p_user_id)
      GROUP BY l.user_id HAVING sum(l.amount) >= p_min;
  ELSIF p_metric = 'profile_viewers' THEN
    RETURN QUERY SELECT v.profile_id, count(DISTINCT v.viewer_key)::numeric FROM public.profile_views v
      WHERE (p_user_id IS NULL OR v.profile_id = p_user_id)
      GROUP BY v.profile_id HAVING count(DISTINCT v.viewer_key) >= p_min;
  ELSIF p_metric = 'stories' THEN
    RETURN QUERY SELECT st.user_id, count(*)::numeric FROM public.stories st
      WHERE (p_user_id IS NULL OR st.user_id = p_user_id)
      GROUP BY st.user_id HAVING count(*) >= p_min;
  ELSIF p_metric = 'story_reach' THEN
    RETURN QUERY SELECT r.u, max(r.n)::numeric FROM (
      SELECT st.user_id AS u, count(DISTINCT sv.viewer_id) AS n
        FROM public.stories st JOIN public.story_views sv ON sv.story_id = st.id AND sv.viewer_id <> st.user_id
       WHERE (p_user_id IS NULL OR st.user_id = p_user_id)
       GROUP BY st.id, st.user_id
    ) r GROUP BY r.u HAVING max(r.n) >= p_min;
  ELSIF p_metric = 'active_days' THEN
    RETURN QUERY SELECT a.user_id, count(*)::numeric FROM public.user_active_days a
      WHERE (p_user_id IS NULL OR a.user_id = p_user_id)
      GROUP BY a.user_id HAVING count(*) >= p_min;
  ELSIF p_metric = 'daily_tasks' THEN
    RETURN QUERY SELECT t.user_id, count(*)::numeric FROM public.daily_tasks t
      WHERE t.done_at IS NOT NULL AND (p_user_id IS NULL OR t.user_id = p_user_id)
      GROUP BY t.user_id HAVING count(*) >= p_min;
  ELSIF p_metric = 'secured' THEN
    RETURN QUERY SELECT u.id, 1::numeric FROM public.users u
      WHERE u.deleted_at IS NULL AND (p_user_id IS NULL OR u.id = p_user_id) AND 1 >= p_min
        AND (u.totp_enabled_at IS NOT NULL
             OR EXISTS (SELECT 1 FROM public.passkey_credentials k WHERE k.user_id = u.id AND k.suspended_at IS NULL));
  END IF;
  RETURN;
END;
$$;

-- 5) Vault progress: every counter metric for one person (0 when there is nothing yet).
CREATE OR REPLACE FUNCTION public.auto_badge_progress(p_user_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SET search_path = public, pg_temp
AS $$
#variable_conflict use_column
DECLARE
  v_metric text;
  v_out jsonb := '{}'::jsonb;
  v_value numeric;
BEGIN
  IF p_user_id IS NULL THEN RETURN v_out; END IF;
  FOREACH v_metric IN ARRAY ARRAY['messages', 'voice_notes', 'pokes', 'reactions', 'polls', 'voice_seconds',
    'longest_call', 'screen_seconds', 'friends', 'groups_created', 'own_server_members', 'servers_joined',
    'best_streak', 'paid_invites', 'equipped_items', 'owned_items', 'gifts_sent', 'descoin_earned',
    'profile_viewers', 'stories', 'story_reach', 'active_days', 'daily_tasks'] LOOP
    BEGIN
      SELECT m.value INTO v_value FROM public.auto_badge_metric(v_metric, 0, p_user_id) m LIMIT 1;
      v_out := v_out || jsonb_build_object(v_metric, coalesce(v_value, 0));
    EXCEPTION WHEN undefined_table OR undefined_column THEN
      v_out := v_out || jsonb_build_object(v_metric, 0);
    END;
    v_value := NULL;
  END LOOP;
  RETURN v_out;
END;
$$;

REVOKE ALL ON FUNCTION public.auto_badge_voice_sessions(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.auto_badge_touches(timestamp, timestamp, interval, interval) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.auto_badge_metric(text, numeric, uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.auto_badge_progress(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.auto_badge_voice_sessions(uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.auto_badge_touches(timestamp, timestamp, interval, interval) TO service_role;
GRANT EXECUTE ON FUNCTION public.auto_badge_metric(text, numeric, uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.auto_badge_progress(uuid) TO service_role;
