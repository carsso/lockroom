<script setup lang="ts">
import { onMounted, ref } from "vue";
import Brand from "../components/Brand.vue";
import LangSwitch from "../components/LangSwitch.vue";
import { session } from "../api";
import { lang, t } from "../i18n";

const UPDATED = "2026-12-05";
const contact = ref<string | null>(null);

// The terms stand without the contact, so a failed fetch only hides it.
onMounted(async () => {
  try {
    const res = await fetch("/api/legal");
    if (res.ok) contact.value = (await res.json()).contact ?? null;
  } catch {}
});

const updated = () => new Date(`${UPDATED}T12:00:00`).toLocaleDateString(lang.value, { dateStyle: "long" });
</script>

<template>
  <div class="terms container">
    <div v-if="!session.me" class="brand-row">
      <RouterLink to="/login" class="brand-link"><Brand /></RouterLink>
      <LangSwitch />
    </div>

    <h1>{{ t.terms.title }}</h1>
    <p class="faint">{{ t.legal.updated(updated()) }}</p>

    <section v-if="lang === 'fr'" class="card">
      <h2>1. Objet</h2>
      <p>
        Ces conditions encadrent l'utilisation de Lockroom, le bot Discord et son tableau de bord, sur cette instance. Ajouter le bot à un
        serveur, se connecter au tableau de bord ou utiliser un panneau vaut acceptation de ces conditions. L'éditeur est présenté dans les
        <RouterLink to="/legal">mentions légales</RouterLink>.
      </p>
      <p>
        Le code de Lockroom est libre, sous licence MIT. Ces conditions portent sur le service rendu par cette instance, pas sur le code, que
        chacun peut héberger lui-même.
      </p>

      <h2>2. Le service</h2>
      <p>
        Lockroom publie sur un serveur des panneaux avec des boutons. Un membre clique, tape un code et reçoit le rôle associé. Retaper le même
        code retire le rôle. Lockroom peut aussi annoncer les arrivées et tenir un journal dans les salons choisis par les gestionnaires du
        serveur. Il ne modifie jamais les permissions des salons : ce qu'un rôle ouvre dépend seulement de la configuration du serveur.
      </p>
      <p>Le service est gratuit et sans publicité. Il ne demande pas d'autre compte qu'un compte Discord.</p>

      <h2>3. Discord</h2>
      <p>
        Lockroom fonctionne sur Discord. Son utilisation doit aussi respecter les
        <a href="https://discord.com/terms" target="_blank" rel="noopener">conditions d'utilisation</a> et les
        <a href="https://discord.com/guidelines" target="_blank" rel="noopener">règles de la communauté</a> de Discord, âge minimum compris.
        Une panne ou un changement chez Discord peut empêcher Lockroom de fonctionner.
      </p>

      <h2>4. Gestionnaires de serveur</h2>
      <p>La personne qui ajoute Lockroom à un serveur ou le configure :</p>
      <ul>
        <li>choisit les rôles distribués et leurs permissions, et répond de ce qu'ils donnent à voir ou à faire ;</li>
        <li>répond de ce qu'elle publie avec Lockroom : textes, messages de bienvenue, images, nom et avatar du bot ;</li>
        <li>garantit qu'elle a le droit d'utiliser les images qu'elle envoie ;</li>
        <li>garde les codes pour elle et les change s'ils ont fuité.</li>
      </ul>
      <p>
        Un code est un secret partagé : il peut circuler d'un membre à l'autre. Ne mettez pas derrière un simple code ce qui ne doit en aucun
        cas fuiter.
      </p>

      <h2>5. Usages interdits</h2>
      <p>Il est interdit d'utiliser Lockroom pour :</p>
      <ul>
        <li>publier un contenu illégal, haineux ou violent, ou qui porte atteinte aux droits d'autrui ;</li>
        <li>harceler ou tromper des membres, par exemple en imitant un autre service pour leur soutirer des informations ;</li>
        <li>essayer des codes en série, ou contourner la limite d'essais et le blocage qui la suit ;</li>
        <li>surcharger ou attaquer le service, ou y accéder autrement que par Discord et le tableau de bord.</li>
      </ul>

      <h2>6. Contenus envoyés</h2>
      <p>
        Les gestionnaires restent propriétaires de ce qu'ils envoient. Ils autorisent l'éditeur à le stocker, le copier et l'afficher,
        gratuitement, dans la seule mesure où le service en a besoin et tant que ce contenu est conservé. Les images des panneaux et les
        avatars sont accessibles publiquement par leur adresse.
      </p>
      <p>
        Pour signaler un contenu illicite publié avec Lockroom, écris
        <template v-if="contact">à <a :href="`mailto:${contact}`">{{ contact }}</a></template
        ><template v-else>au contact indiqué dans les <RouterLink to="/legal">mentions légales</RouterLink></template> en précisant le serveur,
        le contenu et la raison. Un contenu manifestement illicite est retiré rapidement.
      </p>

      <h2>7. Suspension</h2>
      <p>
        En cas de manquement à ces conditions, l'éditeur peut, sans préavis, supprimer un contenu, refuser le service à un serveur ou à un
        utilisateur, ou retirer le bot d'un serveur.
      </p>

      <h2>8. Disponibilité</h2>
      <p>
        Le service est fourni tel quel, sans garantie de disponibilité ni de résultat. L'éditeur peut le modifier, l'interrompre ou l'arrêter
        à tout moment. Les gestionnaires peuvent télécharger à tout moment la configuration de leur serveur en JSON depuis le tableau de bord.
      </p>

      <h2>9. Responsabilité</h2>
      <p>
        Le service étant gratuit, l'éditeur n'est pas responsable, dans les limites permises par la loi, des dommages indirects, ni des
        conséquences d'une mauvaise configuration, d'un code divulgué, d'une panne de Discord ou d'une interruption du service. Ces conditions
        n'écartent aucune responsabilité que la loi interdit d'écarter.
      </p>

      <h2>10. Données personnelles</h2>
      <p>
        Les données traitées et tes droits sont décrits dans la page
        <RouterLink to="/legal">Mentions légales et confidentialité</RouterLink>.
      </p>

      <h2>11. Modification</h2>
      <p>
        L'éditeur peut modifier ces conditions. La date en haut de page indique la version en vigueur. Utiliser Lockroom après une
        modification vaut acceptation de la nouvelle version.
      </p>

      <h2>12. Droit applicable</h2>
      <p>
        Ces conditions sont soumises au droit français. En cas de litige, écris d'abord
        <template v-if="contact">à <a :href="`mailto:${contact}`">{{ contact }}</a></template
        ><template v-else>à l'éditeur</template> pour chercher une solution amiable. À défaut, les tribunaux français sont compétents. Un
        consommateur garde la protection que lui accorde la loi de son pays de résidence.
      </p>
    </section>

    <section v-else class="card">
      <h2>1. Purpose</h2>
      <p>
        These terms govern the use of Lockroom, the Discord bot and its dashboard, on this instance. Adding the bot to a server, logging in to
        the dashboard or using a panel means you accept them. The publisher is described in the
        <RouterLink to="/legal">legal notice</RouterLink>.
      </p>
      <p>
        Lockroom's code is open source under the MIT license. These terms cover the service this instance provides, not the code, which anyone
        can host themselves.
      </p>

      <h2>2. The service</h2>
      <p>
        Lockroom posts panels with buttons on a server. A member clicks, types a code and gets the matching role. Typing the same code again
        removes the role. Lockroom can also announce arrivals and keep a log in channels the server managers choose. It never changes channel
        permissions: what a role opens depends only on the server's configuration.
      </p>
      <p>The service is free and has no ads. It needs no account other than a Discord account.</p>

      <h2>3. Discord</h2>
      <p>
        Lockroom runs on Discord. Using it also means following Discord's
        <a href="https://discord.com/terms" target="_blank" rel="noopener">Terms of Service</a> and
        <a href="https://discord.com/guidelines" target="_blank" rel="noopener">Community Guidelines</a>, minimum age included. An outage or a
        change at Discord can stop Lockroom from working.
      </p>

      <h2>4. Server managers</h2>
      <p>Whoever adds Lockroom to a server or configures it:</p>
      <ul>
        <li>chooses the roles it hands out and their permissions, and is responsible for what they let members see or do;</li>
        <li>is responsible for what they post through Lockroom: text, welcome messages, images, the bot's name and avatar;</li>
        <li>guarantees they have the right to use the images they upload;</li>
        <li>keeps the codes to themselves and changes them if they leak.</li>
      </ul>
      <p>A code is a shared secret: members can pass it around. Don't put anything that must never leak behind a code alone.</p>

      <h2>5. Prohibited uses</h2>
      <p>You may not use Lockroom to:</p>
      <ul>
        <li>post content that is illegal, hateful or violent, or that infringes other people's rights;</li>
        <li>harass or deceive members, for example by imitating another service to get information out of them;</li>
        <li>guess codes repeatedly, or get around the attempt limit and the lockout that follows it;</li>
        <li>overload or attack the service, or access it other than through Discord and the dashboard.</li>
      </ul>

      <h2>6. Uploaded content</h2>
      <p>
        Server managers keep ownership of what they upload. They allow the publisher to store, copy and display it, free of charge, only as far
        as the service needs and for as long as the content is kept. Panel images and avatars are publicly reachable at their address.
      </p>
      <p>
        To report illegal content posted through Lockroom, write
        <template v-if="contact">to <a :href="`mailto:${contact}`">{{ contact }}</a></template
        ><template v-else>to the contact given in the <RouterLink to="/legal">legal notice</RouterLink></template> with the server, the content
        and the reason. Clearly illegal content is removed promptly.
      </p>

      <h2>7. Suspension</h2>
      <p>
        If these terms are breached, the publisher may, without notice, delete content, refuse service to a server or a user, or remove the bot
        from a server.
      </p>

      <h2>8. Availability</h2>
      <p>
        The service is provided as is, with no guarantee of availability or results. The publisher may change, interrupt or stop it at any
        time. Server managers can download their server's configuration as JSON from the dashboard at any time.
      </p>

      <h2>9. Liability</h2>
      <p>
        Since the service is free, the publisher is not liable, as far as the law allows, for indirect damage, or for the consequences of a
        misconfiguration, a leaked code, a Discord outage or a service interruption. These terms exclude no liability that the law forbids
        excluding.
      </p>

      <h2>10. Personal data</h2>
      <p>
        The data processed and your rights are described on the <RouterLink to="/legal">Legal notice and privacy</RouterLink> page.
      </p>

      <h2>11. Changes</h2>
      <p>
        The publisher may change these terms. The date at the top of the page shows the version in force. Using Lockroom after a change means
        you accept the new version.
      </p>

      <h2>12. Governing law</h2>
      <p>
        These terms are governed by French law. In case of a dispute, write
        <template v-if="contact">to <a :href="`mailto:${contact}`">{{ contact }}</a></template
        ><template v-else>to the publisher</template> first to look for an amicable solution. Failing that, French courts have jurisdiction.
        Consumers keep the protection the law of their country of residence gives them.
      </p>
    </section>
  </div>
</template>

<style scoped>
.terms {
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
h2 {
  margin: 10px 0 0;
  font-size: 1.05rem;
}
h2:first-child {
  margin-top: 0;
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
