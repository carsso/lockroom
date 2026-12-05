import {
  ButtonStyle,
  ChannelType,
  ComponentType,
  MessageFlags,
  SelectMenuDefaultValueType,
  SeparatorSpacingSize,
  TextInputStyle,
  type APIActionRowComponent,
  type APIButtonComponent,
  type APIButtonComponentWithCustomId,
  type APIComponentInContainer,
  type APIComponentInLabel,
  type APIInteractionResponseCallbackData,
  type APIMessageTopLevelComponent,
  type APIModalInteractionResponseCallbackComponent,
  type APIModalInteractionResponseCallbackData,
  type RESTPostAPIChannelMessageJSONBody,
} from "discord-api-types/v10";
import { tr, type Lang } from "../i18n.js";
import type { Button, Code, Panel } from "../panels/types.js";

export const COLORS = { success: 0x3ba55d, error: 0xed4245, info: 0xf5a524, muted: 0x80848e };

export const ids = {
  enter: (buttonId: string) => `lr:enter:${buttonId}`,
  code: (buttonId: string) => `lr:code:${buttonId}`,
  release: (codeId: string) => `lr:release:${codeId}`,
  newPanel: () => "lr:newpanel",
  settings: () => "lr:settings",
  // Panel manager (message context menu)
  pm: (action: string, id: string) => `lr:pm:${action}:${id}`,
};

export function emojiOf(value: string | null | undefined) {
  if (!value) return undefined;
  const custom = /^<(a?):(\w+):(\d+)>$/.exec(value);
  if (custom) return { id: custom[3], name: custom[2], animated: custom[1] === "a" };
  return { name: value };
}

const STYLES = [ButtonStyle.Primary, ButtonStyle.Secondary, ButtonStyle.Success, ButtonStyle.Danger];
const styleOf = (n: number) => (STYLES.includes(n) ? n : ButtonStyle.Primary) as APIButtonComponentWithCustomId["style"];

function panelButton(button: Button, active: boolean): APIButtonComponent {
  return {
    type: ComponentType.Button,
    style: active ? styleOf(button.style) : ButtonStyle.Secondary,
    custom_id: ids.enter(button.id),
    label: truncate(button.label, 80),
    emoji: emojiOf(button.emoji),
    disabled: !active,
  };
}

function rows(buttons: APIButtonComponent[]): APIActionRowComponent<APIButtonComponent>[] {
  const out: APIActionRowComponent<APIButtonComponent>[] = [];
  for (let i = 0; i < buttons.length; i += 5) out.push({ type: ComponentType.ActionRow, components: buttons.slice(i, i + 5) });
  return out;
}

/**
 * Title and text, then the buttons: a list (text + button) when some button has a text,
 * plain rows of buttons otherwise. A button without codes shows as disabled.
 */
export function renderPanel(panel: Panel, buttons: Button[], codes: Map<string, Code[]>, lang: Lang): RESTPostAPIChannelMessageJSONBody {
  const t = tr(lang);
  const inner: APIComponentInContainer[] = [];
  if (panel.image_url) inner.push({ type: ComponentType.MediaGallery, items: [{ media: { url: panel.image_url } }] });
  inner.push({ type: ComponentType.TextDisplay, content: `## ${panel.title}${panel.description ? `\n${panel.description}` : ""}` });

  const active = (b: Button) => b.enabled && (codes.get(b.id)?.length ?? 0) > 0;
  // Each list entry costs 3 components; Discord allows 40 per message.
  const asList = buttons.some((b) => b.description) && inner.length + buttons.length * 3 + 2 <= 40;

  if (!buttons.length) {
    inner.push({ type: ComponentType.TextDisplay, content: `-# ${t("No button yet.", "Aucun bouton pour l'instant.")}` });
  } else if (asList) {
    inner.push({ type: ComponentType.Separator, divider: true, spacing: SeparatorSpacingSize.Small });
    for (const b of buttons) {
      const title = `**${b.label}**${b.enabled ? "" : t(" · disabled", " · désactivé")}`;
      inner.push({
        type: ComponentType.Section,
        components: [{ type: ComponentType.TextDisplay, content: b.description ? `${title}\n${b.description}` : title }],
        accessory: panelButton(b, active(b)),
      });
    }
  } else {
    inner.push(...rows(buttons.map((b) => panelButton(b, active(b)))));
  }

  return {
    flags: MessageFlags.IsComponentsV2,
    components: [{ type: ComponentType.Container, accent_color: panel.color, components: inner }],
    allowed_mentions: { parse: [] },
  };
}

/** Ephemeral card: colored container with text and optional rows of components. */
export function card(
  color: number,
  text: string,
  buttons: APIButtonComponent[] = [],
  extra: APIComponentInContainer[] = [],
): APIInteractionResponseCallbackData {
  const inner: APIComponentInContainer[] = [{ type: ComponentType.TextDisplay, content: text }, ...extra];
  if (buttons.length) inner.push(...rows(buttons));
  const components: APIMessageTopLevelComponent[] = [{ type: ComponentType.Container, accent_color: color, components: inner }];
  return { flags: MessageFlags.Ephemeral | MessageFlags.IsComponentsV2, components, allowed_mentions: { parse: [] } };
}

export const errorCard = (text: string) => card(COLORS.error, `### ❌ ${text}`);

export function releaseButton(code: Code, lang: Lang): APIButtonComponent {
  return { type: ComponentType.Button, style: ButtonStyle.Secondary, custom_id: ids.release(code.id), label: tr(lang)("Remove my role", "Retirer mon rôle") };
}

export function button(customId: string, label: string, style: APIButtonComponentWithCustomId["style"] = ButtonStyle.Secondary, emoji?: string): APIButtonComponent {
  return { type: ComponentType.Button, style, custom_id: customId, label, emoji: emoji ? { name: emoji } : undefined };
}

// ---------- Modals ----------

type TextOpts = { required?: boolean; value?: string | null; paragraph?: boolean; max?: number; description?: string; placeholder?: string };

export function textField(custom_id: string, label: string, opts: TextOpts = {}): APIModalInteractionResponseCallbackComponent {
  return {
    type: ComponentType.Label,
    label,
    description: opts.description,
    component: {
      type: ComponentType.TextInput,
      custom_id,
      style: opts.paragraph ? TextInputStyle.Paragraph : TextInputStyle.Short,
      required: opts.required ?? false,
      value: opts.value || undefined,
      max_length: opts.max ?? 200,
      placeholder: opts.placeholder,
    },
  };
}

function labeled(label: string, component: APIComponentInLabel, description?: string): APIModalInteractionResponseCallbackComponent {
  return { type: ComponentType.Label, label, description, component };
}

const caseHint = (caseSensitive: boolean, lang: Lang) =>
  caseSensitive
    ? tr(lang)("Case and accents matter.", "Majuscules et accents comptent.")
    : tr(lang)("Case and accents are ignored.", "Majuscules et accents ne comptent pas.");

export function codeModal(button: Button, fails: number, lang: Lang): APIModalInteractionResponseCallbackData {
  const components: APIModalInteractionResponseCallbackComponent[] = [];
  if (fails > 0) components.push({ type: ComponentType.TextDisplay, content: `-# ${attemptsLeft(button.max_attempts - fails, lang)}` });
  components.push(textField("code", "Code", { required: true, description: caseHint(button.case_sensitive, lang) }));
  return { custom_id: ids.code(button.id), title: truncate(button.label, 45), components };
}

export function attemptsLeft(n: number, lang: Lang): string {
  const s = n > 1 ? "s" : "";
  return tr(lang)(`${n} attempt${s} left before a lockout.`, `${n} essai${s} restant${s} avant blocage.`);
}

/** Where arrivals are announced. Lockroom never touches channel permissions. */
const announceSelect = (lang: Lang, value?: string | null) =>
  labeled(
    tr(lang)("Announce arrivals in (optional)", "Annoncer les arrivées dans (facultatif)"),
    {
      type: ComponentType.ChannelSelect,
      custom_id: "channel",
      channel_types: [ChannelType.GuildText, ChannelType.GuildAnnouncement, ChannelType.GuildVoice],
      required: false,
      min_values: 0,
      max_values: 1,
      default_values: value ? [{ id: value, type: SelectMenuDefaultValueType.Channel }] : undefined,
    },
    tr(lang)("Posts “👋 @member joined @role” there.", "Y poste « 👋 @membre a rejoint @rôle ».")
  );

const roleSelect = (lang: Lang, value?: string | null) =>
  labeled(
    tr(lang)("Role", "Rôle"),
    {
      type: ComponentType.RoleSelect,
      custom_id: "role",
      required: false,
      min_values: 0,
      max_values: 1,
      default_values: value ? [{ id: value, type: SelectMenuDefaultValueType.Role }] : undefined,
    },
    tr(lang)("Leave empty and Lockroom creates a role.", "Laisse vide pour que Lockroom crée un rôle."),
  );

export interface SettingsDefaults {
  logChannelId: string | null;
  language: Lang | null;
  botName: string | null;
  botUsername: string;
}

/** /lockroom settings: the same server settings as on the dashboard. */
export function settingsModal(cur: SettingsDefaults, lang: Lang): APIModalInteractionResponseCallbackData {
  const t = tr(lang);
  const langOption = (value: string, label: string, description?: string) => ({ value, label, description, default: (cur.language ?? "auto") === value });
  return {
    custom_id: ids.settings(),
    title: t("Lockroom settings", "Réglages Lockroom"),
    components: [
      labeled(
        t("Log channel (optional)", "Salon des logs (facultatif)"),
        {
          type: ComponentType.ChannelSelect,
          custom_id: "log",
          channel_types: [ChannelType.GuildText, ChannelType.GuildAnnouncement],
          required: false,
          min_values: 0,
          max_values: 1,
          default_values: cur.logChannelId ? [{ id: cur.logChannelId, type: SelectMenuDefaultValueType.Channel }] : undefined,
        },
        t("Roles assigned and removed, lockouts. Empty: no log.", "Rôles attribués et retirés, blocages. Vide : pas de logs."),
      ),
      labeled(t("Language", "Langue"), {
        type: ComponentType.RadioGroup,
        custom_id: "lang",
        required: true,
        options: [
          langOption("auto", t("Server's Discord language", "Langue Discord du serveur")),
          langOption("en", "English"),
          langOption("fr", "Français"),
        ],
      }, t("Panels, announcements and log. Replies follow each member's language.", "Panneaux, annonces et logs. Les réponses suivent la langue de chaque membre.")),
      textField("botname", t("Bot name on this server", "Nom du bot sur ce serveur"), { value: cur.botName, max: 32, placeholder: cur.botUsername }),
      labeled(
        t("Bot avatar on this server", "Avatar du bot sur ce serveur"),
        { type: ComponentType.FileUpload, custom_id: "avatar", required: false, min_values: 0, max_values: 1 },
        t("PNG, JPEG, GIF or WebP, 4 MB max. Empty: unchanged.", "PNG, JPEG, GIF ou WebP, 4 Mo maximum. Vide : inchangé."),
      ),
      labeled(t("Back to the default avatar", "Revenir à l'avatar par défaut"), { type: ComponentType.Checkbox, custom_id: "resetavatar" }),
    ],
  };
}

export function panelModal(customId: string, lang: Lang, panel?: Panel): APIModalInteractionResponseCallbackData {
  const t = tr(lang);
  return {
    custom_id: customId,
    title: panel ? t("Edit the panel", "Modifier le panneau") : t("New panel", "Nouveau panneau"),
    components: [
      textField("title", t("Title", "Titre"), { required: true, value: panel?.title, max: 200 }),
      textField("description", t("Text", "Texte"), { paragraph: true, value: panel?.description, max: 2000 }),
      textField("color", t("Color", "Couleur"), { value: panel ? `#${panel.color.toString(16).padStart(6, "0")}` : "#f5a524", max: 7, placeholder: "#f5a524" }),
      textField("botname", t("Bot name on this panel (optional)", "Nom du bot sur ce panneau (facultatif)"), {
        value: panel?.bot_name,
        max: 80,
        placeholder: "Lockroom",
      }),
    ],
  };
}

export function newButtonModal(panelId: string, lang: Lang): APIModalInteractionResponseCallbackData {
  const t = tr(lang);
  return {
    custom_id: ids.pm("addbtnok", panelId),
    title: t("New button", "Nouveau bouton"),
    components: [
      textField("label", t("Button label", "Texte du bouton"), { required: true, max: 80, placeholder: t("Join the staff", "Rejoindre le staff") }),
      textField("password", "Code", { required: true }),
      roleSelect(lang),
      announceSelect(lang),
      textField("description", t("Text under the button (optional)", "Texte sous le bouton (facultatif)"), { paragraph: true, max: 1000 }),
    ],
  };
}

export function editButtonModal(button: Button, lang: Lang): APIModalInteractionResponseCallbackData {
  const t = tr(lang);
  return {
    custom_id: ids.pm("editbtnok", button.id),
    title: truncate(t(`Edit: ${button.label}`, `Modifier : ${button.label}`), 45),
    components: [
      textField("label", t("Button label", "Texte du bouton"), { required: true, value: button.label, max: 80 }),
      textField("emoji", t("Emoji", "Emoji"), { value: button.emoji, max: 64, placeholder: "🔒" }),
      textField("description", t("Text under the button", "Texte sous le bouton"), { paragraph: true, value: button.description, max: 1000 }),
    ],
  };
}

export function newCodeModal(buttonId: string, lang: Lang): APIModalInteractionResponseCallbackData {
  const t = tr(lang);
  return {
    custom_id: ids.pm("addcodeok", buttonId),
    title: t("New code", "Nouveau code"),
    components: [
      textField("password", "Code", { required: true }),
      textField("name", t("Name (optional, only for admins)", "Nom (facultatif, visible des admins)"), { max: 80, placeholder: t("Team A", "Équipe A") }),
      roleSelect(lang),
      announceSelect(lang),
    ],
  };
}

export function editCodeModal(code: Code, plain: string | null, lang: Lang): APIModalInteractionResponseCallbackData {
  const t = tr(lang);
  return {
    custom_id: ids.pm("editcodeok", code.id),
    title: t("Edit the code", "Modifier le code"),
    components: [
      textField("password", "Code", {
        required: !plain,
        value: plain,
        description: plain ? undefined : t("Old unreadable format: enter a new code.", "Ancien format illisible : saisis un nouveau code."),
      }),
      textField("name", t("Name (optional, only for admins)", "Nom (facultatif, visible des admins)"), { value: code.name, max: 80 }),
      roleSelect(lang, code.role_id),
      announceSelect(lang, code.announce_channel_id),
    ],
  };
}

export function truncate(s: string, max: number): string {
  return s.length <= max ? s : `${s.slice(0, max - 1)}…`;
}

export function formatDuration(seconds: number): string {
  if (seconds < 60) return `${seconds} s`;
  const m = Math.round(seconds / 60);
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60);
  return m % 60 ? `${h} h ${m % 60}` : `${h} h`;
}
