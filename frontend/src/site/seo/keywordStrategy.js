/**
 * Descall SEO keyword strategy, maps search demand → target pages.
 * Used for planning, internal linking, and seo-validate checks.
 * Do NOT stuff these into page body copy.
 */

/** @typedef {'informational'|'commercial'|'transactional'|'navigational'} Intent */
/** @typedef {'TOF'|'MOF'|'BOF'} Funnel */
/** @typedef {'P0'|'P1'|'P2'|'P3'} Priority */

/**
 * @type {Array<{
 *   keyword: string,
 *   intent: Intent,
 *   targetPath: string,
 *   priority: Priority,
 *   funnel: Funnel,
 *   commercialIntent: 'high'|'medium'|'low',
 *   cluster: string,
 * }>}
 */
export const KEYWORD_STRATEGY = [
  // High-intent core
  { keyword: "discord alternative", intent: "commercial", targetPath: "/discord-alternative", priority: "P0", funnel: "BOF", commercialIntent: "high", cluster: "pillar" },
  { keyword: "discord alternatives", intent: "commercial", targetPath: "/alternatives", priority: "P0", funnel: "MOF", commercialIntent: "high", cluster: "pillar" },
  { keyword: "best discord alternative", intent: "commercial", targetPath: "/discord-alternative", priority: "P0", funnel: "BOF", commercialIntent: "high", cluster: "pillar" },
  { keyword: "discord replacement", intent: "commercial", targetPath: "/discord-replacement", priority: "P1", funnel: "BOF", commercialIntent: "high", cluster: "pillar" },
  { keyword: "alternative to discord", intent: "commercial", targetPath: "/discord-alternative", priority: "P0", funnel: "BOF", commercialIntent: "high", cluster: "pillar" },
  { keyword: "best alternative to discord", intent: "commercial", targetPath: "/discord-alternative", priority: "P0", funnel: "BOF", commercialIntent: "high", cluster: "pillar" },
  { keyword: "free discord alternative", intent: "commercial", targetPath: "/discord-alternative", priority: "P0", funnel: "BOF", commercialIntent: "high", cluster: "pillar" },
  { keyword: "discord alternative app", intent: "commercial", targetPath: "/download", priority: "P1", funnel: "BOF", commercialIntent: "high", cluster: "product" },
  { keyword: "discord alternative platform", intent: "commercial", targetPath: "/discord-alternative", priority: "P1", funnel: "MOF", commercialIntent: "high", cluster: "pillar" },

  // Gaming
  { keyword: "discord alternative for gamers", intent: "commercial", targetPath: "/best-discord-alternative-for-gamers", priority: "P0", funnel: "BOF", commercialIntent: "high", cluster: "gaming" },
  { keyword: "discord alternative for gaming", intent: "commercial", targetPath: "/best-discord-alternative-for-gamers", priority: "P1", funnel: "BOF", commercialIntent: "high", cluster: "gaming" },
  { keyword: "gaming community platform", intent: "informational", targetPath: "/discord-alternative-for-communities", priority: "P2", funnel: "MOF", commercialIntent: "medium", cluster: "communities" },
  { keyword: "gaming chat alternative", intent: "commercial", targetPath: "/best-discord-alternative-for-gamers", priority: "P1", funnel: "MOF", commercialIntent: "high", cluster: "gaming" },
  { keyword: "voice chat alternative to discord", intent: "commercial", targetPath: "/discord-alternative-for-voice-chat", priority: "P1", funnel: "BOF", commercialIntent: "high", cluster: "voice" },
  { keyword: "gaming community app", intent: "commercial", targetPath: "/best-discord-alternative-for-gamers", priority: "P2", funnel: "MOF", commercialIntent: "medium", cluster: "gaming" },

  // Communities / friends
  { keyword: "discord alternative for communities", intent: "commercial", targetPath: "/discord-alternative-for-communities", priority: "P1", funnel: "BOF", commercialIntent: "high", cluster: "communities" },
  { keyword: "community chat platform", intent: "informational", targetPath: "/discord-alternative-for-communities", priority: "P2", funnel: "MOF", commercialIntent: "medium", cluster: "communities" },
  { keyword: "community communication platform", intent: "informational", targetPath: "/discord-alternative-for-communities", priority: "P2", funnel: "TOF", commercialIntent: "medium", cluster: "communities" },
  { keyword: "private community platform", intent: "commercial", targetPath: "/discord-alternative-for-friends", priority: "P2", funnel: "MOF", commercialIntent: "medium", cluster: "friends" },
  { keyword: "online community platform", intent: "informational", targetPath: "/discord-alternative-for-communities", priority: "P2", funnel: "TOF", commercialIntent: "medium", cluster: "communities" },
  { keyword: "community voice chat", intent: "commercial", targetPath: "/discord-alternative-for-voice-chat", priority: "P2", funnel: "MOF", commercialIntent: "medium", cluster: "voice" },
  { keyword: "discord alternative for friends", intent: "commercial", targetPath: "/discord-alternative-for-friends", priority: "P1", funnel: "BOF", commercialIntent: "high", cluster: "friends" },
  { keyword: "group chat alternative to discord", intent: "commercial", targetPath: "/discord-alternative-for-friends", priority: "P2", funnel: "MOF", commercialIntent: "high", cluster: "friends" },

  // Feature-based
  { keyword: "discord alternative for voice chat", intent: "commercial", targetPath: "/discord-alternative-for-voice-chat", priority: "P1", funnel: "BOF", commercialIntent: "high", cluster: "voice" },
  { keyword: "discord alternative with screen share", intent: "commercial", targetPath: "/features", priority: "P2", funnel: "MOF", commercialIntent: "high", cluster: "features" },
  { keyword: "free voice chat app for gamers", intent: "commercial", targetPath: "/discord-alternative-for-voice-chat", priority: "P2", funnel: "MOF", commercialIntent: "high", cluster: "voice" },
  { keyword: "screen share voice chat app", intent: "commercial", targetPath: "/features", priority: "P2", funnel: "MOF", commercialIntent: "medium", cluster: "features" },

  // Comparison / competitors
  { keyword: "discord vs descall", intent: "commercial", targetPath: "/compare/discord", priority: "P0", funnel: "BOF", commercialIntent: "high", cluster: "compare" },
  { keyword: "descall vs discord", intent: "commercial", targetPath: "/compare/discord", priority: "P0", funnel: "BOF", commercialIntent: "high", cluster: "compare" },
  { keyword: "discord alternative comparison", intent: "informational", targetPath: "/alternatives", priority: "P1", funnel: "MOF", commercialIntent: "medium", cluster: "compare" },
  { keyword: "discord competitors", intent: "informational", targetPath: "/blog/discord-competitors", priority: "P1", funnel: "MOF", commercialIntent: "medium", cluster: "compare" },
  { keyword: "discord competitors 2026", intent: "informational", targetPath: "/blog/discord-competitors", priority: "P1", funnel: "MOF", commercialIntent: "medium", cluster: "compare" },
  { keyword: "best discord competitors", intent: "commercial", targetPath: "/alternatives", priority: "P1", funnel: "MOF", commercialIntent: "high", cluster: "compare" },
  { keyword: "apps like discord", intent: "commercial", targetPath: "/apps-like-discord", priority: "P0", funnel: "MOF", commercialIntent: "high", cluster: "compare" },
  { keyword: "websites like discord", intent: "commercial", targetPath: "/apps-like-discord", priority: "P1", funnel: "MOF", commercialIntent: "high", cluster: "compare" },
  { keyword: "platforms like discord", intent: "commercial", targetPath: "/apps-like-discord", priority: "P1", funnel: "MOF", commercialIntent: "high", cluster: "compare" },

  // Long-tail / migration
  { keyword: "how to switch from discord", intent: "informational", targetPath: "/blog/leave-nitro-keep-voice-chat", priority: "P1", funnel: "MOF", commercialIntent: "medium", cluster: "migration" },
  { keyword: "leave discord nitro", intent: "informational", targetPath: "/blog/leave-nitro-keep-voice-chat", priority: "P2", funnel: "MOF", commercialIntent: "medium", cluster: "migration" },
  { keyword: "best discord alternatives 2026", intent: "informational", targetPath: "/blog/best-discord-alternatives-2026", priority: "P1", funnel: "MOF", commercialIntent: "medium", cluster: "blog" },
  { keyword: "discord alternatifi", intent: "commercial", targetPath: "/tr/discord-alternatifi", priority: "P0", funnel: "BOF", commercialIntent: "high", cluster: "i18n" },
  { keyword: "discord alternatifleri", intent: "commercial", targetPath: "/tr/discord-alternatifleri", priority: "P1", funnel: "MOF", commercialIntent: "high", cluster: "i18n" },
  { keyword: "discord muadili", intent: "commercial", targetPath: "/tr/discord-alternatifi", priority: "P1", funnel: "MOF", commercialIntent: "high", cluster: "i18n" },
  { keyword: "discord benzeri uygulamalar", intent: "commercial", targetPath: "/tr/discord-yerine-ne-kullanilir", priority: "P1", funnel: "MOF", commercialIntent: "medium", cluster: "i18n" },
  { keyword: "discord açıldı mı", intent: "informational", targetPath: "/tr/discord-acildi-mi", priority: "P0", funnel: "TOF", commercialIntent: "low", cluster: "i18n" },
  { keyword: "discord yerine ne kullanılır", intent: "informational", targetPath: "/tr/discord-yerine-ne-kullanilir", priority: "P1", funnel: "MOF", commercialIntent: "medium", cluster: "i18n" },
  { keyword: "sesli sohbet uygulaması", intent: "commercial", targetPath: "/tr/sesli-sohbet-uygulamasi", priority: "P1", funnel: "MOF", commercialIntent: "medium", cluster: "i18n" },
  { keyword: "oyuncu sohbet uygulaması", intent: "commercial", targetPath: "/tr/oyuncu-sohbet-uygulamasi", priority: "P1", funnel: "MOF", commercialIntent: "medium", cluster: "i18n" },
  { keyword: "türk sohbet uygulaması", intent: "commercial", targetPath: "/tr/turk-sohbet-uygulamasi", priority: "P1", funnel: "BOF", commercialIntent: "high", cluster: "i18n" },
  // Search Console queries of Dec 2026 (titles and descriptions in seo/trMeta.js).
  { keyword: "yerli discord", intent: "commercial", targetPath: "/tr/discord-alternatifi", priority: "P0", funnel: "BOF", commercialIntent: "high", cluster: "i18n" },
  { keyword: "türk yapımı discord alternatifi", intent: "commercial", targetPath: "/tr/discord-alternatifi", priority: "P1", funnel: "BOF", commercialIntent: "high", cluster: "i18n" },
  { keyword: "türk discord uygulaması", intent: "commercial", targetPath: "/tr/turk-sohbet-uygulamasi", priority: "P0", funnel: "BOF", commercialIntent: "high", cluster: "i18n" },
  { keyword: "türk yapımı discord", intent: "commercial", targetPath: "/tr/turk-sohbet-uygulamasi", priority: "P1", funnel: "BOF", commercialIntent: "high", cluster: "i18n" },
  { keyword: "discord türkiye açıldı mı", intent: "informational", targetPath: "/tr/discord-acildi-mi", priority: "P1", funnel: "TOF", commercialIntent: "low", cluster: "i18n" },
  // Turkish keyword gaps of 13 Nov 2026 (docs/seo/keyword-map-tr.md, seo/trLandingsNov13.js).
  { keyword: "arkadaşlarla sesli sohbet uygulaması", intent: "commercial", targetPath: "/tr/sesli-sohbet-uygulamasi", priority: "P1", funnel: "MOF", commercialIntent: "high", cluster: "i18n" },
  { keyword: "sesli sohbet programı", intent: "commercial", targetPath: "/tr/sesli-sohbet-programi", priority: "P1", funnel: "MOF", commercialIntent: "high", cluster: "i18n" },
  { keyword: "oyun için sesli sohbet programı", intent: "commercial", targetPath: "/tr/sesli-sohbet-programi", priority: "P1", funnel: "MOF", commercialIntent: "high", cluster: "i18n" },
  { keyword: "teamspeak alternatifi", intent: "commercial", targetPath: "/tr/teamspeak-alternatifi", priority: "P1", funnel: "BOF", commercialIntent: "high", cluster: "i18n" },
  { keyword: "ekran paylaşımı programı", intent: "commercial", targetPath: "/tr/ekran-paylasimi-programi", priority: "P1", funnel: "MOF", commercialIntent: "medium", cluster: "i18n" },
  { keyword: "ücretsiz grup sesli arama", intent: "commercial", targetPath: "/tr/ucretsiz-grup-sesli-arama", priority: "P1", funnel: "MOF", commercialIntent: "medium", cluster: "i18n" },
  { keyword: "minecraft sesli sohbet", intent: "informational", targetPath: "/tr/minecraft-sesli-sohbet", priority: "P2", funnel: "TOF", commercialIntent: "medium", cluster: "i18n" },
  { keyword: "cs2 sesli sohbet", intent: "informational", targetPath: "/tr/cs2-sesli-sohbet", priority: "P2", funnel: "TOF", commercialIntent: "medium", cluster: "i18n" },
  { keyword: "lol sesli sohbet", intent: "informational", targetPath: "/tr/lol-sesli-sohbet", priority: "P2", funnel: "TOF", commercialIntent: "medium", cluster: "i18n" },
  { keyword: "pubg mobile sesli sohbet", intent: "informational", targetPath: "/tr/pubg-mobile-sesli-sohbet", priority: "P2", funnel: "TOF", commercialIntent: "medium", cluster: "i18n" },
  { keyword: "descall indir", intent: "navigational", targetPath: "/tr/download", priority: "P1", funnel: "BOF", commercialIntent: "high", cluster: "i18n" },

  // Brand
  { keyword: "descall", intent: "navigational", targetPath: "/", priority: "P1", funnel: "BOF", commercialIntent: "high", cluster: "brand" },
  { keyword: "descall app", intent: "navigational", targetPath: "/download", priority: "P1", funnel: "BOF", commercialIntent: "high", cluster: "brand" },
  { keyword: "descall chat", intent: "navigational", targetPath: "/", priority: "P2", funnel: "BOF", commercialIntent: "medium", cluster: "brand" },
  { keyword: "who owns descall", intent: "navigational", targetPath: "/who-owns-descall", priority: "P1", funnel: "BOF", commercialIntent: "low", cluster: "brand" },
  { keyword: "descall owner", intent: "navigational", targetPath: "/who-owns-descall", priority: "P1", funnel: "BOF", commercialIntent: "low", cluster: "brand" },
  { keyword: "descall founder", intent: "navigational", targetPath: "/who-owns-descall", priority: "P1", funnel: "BOF", commercialIntent: "low", cluster: "brand" },
  { keyword: "descall ceo", intent: "navigational", targetPath: "/who-owns-descall", priority: "P2", funnel: "BOF", commercialIntent: "low", cluster: "brand" },
  { keyword: "demir sarp kurtlar", intent: "navigational", targetPath: "/who-owns-descall", priority: "P1", funnel: "BOF", commercialIntent: "low", cluster: "brand" },
  { keyword: "descall sahibi kim", intent: "navigational", targetPath: "/descall-sahibi", priority: "P1", funnel: "BOF", commercialIntent: "low", cluster: "i18n" },
  { keyword: "descall sahibi kimdir", intent: "navigational", targetPath: "/descall-sahibi", priority: "P1", funnel: "BOF", commercialIntent: "low", cluster: "i18n" },
];

export const CONTENT_CLUSTERS = {
  pillar: {
    pillar: "/discord-alternative",
    children: [
      "/alternatives",
      "/compare/discord",
      "/discord-replacement",
      "/apps-like-discord",
      "/best-discord-alternative-for-gamers",
      "/discord-alternative-for-communities",
      "/discord-alternative-for-voice-chat",
      "/discord-alternative-for-friends",
      "/tr/discord-alternatifi",
      "/blog",
    ],
  },
  gaming: {
    pillar: "/best-discord-alternative-for-gamers",
    children: [
      "/blog/best-discord-alternatives-2026",
      "/discord-alternative",
    ],
  },
  compare: {
    pillar: "/compare/discord",
    children: [
      "/alternatives",
      "/apps-like-discord",
      "/blog/discord-competitors",
      "/discord-replacement",
    ],
  },
};
