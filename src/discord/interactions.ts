import {
  ApplicationCommandOptionType,
  ApplicationCommandType,
  ApplicationIntegrationType,
  ButtonStyle,
  ComponentType,
  InteractionContextType,
  InteractionResponseType,
  InteractionType,
  MessageFlags,
  Routes,
  type APIApplicationCommandInteractionDataSubcommandOption,
  type APIButtonComponent,
  type APIChatInputApplicationCommandInteraction,
  type APIComponentInContainer,
  type APIInteraction,
  type APIInteractionGuildMember,
  type APIInteractionResponse,
  type APIInteractionResponseCallbackData,
  type APIMessageApplicationCommandInteraction,
  type APIMessageComponentInteraction,
  type APIModalSubmitInteraction,
  type RESTPutAPIApplicationCommandsJSONBody,
} from "discord-api-types/v10";
import { config } from "../config.js";
import { langOf, tr, type Lang } from "../i18n.js";
import * as service from "../panels/service.js";
import * as store from "../panels/store.js";
import { UserError, type Button, type Code, type Panel } from "../panels/types.js";
import {
  attemptsLeft,
  button as button_,
  card,
  channelLink,
  codeModal,
  COLORS,
  editButtonModal,
  editCodeModal,
  errorCard,
  formatDuration,
  ids,
  newButtonModal,
  newCodeModal,
  panelModal,
  protectModal,
  releaseButton,
  truncate,
} from "./components.js";
import { canManageGuild } from "./permissions.js";
import { rest } from "./rest.js";
import { logError } from "../log.js";

const MANAGE_GUILD = String(1n << 5n);
const MANAGE_COMMAND = { en: "Manage this panel", fr: "Gérer ce panneau" };
const CMD = { panel: "panel", protect: "protect", dashboard: "dashboard", stats: "stats" };

const commands: RESTPutAPIApplicationCommandsJSONBody = [
  {
    type: ApplicationCommandType.ChatInput,
    name: "lockroom",
    description: "Code-protected roles and channels",
    description_localizations: { fr: "Rôles et salons protégés par code" },
    default_member_permissions: MANAGE_GUILD,
    contexts: [InteractionContextType.Guild],
    integration_types: [ApplicationIntegrationType.GuildInstall],
    options: [
      {
        type: ApplicationCommandOptionType.Subcommand,
        name: CMD.panel,
        name_localizations: { fr: "panneau" },
        description: "Post an empty panel here (then right-click > Apps > Manage this panel)",
        description_localizations: { fr: "Poste ici un panneau à compléter (puis clic droit > Applications > Gérer ce panneau)" },
      },
      {
        type: ApplicationCommandOptionType.Subcommand,
        name: CMD.protect,
        name_localizations: { fr: "proteger" },
        description: "Protect a channel with a code and post its panel here",
        description_localizations: { fr: "Protège un salon par un code et poste son panneau ici" },
        options: [
          {
            type: ApplicationCommandOptionType.Channel,
            name: "channel",
            name_localizations: { fr: "salon" },
            description: "The channel to protect",
            description_localizations: { fr: "Le salon à protéger" },
            required: true,
            channel_types: service.PROTECTABLE_CHANNEL_TYPES as never,
          },
          {
            type: ApplicationCommandOptionType.Role,
            name: "role",
            description: "Role assigned with the right code (otherwise Lockroom creates one)",
            description_localizations: { fr: "Rôle attribué avec le bon code (sinon Lockroom en crée un)" },
          },
        ],
      },
      {
        type: ApplicationCommandOptionType.Subcommand,
        name: CMD.dashboard,
        name_localizations: { fr: "interface" },
        description: "Link to this server's web dashboard",
        description_localizations: { fr: "Lien vers l'interface web de ce serveur" },
      },
      {
        type: ApplicationCommandOptionType.Subcommand,
        name: CMD.stats,
        name_localizations: { fr: "statistiques" },
        description: "Roles assigned, incorrect codes and lockouts on this server",
        description_localizations: { fr: "Rôles attribués, codes incorrects et blocages sur ce serveur" },
      },
    ],
  },
  {
    type: ApplicationCommandType.Message,
    name: MANAGE_COMMAND.en,
    name_localizations: { fr: MANAGE_COMMAND.fr },
    default_member_permissions: MANAGE_GUILD,
    contexts: [InteractionContextType.Guild],
    integration_types: [ApplicationIntegrationType.GuildInstall],
  },
];

export async function registerCommands(): Promise<void> {
  const route = config.devGuildId
    ? Routes.applicationGuildCommands(config.appId, config.devGuildId)
    : Routes.applicationCommands(config.appId);
  await rest.put(route, { body: commands });
  console.log(`Slash commands registered ${config.devGuildId ? `on guild ${config.devGuildId}` : "globally"}`);
}

// ---------- Response helpers ----------

const ephemeral = (data: APIInteractionResponseCallbackData): APIInteractionResponse => ({
  type: InteractionResponseType.ChannelMessageWithSource,
  data,
});

function toErrorData(err: unknown, lang: Lang): APIInteractionResponseCallbackData {
  if (err instanceof UserError) {
    if (!err.link) return errorCard(err.in(lang));
    return card(COLORS.error, `### ❌ ${err.in(lang)}`, [
      { type: ComponentType.Button, style: ButtonStyle.Link, url: err.link.url, label: err.link.label[lang] },
    ]);
  }
  logError("Interaction failed", err);
  return errorCard(tr(lang)("Something went wrong. Try again in a moment.", "Une erreur est survenue. Réessaie dans un instant."));
}

function plainText(data: APIInteractionResponseCallbackData): string {
  const out: string[] = [];
  const walk = (components: unknown[] | undefined) => {
    for (const c of (components ?? []) as { type: number; content?: string; components?: unknown[] }[]) {
      if (c.type === ComponentType.TextDisplay && c.content) out.push(c.content);
      walk(c.components);
    }
  };
  walk(data.components);
  return out.join("\n") || "…";
}

/**
 * Answers directly when the work finishes within 2 s, otherwise defers and edits the
 * reply later. Discord drops interactions that aren't acknowledged within 3 s.
 */
async function within(
  i: APIInteraction,
  mode: "new" | "update",
  work: () => Promise<APIInteractionResponseCallbackData>,
): Promise<APIInteractionResponse> {
  const result = work().catch((err) => toErrorData(err, localeOf(i)));
  const quick = await Promise.race([result, new Promise<null>((r) => setTimeout(() => r(null), 2000))]);
  // An update keeps the message's ephemeral state; only the components flag applies.
  const fit = (data: APIInteractionResponseCallbackData) => (mode === "update" ? { ...data, flags: MessageFlags.IsComponentsV2 } : data);
  if (quick) {
    return { type: mode === "new" ? InteractionResponseType.ChannelMessageWithSource : InteractionResponseType.UpdateMessage, data: fit(quick) };
  }
  void result.then(async (data) => {
    const route = Routes.webhookMessage(config.appId, i.token, "@original");
    try {
      await rest.patch(route, { body: fit(data), auth: false });
    } catch (err) {
      logError("Deferred edit failed, falling back to plain text", err);
      await rest.patch(route, { body: { content: plainText(data), components: [] }, auth: false }).catch((err) => logError("Plain text fallback failed", err));
    }
  });
  return mode === "new"
    ? { type: InteractionResponseType.DeferredChannelMessageWithSource, data: { flags: MessageFlags.Ephemeral | MessageFlags.IsComponentsV2 } }
    : { type: InteractionResponseType.DeferredMessageUpdate };
}

function displayName(member: APIInteractionGuildMember): string {
  return member.nick ?? member.user.global_name ?? member.user.username;
}

type ModalField = { custom_id: string; value?: unknown; values?: unknown };

function modalFields(i: APIModalSubmitInteraction): ModalField[] {
  const out: ModalField[] = [];
  for (const row of i.data.components) {
    if ("component" in row) out.push(row.component as ModalField);
    else if ("components" in row) out.push(...(row.components as ModalField[]));
  }
  return out;
}

function modalValue(i: APIModalSubmitInteraction, customId: string): string {
  const v = modalFields(i).find((c) => c.custom_id === customId)?.value;
  return typeof v === "string" ? v : "";
}

function modalSelection(i: APIModalSubmitInteraction, customId: string): string | null {
  const v = modalFields(i).find((c) => c.custom_id === customId)?.values;
  return Array.isArray(v) && typeof v[0] === "string" ? v[0] : null;
}

function parseColor(input: string, fallback: number): number {
  const m = /^#?([0-9a-f]{6})$/i.exec(input.trim());
  return m ? parseInt(m[1]!, 16) : fallback;
}

// ---------- Dispatcher ----------

const localeOf = (i: APIInteraction) => langOf("locale" in i ? i.locale : undefined);

export async function handleInteraction(i: APIInteraction): Promise<APIInteractionResponse> {
  switch (i.type) {
    case InteractionType.Ping:
      return { type: InteractionResponseType.Pong };
    case InteractionType.ApplicationCommand:
      if (i.data.type === ApplicationCommandType.ChatInput) return onCommand(i as APIChatInputApplicationCommandInteraction);
      if (i.data.type === ApplicationCommandType.Message) return onMessageCommand(i as APIMessageApplicationCommandInteraction);
      break;
    case InteractionType.MessageComponent:
      return onComponent(i);
    case InteractionType.ModalSubmit:
      return onModal(i);
  }
  return ephemeral(errorCard(tr(localeOf(i))("Unknown interaction.", "Interaction inconnue.")));
}

/** Strings shared by several handlers, in the member's language. */
function common(lang: Lang) {
  const t = tr(lang);
  // French puts a space before colons.
  const sep = lang === "fr" ? " : " : ": ";
  return {
    t,
    sep,
    notAdmin: t("You need the Manage Server permission.", "Il faut la permission « Gérer le serveur »."),
    guildOnly: t("This command only works in a server.", "Cette commande s'utilise sur un serveur."),
    inactive: t("This button is no longer active.", "Ce bouton n'est plus actif."),
    noPanel: t("This panel no longer exists.", "Ce panneau n'existe plus."),
    noButton: t("This button no longer exists.", "Ce bouton n'existe plus."),
    noCode: t("This code no longer exists.", "Ce code n'existe plus."),
    disabled: t("This button is disabled.", "Ce bouton est désactivé."),
    unknownForm: t("Unknown form.", "Formulaire inconnu."),
    retry: t("Try again", "Réessayer"),
    openChannel: t("Open the channel", "Ouvrir le salon"),
    back: t("Back", "Retour"),
    edit: t("Edit", "Modifier"),
    del: t("Delete", "Supprimer"),
    cancel: t("Cancel", "Annuler"),
  };
}

async function onCommand(i: APIChatInputApplicationCommandInteraction): Promise<APIInteractionResponse> {
  const lang = langOf(i.locale);
  const c = common(lang);
  if (!i.guild_id || !i.member) return ephemeral(errorCard(c.guildOnly));
  if (!canManageGuild(i.member.permissions)) return ephemeral(errorCard(c.notAdmin));
  const sub = i.data.options?.[0] as APIApplicationCommandInteractionDataSubcommandOption | undefined;

  if (sub?.name === CMD.dashboard) {
    const url = `${config.publicUrl}/guilds/${i.guild_id}`;
    return ephemeral(
      card(COLORS.info, `### Lockroom\n${c.t("Panels, buttons, codes and activity for this server.", "Panneaux, boutons, codes et activité de ce serveur.")}`, [
        { type: ComponentType.Button, style: ButtonStyle.Link, url, label: c.t("Open the dashboard", "Ouvrir l'interface") },
      ]),
    );
  }
  if (sub?.name === CMD.stats) {
    const guildId = i.guild_id;
    return within(i, "new", () => guildStatsView(guildId, lang));
  }
  if (sub?.name === CMD.panel) return { type: InteractionResponseType.Modal, data: panelModal(ids.newPanel(), lang) };
  if (sub?.name === CMD.protect) {
    const channelId = sub.options?.find((o) => o.name === "channel")?.value as string;
    const roleId = (sub.options?.find((o) => o.name === "role")?.value as string | undefined) ?? null;
    const channelName = i.data.resolved?.channels?.[channelId]?.name ?? c.t("Private channel", "Salon privé");
    return { type: InteractionResponseType.Modal, data: protectModal(channelId, roleId, channelName, lang) };
  }
  return ephemeral(errorCard(c.t("Unknown subcommand.", "Sous-commande inconnue.")));
}

async function onMessageCommand(i: APIMessageApplicationCommandInteraction): Promise<APIInteractionResponse> {
  const lang = langOf(i.locale);
  const c = common(lang);
  if (!i.guild_id || !i.member) return ephemeral(errorCard(c.guildOnly));
  if (!canManageGuild(i.member.permissions)) return ephemeral(errorCard(c.notAdmin));
  const actor = { id: i.member.user.id };
  const panel = await store.panelByMessage(i.guild_id, i.data.target_id);
  if (!panel) {
    return ephemeral(
      errorCard(
        c.t(
          "This message isn't a Lockroom panel. Create one with `/lockroom panel`, then right-click it.",
          "Ce message n'est pas un panneau Lockroom. Crée-en un avec `/lockroom panneau`, puis fais clic droit dessus.",
        ),
      ),
    );
  }
  return within(i, "new", () => panelView(panel, lang, actor));
}

async function onComponent(i: APIMessageComponentInteraction): Promise<APIInteractionResponse> {
  const lang = langOf(i.locale);
  const c = common(lang);
  const parts = i.data.custom_id.split(":");
  if (parts[0] !== "lr" || !i.member || !i.guild_id) return ephemeral(errorCard(c.inactive));
  if (parts[1] === "pm") return onManager(i, parts[2] ?? "", parts[3] ?? "", lang);

  const [, action, id] = parts;
  if (!id) return ephemeral(errorCard(c.inactive));

  if (action === "enter") {
    const button = await store.getButton(id);
    if (!button || button.guild_id !== i.guild_id) return ephemeral(errorCard(c.noButton));
    return onEnter(button, i.member, lang);
  }
  if (action === "release") {
    const code = await store.getCode(id);
    const button = code && (await store.getButton(code.button_id));
    if (!code || !button || code.guild_id !== i.guild_id) return ephemeral(errorCard(c.noCode));
    const member = i.member;
    if (!member.roles.includes(code.role_id)) {
      return { type: InteractionResponseType.UpdateMessage, data: card(COLORS.muted, c.t(`You don't have <@&${code.role_id}>.`, `Tu n'as pas <@&${code.role_id}>.`)) };
    }
    return within(i, "update", async () => {
      await service.removeRole(code, member.user.id, "Lockroom: role removed by the member");
      await store.recordEvent(button.id, code.id, member.user.id, displayName(member), "release");
      void service.notify(button, code, member.user.id, "release");
      return card(COLORS.muted, c.t(`### Role removed\nRole <@&${code.role_id}> removed.`, `### Rôle retiré\nRôle <@&${code.role_id}> retiré.`));
    });
  }
  return ephemeral(errorCard(c.inactive));
}

// ---------- Member flow ----------

function cooldownCard(until: Date, lang: Lang): APIInteractionResponseCallbackData {
  const when = `<t:${Math.ceil(until.getTime() / 1000)}:R>`;
  return card(COLORS.error, tr(lang)(`### ⏳ Too many incorrect codes\nTry again ${when}.`, `### ⏳ Trop de codes incorrects\nRéessaie ${when}.`));
}

function resultCard(granted: Code[], already: Code[], guildId: string, lang: Lang): APIInteractionResponseCallbackData {
  const c = common(lang);
  const lines = [granted.length ? c.t("### ✅ Correct code", "### ✅ Code correct") : c.t("### You already have this role", "### Tu as déjà ce rôle")];
  for (const code of granted) lines.push(c.t(`Role <@&${code.role_id}> assigned.`, `Rôle <@&${code.role_id}> attribué.`));
  for (const code of already) lines.push(c.t(`You already have the role <@&${code.role_id}>.`, `Tu as déjà le rôle <@&${code.role_id}>.`));
  for (const code of granted) if (code.welcome_message) lines.push("", code.welcome_message);
  const all = [...granted, ...already];
  const withChannel = all.filter((x) => x.channel_id).slice(0, 4);
  const links = withChannel.map((x) => channelLink(guildId, x.channel_id!, withChannel.length > 1 ? truncate(`${c.openChannel} ${x.name ?? ""}`.trim(), 80) : c.openChannel));
  // Single-role results get a way out; several roles would make too many buttons.
  const release = all.length === 1 ? [releaseButton(all[0]!, lang)] : [];
  return card(COLORS.success, lines.join("\n"), [...links, ...release]);
}

async function onEnter(button: Button, member: APIInteractionGuildMember, lang: Lang): Promise<APIInteractionResponse> {
  const c = common(lang);
  if (!button.enabled) return ephemeral(errorCard(c.disabled));
  const codes = await store.buttonCodes(button.id);
  if (!codes.length) return ephemeral(errorCard(c.inactive));
  // With a single code, someone who already has the role doesn't need to type it again.
  if (codes.length === 1 && member.roles.includes(codes[0]!.role_id)) return ephemeral(resultCard([], codes, button.guild_id, lang));
  const state = await store.attemptState(button.id, member.user.id, button.cooldown_seconds);
  if (state.blockedUntil) return ephemeral(cooldownCard(state.blockedUntil, lang));
  return { type: InteractionResponseType.Modal, data: codeModal(button, state.fails, lang) };
}

async function onCodeSubmit(i: APIModalSubmitInteraction, button: Button, member: APIInteractionGuildMember, lang: Lang): Promise<APIInteractionResponse> {
  const c = common(lang);
  if (!button.enabled) return ephemeral(errorCard(c.disabled));
  const input = modalValue(i, "code");
  const userId = member.user.id;
  const name = displayName(member);

  return within(i, "new", async () => {
    const codes = await store.buttonCodes(button.id);
    // Check and failure count under one lock, so parallel submits can't all pass the limit.
    const outcome = await store.withAttemptLock(button.id, userId, async (tx) => {
      const state = await store.attemptState(button.id, userId, button.cooldown_seconds, tx);
      if (state.blockedUntil) return { kind: "blocked", until: state.blockedUntil, lockedNow: false } as const;
      const matches = await service.matchingCodes(button, codes, input);
      if (matches.length) return { kind: "match", matches } as const;
      await store.recordEvent(button.id, null, userId, name, "fail", tx);
      const fails = state.fails + 1;
      if (fails < button.max_attempts) return { kind: "fail", fails } as const;
      await store.recordEvent(button.id, null, userId, name, "cooldown", tx);
      return { kind: "blocked", until: new Date(Date.now() + button.cooldown_seconds * 1000), lockedNow: true } as const;
    });

    if (outcome.kind === "blocked") {
      if (outcome.lockedNow) void service.notifyLockout(button, userId);
      return cooldownCard(outcome.until, lang);
    }
    if (outcome.kind === "fail") {
      const remaining = attemptsLeft(button.max_attempts - outcome.fails, lang);
      const d = formatDuration(button.cooldown_seconds);
      return card(
        COLORS.error,
        c.t(`### ❌ Incorrect code\n${remaining} Lockout: ${d}.`, `### ❌ Code incorrect\n${remaining} Durée du blocage : ${d}.`),
        [button_(ids.enter(button.id), c.retry, ButtonStyle.Primary)],
      );
    }
    const { matches } = outcome;

    const granted: Code[] = [];
    const already: Code[] = [];
    for (const code of matches) {
      if (member.roles.includes(code.role_id)) {
        already.push(code);
        continue;
      }
      await service.grantRole(code, userId);
      await store.recordEvent(button.id, code.id, userId, name, "unlock");
      void service.notify(button, code, userId, "unlock");
      granted.push(code);
    }
    return resultCard(granted, already, button.guild_id, lang);
  });
}

// ---------- Panel manager (right click > Apps > Manage this panel) ----------

type Visible = (code: Code) => Promise<boolean>;

/** The code in a spoiler, unless it hands out more than the actor may grant. */
async function spoiler(code: Code, visible: Visible, lang: Lang): Promise<string> {
  const t = tr(lang);
  if (!(await visible(code))) return t("hidden (above your permissions)", "masqué (au-dessus de tes permissions)");
  const plain = service.readCode(code);
  return plain ? `||${plain.replace(/\|/g, "")}||` : t("unreadable (old format, set a new one)", "illisible (ancien format, à redéfinir)");
}

async function codeLine(code: Code, visible: Visible, lang: Lang): Promise<string> {
  const name = code.name ? `**${code.name}** · ` : "";
  return `${name}${await spoiler(code, visible, lang)} → <@&${code.role_id}>${code.channel_id ? ` · <#${code.channel_id}>` : ""}`;
}

const dashboardLink = (panel: Panel, lang: Lang): APIButtonComponent => ({
  type: ComponentType.Button,
  style: ButtonStyle.Link,
  url: `${config.publicUrl}/guilds/${panel.guild_id}/panels/${panel.id}`,
  label: tr(lang)("Dashboard", "Interface web"),
});

async function panelView(panel: Panel, lang: Lang, actor: service.Actor): Promise<APIInteractionResponseCallbackData> {
  const t = tr(lang);
  const visible = await service.codeAccess(panel.guild_id, actor);
  const buttons = await store.panelButtons(panel.id);
  const codes = await store.panelCodes(panel.id);
  const lines = [`### ⚙️ ${panel.title}`, `-# <#${panel.channel_id}>`];
  if (!buttons.length) lines.push("", t("No button yet. Add one with the menu below.", "Aucun bouton pour l'instant. Ajoute-en un avec le menu ci-dessous."));
  for (const b of buttons) {
    const list = codes.get(b.id) ?? [];
    lines.push("", `${b.enabled ? "🟢" : "⚪"} **${b.emoji ? `${b.emoji} ` : ""}${b.label}**`);
    for (const code of list) lines.push(`-# ${await codeLine(code, visible, lang)}`);
  }
  const extra: APIComponentInContainer[] = [
    {
      type: ComponentType.ActionRow,
      components: [
        {
          type: ComponentType.StringSelect,
          custom_id: ids.pm("pick", panel.id),
          placeholder: t("Edit or add a button…", "Modifier ou ajouter un bouton…"),
          options: [
            ...buttons.slice(0, 24).map((b) => ({
              label: truncate(b.label, 100),
              value: b.id,
              description: b.enabled ? undefined : t("Disabled", "Désactivé"),
            })),
            { label: t("Add a button", "Ajouter un bouton"), value: "add", emoji: { name: "➕" } },
          ],
        },
      ],
    },
  ];
  return card(COLORS.info, truncate(lines.join("\n"), 3800), [button_(ids.pm("text", panel.id), t("Edit the title and text", "Modifier le titre et le texte")), button_(ids.pm("stats", panel.id), t("Stats", "Statistiques")), dashboardLink(panel, lang)], extra);
}

async function buttonView(button: Button, lang: Lang, actor: service.Actor): Promise<APIInteractionResponseCallbackData> {
  const c = common(lang);
  const visible = await service.codeAccess(button.guild_id, actor);
  const codes = await store.buttonCodes(button.id);
  const lines = [
    `### ${button.emoji ? `${button.emoji} ` : ""}${button.label}`,
    `${c.t("Status", "État")}${c.sep}${button.enabled ? c.t("enabled", "actif") : c.t("disabled", "désactivé")}`,
    `${c.t("Codes", "Codes")}${c.sep}${button.case_sensitive ? c.t("case and accents matter", "majuscules et accents comptent") : c.t("case and accents ignored", "majuscules et accents ignorés")}`,
  ];
  if (button.description) lines.push(`${c.t("Text", "Texte")}${c.sep}${button.description}`);
  lines.push("");
  for (const code of codes) lines.push(`• ${await codeLine(code, visible, lang)}`);
  if (codes.length > 1) lines.push("", c.t("-# The code typed decides the role.", "-# Le code tapé détermine le rôle."));

  const extra: APIComponentInContainer[] = [
    {
      type: ComponentType.ActionRow,
      components: [
        {
          type: ComponentType.StringSelect,
          custom_id: ids.pm("pickcode", button.id),
          placeholder: c.t("Edit or add a code…", "Modifier ou ajouter un code…"),
          options: [
            ...codes.slice(0, 24).map((code, n) => ({ label: truncate(code.name ?? `Code ${n + 1}`, 100), value: code.id })),
            { label: c.t("Add a code", "Ajouter un code"), value: "add", emoji: { name: "➕" } },
          ],
        },
      ],
    },
  ];
  return card(
    COLORS.info,
    truncate(lines.join("\n"), 3800),
    [
      button_(ids.pm("editbtn", button.id), c.edit, ButtonStyle.Primary),
      button_(ids.pm("togglebtn", button.id), button.enabled ? c.t("Disable", "Désactiver") : c.t("Enable", "Activer")),
      button_(ids.pm("delbtn", button.id), c.del, ButtonStyle.Danger),
      button_(ids.pm("btnstats", button.id), c.t("Stats", "Statistiques")),
      button_(ids.pm("home", button.panel_id), c.back),
    ],
    extra,
  );
}

async function codeView(code: Code, lang: Lang, actor: service.Actor): Promise<APIInteractionResponseCallbackData> {
  const c = common(lang);
  const visible = await service.codeAccess(code.guild_id, actor);
  const lines = [
    `### ${code.name ?? "Code"}`,
    `Code${c.sep}${await spoiler(code, visible, lang)}`,
    `${c.t("Role", "Rôle")}${c.sep}<@&${code.role_id}>`,
    `${c.t("Channel", "Salon")}${c.sep}${
      code.channel_id
        ? `<#${code.channel_id}>${code.manage_permissions ? c.t(" (permissions managed by Lockroom)", " (permissions gérées par Lockroom)") : ""}`
        : c.t("none", "aucun")
    }`,
  ];
  return card(COLORS.info, lines.join("\n"), [
    button_(ids.pm("editcode", code.id), c.edit, ButtonStyle.Primary),
    button_(ids.pm("delcode", code.id), c.del, ButtonStyle.Danger),
    button_(ids.pm("viewbtn", code.button_id), c.back),
  ]);
}

function confirmCard(title: string, notes: string[], okId: string, cancelId: string, lang: Lang): APIInteractionResponseCallbackData {
  const c = common(lang);
  return card(COLORS.error, `### ${title}\n${notes.filter(Boolean).join(" ")}`, [button_(okId, c.del, ButtonStyle.Danger), button_(cancelId, c.cancel)]);
}

function cleanupNotes(codes: Code[], lang: Lang): string[] {
  const t = tr(lang);
  return [
    codes.some((x) => x.role_managed) ? t("Roles created by Lockroom will be deleted.", "Les rôles créés par Lockroom seront supprimés.") : "",
    codes.some((x) => x.manage_permissions) ? t("Channel permissions will be restored.", "Les permissions des salons seront restaurées.") : "",
  ];
}

async function onManager(i: APIMessageComponentInteraction, action: string, id: string, lang: Lang): Promise<APIInteractionResponse> {
  const c = common(lang);
  const member = i.member!;
  if (!canManageGuild(member.permissions)) return ephemeral(errorCard(c.notAdmin));
  const actor = { id: member.user.id };
  const value = "values" in i.data ? i.data.values[0] : undefined;

  if (action === "home" || action === "text" || action === "pick" || action === "stats") {
    const panel = await store.getPanel(id);
    if (!panel || panel.guild_id !== i.guild_id) return ephemeral(errorCard(c.noPanel));
    if (action === "home") return within(i, "update", () => panelView(panel, lang, actor));
    if (action === "stats") return within(i, "update", () => panelStatsView(panel, lang));
    if (action === "text") return { type: InteractionResponseType.Modal, data: panelModal(ids.pm("textok", panel.id), lang, panel) };
    if (value === "add") return { type: InteractionResponseType.Modal, data: newButtonModal(panel.id, lang) };
    const button = value ? await store.getButton(value) : undefined;
    if (!button || button.panel_id !== panel.id) return ephemeral(errorCard(c.noButton));
    return within(i, "update", () => buttonView(button, lang, actor));
  }

  if (["viewbtn", "editbtn", "togglebtn", "delbtn", "delbtnok", "pickcode", "btnstats"].includes(action)) {
    const button = await store.getButton(id);
    if (!button || button.guild_id !== i.guild_id) return ephemeral(errorCard(c.noButton));
    switch (action) {
      case "viewbtn":
        return within(i, "update", () => buttonView(button, lang, actor));
      case "btnstats":
        return within(i, "update", () => buttonStatsView(button, lang));
      case "editbtn":
        return { type: InteractionResponseType.Modal, data: editButtonModal(button, lang) };
      case "togglebtn":
        return within(i, "update", async () => buttonView(await service.updateButton(button, { label: button.label, enabled: !button.enabled }), lang, actor));
      case "delbtn": {
        const codes = await store.buttonCodes(button.id);
        return within(i, "update", async () =>
          confirmCard(c.t(`Delete the button "${button.label}"?`, `Supprimer le bouton « ${button.label} » ?`), cleanupNotes(codes, lang), ids.pm("delbtnok", button.id), ids.pm("viewbtn", button.id), lang),
        );
      }
      case "delbtnok":
        return within(i, "update", async () => {
          await service.deleteButton(button, actor);
          const panel = await store.getPanel(button.panel_id);
          return panel ? panelView(panel, lang, actor) : card(COLORS.muted, c.t("Button deleted.", "Bouton supprimé."));
        });
      case "pickcode": {
        if (value === "add") return { type: InteractionResponseType.Modal, data: newCodeModal(button.id, lang) };
        const code = value ? await store.getCode(value) : undefined;
        if (!code || code.button_id !== button.id) return ephemeral(errorCard(c.noCode));
        return within(i, "update", async () => codeView(code, lang, actor));
      }
    }
  }

  const code = await store.getCode(id);
  if (!code || code.guild_id !== i.guild_id) return ephemeral(errorCard(c.noCode));
  switch (action) {
    case "editcode":
      if (!(await (await service.codeAccess(code.guild_id, actor))(code))) {
        return ephemeral(errorCard(c.t("This code hands out a role or a channel above your own permissions.", "Ce code donne un rôle ou un salon au-dessus de tes permissions.")));
      }
      return { type: InteractionResponseType.Modal, data: editCodeModal(code, service.readCode(code), lang) };
    case "delcode":
      return within(i, "update", async () =>
        confirmCard(c.t("Delete this code?", "Supprimer ce code ?"), cleanupNotes([code], lang), ids.pm("delcodeok", code.id), ids.pm("viewbtn", code.button_id), lang),
      );
    case "delcodeok":
      return within(i, "update", async () => {
        await service.deleteCode(code, actor);
        const button = await store.getButton(code.button_id);
        return button ? buttonView(button, lang, actor) : card(COLORS.muted, c.t("Code deleted.", "Code supprimé."));
      });
  }
  return ephemeral(errorCard(c.t("Unknown action.", "Action inconnue.")));
}

// ---------- Stats ----------

const bold = (n: number) => `**${n}**`;
const ago = (d: Date | null, lang: Lang) => (d ? `<t:${Math.floor(new Date(d).getTime() / 1000)}:R>` : tr(lang)("never", "jamais"));
/** "1 code", "3 codes" in the member's language. */
const count = (n: number, lang: Lang, en: [string, string], fr: [string, string]) => {
  const [one, many] = lang === "fr" ? fr : en;
  return `${bold(n)} ${(lang === "fr" ? n <= 1 : n === 1) ? one : many}`;
};

function summary(s: store.Stats, lang: Lang): string[] {
  const t = tr(lang);
  return [
    t(`Members with a role: ${bold(s.members)}`, `Membres avec un rôle : ${bold(s.members)}`),
    t(
      `Roles assigned: ${bold(s.assigned_7d)} in 7 days · ${bold(s.assigned_30d)} in 30 days · ${bold(s.assigned_all)} in total`,
      `Rôles attribués : ${bold(s.assigned_7d)} sur 7 jours · ${bold(s.assigned_30d)} sur 30 jours · ${bold(s.assigned_all)} au total`,
    ),
    t(`Roles removed: ${bold(s.removed_30d)} in 30 days`, `Rôles retirés : ${bold(s.removed_30d)} sur 30 jours`),
    t(`Incorrect codes: ${bold(s.fails_24h)} in 24 h · ${bold(s.fails_7d)} in 7 days`, `Codes incorrects : ${bold(s.fails_24h)} sur 24 h · ${bold(s.fails_7d)} sur 7 jours`),
    t(`Lockouts: ${bold(s.lockouts_7d)} in 7 days`, `Blocages : ${bold(s.lockouts_7d)} sur 7 jours`),
    t(`Last role assigned: ${ago(s.last_assigned, lang)}`, `Dernier rôle attribué : ${ago(s.last_assigned, lang)}`),
  ];
}

function buttonLine(b: store.ButtonStatsRow, lang: Lang): string {
  const t = tr(lang);
  const off = b.enabled ? "" : t(" · disabled", " · désactivé");
  return [
    `**${b.label}**${off}`,
    count(b.members, lang, ["member", "members"], ["membre", "membres"]),
    t(`${bold(b.assigned_30d)} assigned in 30 days`, `${bold(b.assigned_30d)} attribués sur 30 jours`),
    t(`${bold(b.fails_7d)} incorrect in 7 days`, `${bold(b.fails_7d)} incorrects sur 7 jours`),
  ].join(" · ");
}

async function guildStatsView(guildId: string, lang: Lang): Promise<APIInteractionResponseCallbackData> {
  const t = tr(lang);
  const [s, rows, panels] = await Promise.all([store.stats({ guildId }), store.buttonStats({ guildId }), store.guildPanels(guildId)]);
  const channelOf = new Map(panels.map((p) => [p.id, p.channel_id]));
  const lines = [
    t("### 📊 Server stats", "### 📊 Statistiques du serveur"),
    `-# ${[
      count(s.panels, lang, ["panel", "panels"], ["panneau", "panneaux"]),
      count(s.buttons, lang, ["button", "buttons"], ["bouton", "boutons"]),
      count(s.codes, lang, ["code", "codes"], ["code", "codes"]),
    ].join(" · ")}`,
    "",
    ...summary(s, lang),
  ];
  const top = rows.filter((r) => r.assigned_30d > 0).sort((a, b) => b.assigned_30d - a.assigned_30d).slice(0, 10);
  lines.push("", t("**Most used buttons, last 30 days**", "**Boutons les plus utilisés sur 30 jours**"));
  if (!top.length) lines.push(t("-# No role assigned in the last 30 days.", "-# Aucun rôle attribué ces 30 derniers jours."));
  top.forEach((r, n) => {
    const where = channelOf.get(r.panel_id);
    lines.push(`${n + 1}. **${r.label}**${where ? ` · <#${where}>` : ""} · ${t(`${bold(r.assigned_30d)} roles assigned`, `${bold(r.assigned_30d)} rôles attribués`)}`);
  });
  const url = `${config.publicUrl}/guilds/${guildId}`;
  return card(COLORS.info, truncate(lines.join("\n"), 3800), [
    { type: ComponentType.Button, style: ButtonStyle.Link, url, label: t("Open the dashboard", "Ouvrir l'interface") },
  ]);
}

async function panelStatsView(panel: Panel, lang: Lang): Promise<APIInteractionResponseCallbackData> {
  const t = tr(lang);
  const [s, rows] = await Promise.all([store.stats({ panelId: panel.id }), store.buttonStats({ panelId: panel.id })]);
  const lines = [
    t(`### 📊 Stats: ${panel.title}`, `### 📊 Statistiques : ${panel.title}`),
    `-# <#${panel.channel_id}> · ${count(s.buttons, lang, ["button", "buttons"], ["bouton", "boutons"])} · ${count(s.codes, lang, ["code", "codes"], ["code", "codes"])}`,
    "",
    ...summary(s, lang),
  ];
  if (rows.length) lines.push("", t("**Buttons**", "**Boutons**"), ...rows.map((r) => `• ${buttonLine(r, lang)}`));
  return card(COLORS.info, truncate(lines.join("\n"), 3800), [button_(ids.pm("home", panel.id), common(lang).back)]);
}

async function buttonStatsView(button: Button, lang: Lang): Promise<APIInteractionResponseCallbackData> {
  const t = tr(lang);
  const [s, rows, events] = await Promise.all([store.stats({ buttonId: button.id }), store.codeStats(button.id), store.buttonEvents(button.id, 8)]);
  const roleOf = new Map(rows.map((r) => [r.id, r.role_id]));
  const lines = [
    t(`### 📊 Stats: ${button.label}`, `### 📊 Statistiques : ${button.label}`),
    `-# ${count(s.codes, lang, ["code", "codes"], ["code", "codes"])}`,
    "",
    ...summary(s, lang),
    "",
    t("**Codes**", "**Codes**"),
    ...rows.map((r, n) =>
      [
        `• **${r.name ?? `Code ${n + 1}`}** → <@&${r.role_id}>`,
        count(r.members, lang, ["member", "members"], ["membre", "membres"]),
        t(`${bold(r.assigned_30d)} assigned in 30 days`, `${bold(r.assigned_30d)} attribués sur 30 jours`),
        t(`last ${ago(r.last_assigned, lang)}`, `dernier ${ago(r.last_assigned, lang)}`),
      ].join(" · "),
    ),
  ];
  if (events.length) {
    lines.push("", t("**Recent activity**", "**Activité récente**"));
    for (const e of events) {
      const role = e.code_id && roleOf.get(e.code_id) ? `<@&${roleOf.get(e.code_id)}>` : t("a role", "un rôle");
      const what = {
        unlock: t(`got ${role}`, `a reçu ${role}`),
        release: t(`removed ${role}`, `a retiré ${role}`),
        revoke: t(`lost ${role} (removed by an admin)`, `a perdu ${role} (retiré par un admin)`),
        fail: t("incorrect code", "code incorrect"),
        cooldown: t("lockout", "blocage"),
      }[e.kind];
      lines.push(`-# ${ago(e.created_at, lang)} <@${e.user_id}> ${what}`);
    }
  }
  return card(COLORS.info, truncate(lines.join("\n"), 3800), [button_(ids.pm("viewbtn", button.id), common(lang).back)]);
}

// ---------- Modals ----------

async function onModal(i: APIModalSubmitInteraction): Promise<APIInteractionResponse> {
  const lang = langOf(i.locale);
  const c = common(lang);
  const parts = i.data.custom_id.split(":");
  if (parts[0] !== "lr" || !i.member || !i.guild_id) return ephemeral(errorCard(c.unknownForm));
  const member = i.member;
  const guildId = i.guild_id;

  if (parts[1] === "code" && parts[2]) {
    const button = await store.getButton(parts[2]);
    if (!button || button.guild_id !== guildId) return ephemeral(errorCard(c.noButton));
    return onCodeSubmit(i, button, member, lang);
  }

  if (!canManageGuild(member.permissions)) return ephemeral(errorCard(c.notAdmin));
  const actor = { id: member.user.id };
  const panelChannelId = i.channel?.id ?? "";

  if (parts[1] === "newpanel") {
    return within(i, "new", async () => {
      await store.upsertGuild(guildId);
      const panel = await service.createPanel(guildId, {
        channelId: panelChannelId,
        title: modalValue(i, "title"),
        description: modalValue(i, "description"),
        color: parseColor(modalValue(i, "color"), 0xf5a524),
        imageUrl: modalValue(i, "image") || null,
        botName: modalValue(i, "botname") || null,
      });
      // Posted empty so it can be right-clicked to add buttons.
      try {
        await service.publishPanel(panel.id, { force: true });
      } catch (err) {
        await service.deletePanel(panel, actor).catch(() => {});
        throw err;
      }
      return panelView(panel, lang, actor);
    });
  }

  if (parts[1] === "create" && parts[2]) {
    const channelId = parts[2];
    const roleId = parts[3] && parts[3] !== "-" ? parts[3] : null;
    return within(i, "new", async () => {
      await store.upsertGuild(guildId);
      const label = modalValue(i, "label");
      const panel = await service.createPanel(guildId, { channelId: panelChannelId, title: label, description: modalValue(i, "description") });
      try {
        await service.createButton(panel, { label }, { password: modalValue(i, "password"), roleId, channelId, managePermissions: true }, actor);
      } catch (err) {
        await service.deletePanel(panel, actor).catch(() => {});
        throw err;
      }
      const [code] = await store.buttonCodes((await store.panelButtons(panel.id))[0]!.id);
      return card(
        COLORS.success,
        [
          c.t(`### <#${channelId}> is protected`, `### <#${channelId}> est protégé`),
          c.t(`Panel posted here. The right code assigns <@&${code!.role_id}>.`, `Panneau publié ici. Le bon code attribue <@&${code!.role_id}>.`),
          c.t(
            `-# To edit it: right-click the panel > Apps > ${MANAGE_COMMAND.en}.`,
            `-# Pour modifier : clic droit sur le panneau > Applications > ${MANAGE_COMMAND.fr}.`,
          ),
        ].join("\n"),
      );
    });
  }

  if (parts[1] !== "pm" || !parts[2] || !parts[3]) return ephemeral(errorCard(c.unknownForm));
  const [, , action, id] = parts as [string, string, string, string];

  if (action === "textok" || action === "addbtnok") {
    const panel = await store.getPanel(id);
    if (!panel || panel.guild_id !== guildId) return ephemeral(errorCard(c.noPanel));
    if (action === "textok") {
      return within(i, "update", async () =>
        panelView(
          await service.updatePanel(panel, {
            channelId: panel.channel_id,
            title: modalValue(i, "title"),
            description: modalValue(i, "description"),
            color: parseColor(modalValue(i, "color"), panel.color),
            imageUrl: modalValue(i, "image") || null,
            botName: modalValue(i, "botname") || null,
          }),
          lang,
          actor,
        ),
      );
    }
    return within(i, "update", async () => {
      const channelId = modalSelection(i, "channel");
      await service.createButton(
        panel,
        { label: modalValue(i, "label"), description: modalValue(i, "description") },
        { password: modalValue(i, "password"), roleId: modalSelection(i, "role"), channelId, managePermissions: !!channelId },
        actor,
      );
      return panelView(panel, lang, actor);
    });
  }

  if (action === "editbtnok" || action === "addcodeok") {
    const button = await store.getButton(id);
    if (!button || button.guild_id !== guildId) return ephemeral(errorCard(c.noButton));
    if (action === "editbtnok") {
      return within(i, "update", async () =>
        buttonView(
          await service.updateButton(button, { label: modalValue(i, "label"), emoji: modalValue(i, "emoji") || null, description: modalValue(i, "description") }),
          lang,
          actor,
        ),
      );
    }
    return within(i, "update", async () => {
      const channelId = modalSelection(i, "channel");
      await service.createCode(
        button,
        { password: modalValue(i, "password"), name: modalValue(i, "name") || null, roleId: modalSelection(i, "role"), channelId, managePermissions: !!channelId },
        actor,
      );
      return buttonView(button, lang, actor);
    });
  }

  if (action === "editcodeok") {
    const code = await store.getCode(id);
    if (!code || code.guild_id !== guildId) return ephemeral(errorCard(c.noCode));
    return within(i, "update", async () => {
      const channelId = modalSelection(i, "channel");
      const updated = await service.updateCode(
        code,
        {
          password: modalValue(i, "password"),
          name: modalValue(i, "name") || null,
          roleId: modalSelection(i, "role") ?? code.role_id,
          channelId,
          managePermissions: channelId === code.channel_id ? code.manage_permissions : !!channelId,
        },
        actor,
      );
      return codeView(updated, lang, actor);
    });
  }
  return ephemeral(errorCard(c.unknownForm));
}
