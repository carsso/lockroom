<script setup lang="ts">
import { onMounted, ref } from "vue";
import Brand from "../components/Brand.vue";
import LangSwitch from "../components/LangSwitch.vue";
import { session } from "../api";
import { lang, t } from "../i18n";

interface LegalInfo {
  publisher: string | null;
  contact: string | null;
  hostName: string | null;
  hostAddress: string | null;
  hostPhone: string | null;
}

const UPDATED = "2026-12-05";
const info = ref<LegalInfo | null>(null);
const failed = ref(false);

onMounted(async () => {
  try {
    const res = await fetch("/api/legal");
    if (!res.ok) throw new Error(String(res.status));
    info.value = await res.json();
  } catch {
    failed.value = true;
  }
});

const updated = () => new Date(`${UPDATED}T12:00:00`).toLocaleDateString(lang.value, { dateStyle: "long" });
</script>

<template>
  <div class="legal container">
    <div v-if="!session.me" class="brand-row">
      <RouterLink to="/login" class="brand-link"><Brand /></RouterLink>
      <LangSwitch />
    </div>

    <h1>{{ t.legal.title }}</h1>
    <p class="faint">{{ t.legal.updated(updated()) }}</p>
    <p v-if="failed" class="notice notice-danger">{{ t.legal.loadFailed }}</p>

    <template v-if="info">
      <p v-if="!info.contact || !info.hostName" class="notice">{{ t.legal.incomplete }}</p>

      <!-- French first: the legal notice is a French requirement. -->
      <template v-if="lang === 'fr'">
        <section class="card">
          <h2>Mentions légales</h2>
          <h3>Éditeur</h3>
          <p v-if="info.publisher">Ce site est édité par {{ info.publisher }}, qui en est aussi le directeur de la publication.</p>
          <p v-else>
            Ce site est édité par un particulier, à titre non professionnel. Conformément à la loi n° 2004-575 du 21 juin 2004 pour la
            confiance dans l'économie numérique (LCEN), il a choisi de rester anonyme : ses nom, adresse et téléphone ont été communiqués à
            l'hébergeur ci-dessous, qui les tient à disposition de l'autorité judiciaire. L'éditeur est aussi le directeur de la publication.
          </p>
          <p v-if="info.contact">Contact : <a :href="`mailto:${info.contact}`">{{ info.contact }}</a></p>
          <h3>Hébergeur</h3>
          <p v-if="info.hostName">
            {{ info.hostName }}<template v-if="info.hostAddress"><br />{{ info.hostAddress }}</template
            ><template v-if="info.hostPhone"><br />Téléphone : {{ info.hostPhone }}</template>
          </p>
          <p v-else class="faint">Non renseigné.</p>
          <h3>Discord</h3>
          <p>
            Lockroom est une application indépendante qui fonctionne sur Discord. Elle n'est ni éditée, ni soutenue par Discord Inc. « Discord »
            est une marque de Discord Inc.
          </p>
        </section>

        <section class="card">
          <h2>Données personnelles</h2>
          <p>
            Le responsable du traitement est l'éditeur. Les données ne sont ni vendues, ni utilisées pour de la publicité, ni partagées avec
            d'autres tiers que ceux cités ici.
          </p>

          <h3>Tableau de bord</h3>
          <p>
            Quand tu te connectes avec Discord, Lockroom reçoit ton identifiant Discord, ton pseudo, ton avatar et la liste de tes serveurs
            avec tes permissions sur chacun. Ces données servent à te connecter et à n'afficher que les serveurs que tu peux gérer. Le jeton
            d'accès Discord est chiffré en base. Tout est supprimé à la déconnexion, ou au plus tard 7 jours après la connexion.
          </p>
          <p>Base légale : l'exécution du service que tu demandes en te connectant (article 6.1.b du RGPD).</p>

          <h3>Membres des serveurs</h3>
          <p>
            Lockroom garde le moins possible. Il n'enregistre jamais le pseudo d'un membre ni le code qu'il tape (le code est seulement comparé).
            Quand un membre obtient ou retire un rôle, seuls l'action, le bouton et la date sont enregistrés, sans rien qui l'identifie : ces
            lignes anonymes servent aux statistiques des gestionnaires du serveur.
          </p>
          <p>
            Seule exception : après un code incorrect ou un blocage, l'identifiant Discord du membre est gardé 24 heures au plus, le temps
            d'appliquer le blocage après trop d'essais. Il est ensuite effacé et la ligne devient anonyme.
          </p>
          <p>
            Base légale : l'intérêt légitime de l'éditeur et des administrateurs du serveur à protéger l'accès par code contre les essais en
            série (article 6.1.f du RGPD).
          </p>
          <p>
            Les annonces et le journal que Lockroom publie sur un serveur, quand ses admins les activent, sont des messages Discord : ils restent
            sur Discord et ne sont pas conservés par Lockroom.
          </p>

          <h3>Configuration des serveurs</h3>
          <p>
            Pour chaque serveur, Lockroom garde son identifiant, son nom, son icône et la configuration des panneaux (avec leur image), boutons et codes. Les codes
            sont chiffrés en base. Ces données restent tant que le serveur utilise Lockroom, et sont conservées si le bot est retiré, pour
            retrouver la configuration s'il revient. Les gestionnaires du serveur peuvent les télécharger en JSON, et le propriétaire ou un admin
            peut tout supprimer, depuis la page du serveur ou depuis l'accueil si le bot a été retiré.
          </p>

          <h3>Destinataires et transferts</h3>
          <p>
            Les données sont stockées chez l'hébergeur cité plus haut. Tout ce qui passe par Discord (messages, rôles, connexion) est aussi
            traité par Discord Inc., société établie aux États-Unis, selon sa propre
            <a href="https://discord.com/privacy" target="_blank" rel="noopener">politique de confidentialité</a>. Les avatars et icônes sont
            chargés depuis les serveurs de Discord, qui voient donc ton adresse IP. L'hébergeur peut conserver des journaux de connexion (adresse
            IP) au titre de ses obligations légales.
          </p>

          <h3>Tes droits</h3>
          <p>
            Connecte-toi avec Discord et ouvre la page <RouterLink to="/me">Mes données</RouterLink> : tu y vois tout ce que Lockroom garde sur
            toi, tu peux le télécharger en JSON (accès et portabilité) et l'effacer. Seuls les codes incorrects de moins de 24 h restent
            jusqu'à leur effacement automatique, pour qu'effacer ses données ne lève pas un blocage.
          </p>
          <p>
            Pour les autres droits (rectification, limitation, opposition, articles 16, 18 et 21 du RGPD)<template v-if="info.contact">,
              écris à <a :href="`mailto:${info.contact}`">{{ info.contact }}</a> en indiquant ton identifiant Discord</template
            >. La réponse arrive sous un mois. Tu peux aussi saisir la
            <a href="https://www.cnil.fr/fr/plaintes" target="_blank" rel="noopener">CNIL</a>.
          </p>
        </section>

        <section class="card">
          <h2>Cookies</h2>
          <p>Lockroom n'utilise ni cookie publicitaire, ni mesure d'audience. Il dépose seulement :</p>
          <ul>
            <li><code>lr_sid</code> : ta session sur le tableau de bord, 7 jours au plus, supprimé à la déconnexion.</li>
            <li><code>lr_oauth</code> : protège la connexion avec Discord contre la falsification, 10 minutes.</li>
            <li><code>lockroom.lang</code> (stockage local du navigateur) : la langue choisie.</li>
          </ul>
          <p>
            Ils sont indispensables au service et dispensés de consentement (article 82 de la loi Informatique et Libertés), c'est pourquoi aucun
            bandeau ne s'affiche.
          </p>
        </section>
      </template>

      <template v-else>
        <section class="card">
          <h2>Legal notice</h2>
          <h3>Publisher</h3>
          <p v-if="info.publisher">This site is published by {{ info.publisher }}, who is also its publication director.</p>
          <p v-else>
            This site is published by a private individual, on a non-professional basis. As French law (LCEN, law no. 2004-575 of 21 June
            2004) allows, they chose to stay anonymous: their name, address and phone number were given to the host below, which holds them
            for the judicial authorities. The publisher is also the publication director.
          </p>
          <p v-if="info.contact">Contact: <a :href="`mailto:${info.contact}`">{{ info.contact }}</a></p>
          <h3>Host</h3>
          <p v-if="info.hostName">
            {{ info.hostName }}<template v-if="info.hostAddress"><br />{{ info.hostAddress }}</template
            ><template v-if="info.hostPhone"><br />Phone: {{ info.hostPhone }}</template>
          </p>
          <p v-else class="faint">Not provided.</p>
          <h3>Discord</h3>
          <p>Lockroom is an independent app that runs on Discord. It is not made or endorsed by Discord Inc. "Discord" is a trademark of Discord Inc.</p>
        </section>

        <section class="card">
          <h2>Personal data</h2>
          <p>The publisher is the data controller. Data is not sold, not used for advertising and not shared with third parties other than those listed here.</p>

          <h3>Dashboard</h3>
          <p>
            When you log in with Discord, Lockroom receives your Discord ID, username, avatar and your server list with your permissions on each.
            They are used to log you in and to show only the servers you can manage. The Discord access token is encrypted in the database.
            Everything is deleted when you log out, or 7 days after login at the latest.
          </p>
          <p>Legal basis: performing the service you ask for by logging in (GDPR article 6.1.b).</p>

          <h3>Server members</h3>
          <p>
            Lockroom keeps as little as possible. It never stores a member's username or the code they type (the code is only compared). When a
            member gets or removes a role, only the action, the button and the date are recorded, with nothing that identifies them: these
            anonymous rows feed the server managers' statistics.
          </p>
          <p>
            One exception: after an incorrect code or a lockout, the member's Discord ID is kept for 24 hours at most, long enough to apply the
            lockout after too many tries. It is then erased and the row becomes anonymous.
          </p>
          <p>Legal basis: the legitimate interest of the publisher and of server administrators in protecting code-based access against repeated guessing (GDPR article 6.1.f).</p>
          <p>
            Announcements and the log that Lockroom posts on a server, when its admins turn them on, are Discord messages: they stay on Discord
            and are not kept by Lockroom.
          </p>

          <h3>Server configuration</h3>
          <p>
            For each server, Lockroom keeps its ID, name, icon and the configuration of panels (with their image), buttons and codes. Codes are encrypted in the
            database. This data stays while the server uses Lockroom, and is kept if the bot is removed so the configuration comes back if the
            bot returns. Server managers can download it as JSON, and the owner or an administrator can delete all of it, from the server's page
            or from the home page once the bot is gone.
          </p>

          <h3>Recipients and transfers</h3>
          <p>
            Data is stored by the host named above. Everything that goes through Discord (messages, roles, login) is also processed by Discord
            Inc., a company based in the United States, under its own
            <a href="https://discord.com/privacy" target="_blank" rel="noopener">privacy policy</a>. Avatars and icons load from Discord's servers,
            which therefore see your IP address. The host may keep connection logs (IP address) to meet its legal obligations.
          </p>

          <h3>Your rights</h3>
          <p>
            Log in with Discord and open the <RouterLink to="/me">My data</RouterLink> page: it shows everything Lockroom keeps about you, lets
            you download it as JSON (access and portability) and erase it. Only incorrect codes less than 24 hours old stay until they are
            erased automatically, so erasing your data doesn't lift a lockout.
          </p>
          <p>
            For your other rights (correction, restriction, objection, GDPR articles 16, 18 and 21)<template v-if="info.contact">, write to
              <a :href="`mailto:${info.contact}`">{{ info.contact }}</a> with your Discord ID</template
            >. You will get an answer within one month. You can also complain to the French data protection authority, the
            <a href="https://www.cnil.fr/en/complaints" target="_blank" rel="noopener">CNIL</a>.
          </p>
        </section>

        <section class="card">
          <h2>Cookies</h2>
          <p>Lockroom uses no advertising or analytics cookies. It only sets:</p>
          <ul>
            <li><code>lr_sid</code>: your dashboard session, 7 days at most, deleted when you log out.</li>
            <li><code>lr_oauth</code>: protects the Discord login against forgery, 10 minutes.</li>
            <li><code>lockroom.lang</code> (browser local storage): the language you picked.</li>
          </ul>
          <p>They are needed for the service to work and exempt from consent under French law, which is why no cookie banner is shown.</p>
        </section>
      </template>
    </template>
  </div>
</template>

<style scoped>
.legal {
  max-width: 780px;
  display: grid;
  gap: 18px;
  padding-block: 40px;
}
.brand-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
}
.brand-link {
  text-decoration: none;
}
.card {
  padding: 22px 24px;
  display: grid;
  gap: 10px;
}
h3 {
  margin-top: 8px;
  font-size: 1rem;
}
p,
ul {
  margin: 0;
  line-height: 1.6;
}
ul {
  padding-left: 1.2em;
  display: grid;
  gap: 4px;
}
</style>
