import { Link } from "react-router-dom";
import {
  IconCheck as Check,
  IconZap as Zap,
  IconUsers as Users,
  IconGamepad as Gamepad2,
  IconMonitor as Monitor,
} from "../icons";
import SeoLandingShell from "../components/SeoLandingShell";
import SeoProductPreview from "../components/SeoProductPreview";
import SeoRelatedLinks from "../components/SeoRelatedLinks";
import SeoExtraContent from "../components/SeoExtraContent";
import {
  buildBreadcrumbLd,
  buildFaqLd,
  buildDiscordAlternativeAppLd,
} from "../JsonLd";
import { ALTERNATIVE_PILLARS, ALTERNATIVE_HUB_FAQ, COMPARE_ROWS } from "../content/discordSeoContent";
import { useT } from "../../context/localeContextInstance";

const crumbs = [
  { label: "Home", to: "/" },
  { label: "Discord alternative", to: "/discord-alternative" },
];

export default function DiscordAlternativePage({ onSignIn, onSignUp }) {
  const t = useT();
  const faq = ALTERNATIVE_HUB_FAQ;
  const startFree = () => (onSignUp || onSignIn)?.({ mode: "register", source: "discord_alternative" });

  return (
    <SeoLandingShell
      breadcrumbs={crumbs}
      kicker={t("Discord alternative · 2026")}
      title={t("The best free Discord alternative for friends & gamers")}
      lead={t(
        "Descall is a free Discord alternative with real servers (roles, channels, templates), real-time chat, voice and video calls, and screen share, without Nitro paywalls for the features you actually use."
      )}
      tone="compare"
      faq={faq}
      jsonLd={[
        buildBreadcrumbLd(crumbs),
        buildFaqLd(faq),
        buildDiscordAlternativeAppLd(),
      ]}
      primaryCta={
        <button type="button" className="mkt-btn mkt-btn-primary" onClick={startFree}>
          {t("Start free")}
        </button>
      }
      secondaryCta={
        <Link to="/compare/discord" className="mkt-btn mkt-btn-soft">
          {t("Compare with Discord")}
        </Link>
      }
      heroExtra={
        <SeoProductPreview
          mode="servers"
          caption={t("Descall UI, servers, chat, and voice in one app")}
        />
      }
    >
      <section className="seo-section">
        <h2>{t("Switch in three steps")}</h2>
        <ol className="seo-switch-steps">
          <li>
            <strong>{t("Create a free account")}</strong>
            <span>{t("Sign in with Google or email, no installer required to try the web app.")}</span>
          </li>
          <li>
            <strong>{t("Spin up a server")}</strong>
            <span>{t("Pick a template (friends, gaming) or start empty. Roles and channels ship ready.")}</span>
          </li>
          <li>
            <strong>{t("Invite the squad")}</strong>
            <span>{t("Share a link, hop into voice, and keep Discord only if you still need the giant bot stack.")}</span>
          </li>
        </ol>
      </section>
      <section className="seo-section">
        <h2>{t("Why people search for a Discord alternative")}</h2>
        <p>
          {t(
            "Discord is powerful, and heavy. Friend groups and communities often want a lighter Discord alternative: real servers with roles and channels, fewer Nitro prompts, faster calls, and gaming servers without installing a dozen bots. Descall is built for that."
          )}
        </p>
        <ul className="seo-checklist">
          {[
            "Servers with roles, text & voice channels",
            "Advanced templates (gaming, community…)",
            "Free chat, voice, video, and screen share",
            "Ready-made gaming server templates",
            "Windows desktop + web + Android",
            "Cosmetics via DesCoin, core stays free",
          ].map((item) => (
            <li key={item}>
              <Check size={16} aria-hidden />
              <span>{t(item)}</span>
            </li>
          ))}
        </ul>
      </section>

      <section className="seo-section">
        <h2>{t("What makes Descall a stronger Discord alternative")}</h2>
        <div className="seo-pillar-grid">
          {ALTERNATIVE_PILLARS.map((p) => (
            <article key={p.title} className="seo-pillar">
              <h3>{t(p.title)}</h3>
              <p>{t(p.body)}</p>
            </article>
          ))}
        </div>
      </section>

      <section className="seo-section">
        <h2>{t("Descall vs Discord at a glance")}</h2>
        <div className="seo-table-wrap">
          <table className="mkt-table is-compare">
            <thead>
              <tr>
                <th>{t("Capability")}</th>
                <th>Descall</th>
                <th>Discord</th>
              </tr>
            </thead>
            <tbody>
              {COMPARE_ROWS.map((row) => (
                <tr key={row.feature}>
                  <td>{t(row.feature)}</td>
                  <td>{t(row.descall)}</td>
                  <td>{t(row.discord)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="seo-note">
          <Link to="/compare/discord">{t("Read the full Descall vs Discord comparison")}</Link>
        </p>
      </section>

      <section className="seo-section">
        <h2>{t("Who should switch to this Discord alternative?")}</h2>
        <div className="seo-audience-grid">
          <article>
            <Users size={20} />
            <h3>{t("Friend groups")}</h3>
            <p>{t("DMs plus a ready-made friends server, lounge chat, plans, and always-on voice.")}</p>
          </article>
          <article>
            <Gamepad2 size={20} />
            <h3>{t("Gamers & squads")}</h3>
            <p>{t("Gaming server templates with squad-up, scrim, and clip channels in one app.")}</p>
          </article>
          <article>
            <Monitor size={20} />
            <h3>{t("Communities & creators")}</h3>
            <p>{t("Announcements, support, events, stage, and a full staff ladder, without Nitro pressure.")}</p>
          </article>
          <article>
            <Zap size={20} />
            <h3>{t("Anyone tired of Nitro pressure")}</h3>
            <p>{t("Keep premium cosmetics optional. Servers, chat, and calls stay free.")}</p>
          </article>
        </div>
      </section>

      <SeoExtraContent showLinks={false} />
      <SeoRelatedLinks
        title="Related Discord alternative guides"
        links={[
          { to: "/alternatives", label: "All Discord alternatives, hub" },
          { to: "/apps-like-discord", label: "Apps like Discord" },
          { to: "/discord-replacement", label: "Discord replacement" },
          { to: "/best-discord-alternative-for-gamers", label: "Best Discord alternative for gamers" },
          { to: "/discord-alternative-for-communities", label: "For communities" },
          { to: "/discord-alternative-for-voice-chat", label: "Voice chat alternative" },
          { to: "/discord-alternative-for-friends", label: "For friends" },
          { to: "/tr/discord-alternatifi", label: "Discord alternatifi (Türkiye)" },
          { to: "/tr/discord-acildi-mi", label: "Discord in Türkiye: dated reports (Turkish)" },
          { to: "/blog", label: "Descall blog" },
        ]}
      />
    </SeoLandingShell>
  );
}
