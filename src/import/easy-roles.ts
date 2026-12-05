/**
 * Imports easy-roles menus from a mongoexport of its `guilds` and `secrets` collections.
 *
 *   node dist/import/easy-roles.js --dir ./export [--guild <id>] [--apply] [--delete-old]
 *
 * Each easy-roles menu message becomes a Lockroom panel, each password-protected button a button
 * with one code that reuses the existing role. Channel permissions are left as they are.
 */
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { ComponentType, PermissionFlagsBits, Routes, type APIMessage } from "discord-api-types/v10";
import { migrate, sql } from "../db.js";
import { apiErrorCode, botGuilds, guildChannels, guildRoles, rest } from "../discord/rest.js";
import { tr } from "../i18n.js";
import * as service from "../panels/service.js";
import * as store from "../panels/store.js";
import { DEFAULT_COLOR, MAX_BUTTONS_PER_PANEL, UserError } from "../panels/types.js";

interface ExportedMessage {
  id: string;
  components: string;
}
interface ExportedWebhook {
  channelId: string;
  id: string;
  token: string;
  messages: Record<string, ExportedMessage>;
}
interface ExportedGuild {
  id: string;
  webhooks?: Record<string, ExportedWebhook>;
}
interface ExportedSecret {
  _id: string | { $oid: string };
  text: string;
}

interface ButtonLike {
  type: number;
  custom_id?: string;
  label?: string;
  style?: number;
  emoji?: { id?: string | null; name?: string | null; animated?: boolean };
}

interface PlannedButton {
  name: string;
  emoji: string | null;
  roleId: string;
  password: string;
  style: number;
  channelId: string | null;
  note?: string;
}

interface PlannedPanel {
  guildId: string;
  channelId: string;
  webhook: ExportedWebhook;
  messageId: string;
  title: string;
  description: string;
  color: number;
  imageUrl: string | null;
  buttons: PlannedButton[];
  warnings: string[];
}

const { values: args } = parseArgs({
  options: {
    dir: { type: "string", default: "." },
    guild: { type: "string" },
    apply: { type: "boolean", default: false },
    "delete-old": { type: "boolean", default: false },
  },
});

/** Accepts both `mongoexport --jsonArray` and the default one-document-per-line output. */
async function readExport<T>(file: string): Promise<T[]> {
  const text = (await readFile(file, "utf8")).trim();
  if (!text) return [];
  if (text.startsWith("[")) return JSON.parse(text) as T[];
  return text.split("\n").filter(Boolean).map((line) => JSON.parse(line) as T);
}

const oid = (id: ExportedSecret["_id"]) => (typeof id === "string" ? id : id.$oid);

function emojiString(e: ButtonLike["emoji"]): string | null {
  if (!e?.name) return null;
  return e.id ? `<${e.animated ? "a" : ""}:${e.name}:${e.id}>` : e.name;
}

async function plan(guilds: ExportedGuild[], secrets: Map<string, string>): Promise<PlannedPanel[]> {
  const present = new Set((await botGuilds()).map((g) => g.id));
  const panels: PlannedPanel[] = [];

  for (const g of guilds) {
    if (args.guild && g.id !== args.guild) continue;
    if (!present.has(g.id)) {
      console.log(`⚠️  Server ${g.id}: Lockroom isn't installed there, skipped.`);
      continue;
    }
    const [channels, roles] = await Promise.all([guildChannels(g.id), guildRoles(g.id)]);
    const t = tr(await service.guildLang(g.id));
    const roleName = (id: string) => roles.find((r) => r.id === id)?.name;

    for (const webhook of Object.values(g.webhooks ?? {})) {
      for (const message of Object.values(webhook.messages ?? {})) {
        const imported = await sql`select 1 from buttons where guild_id = ${g.id} and imported_from = ${`easy-roles:${message.id}`} limit 1`;
        if (imported.length) {
          console.log(`↷  Message ${message.id} already imported.`);
          continue;
        }
        const rows = JSON.parse(message.components || "[]") as { components: ButtonLike[] }[];
        const sources = rows.flatMap((r) => r.components).filter((b) => b.type === ComponentType.Button && b.custom_id?.startsWith("addRole|"));
        if (!sources.length) continue;

        const panel: PlannedPanel = {
          guildId: g.id,
          channelId: webhook.channelId,
          webhook,
          messageId: message.id,
          title: t("Private channels", "Salons privés"),
          description: "",
          color: DEFAULT_COLOR,
          imageUrl: null,
          buttons: [],
          warnings: [],
        };

        try {
          const original = (await rest.get(Routes.webhookMessage(webhook.id, webhook.token, message.id), { auth: false })) as APIMessage;
          const embed = original.embeds[0];
          if (embed?.title) panel.title = embed.title;
          if (embed?.description) panel.description = embed.description;
          if (embed?.color) panel.color = embed.color;
          const image = embed?.image?.url ?? null;
          // Attachment URLs are signed and expire; don't carry them over.
          if (image && !/cdn\.discordapp\.com\/attachments|media\.discordapp\.net\/attachments/.test(image)) panel.imageUrl = image;
          else if (image) panel.warnings.push("menu image not carried over (temporary Discord link), set it again from the dashboard");
        } catch (err) {
          panel.warnings.push(`original message unreadable (${apiErrorCode(err) ?? "error"}), default title`);
        }

        for (const button of sources) {
          let state: { roleId?: string; secretId?: string };
          try {
            state = JSON.parse(button.custom_id!.slice("addRole|".length));
          } catch {
            panel.warnings.push(`button "${button.label ?? "?"}": state stored in Redis, can't be recovered`);
            continue;
          }
          if (!state.roleId) continue;
          const role = roles.find((r) => r.id === state.roleId);
          // Same rules as the dashboard: a role of this server, not managed, without Administrator.
          if (!role || role.id === g.id || role.managed || (BigInt(role.permissions) & PermissionFlagsBits.Administrator) !== 0n) {
            panel.warnings.push(`button "${button.label ?? state.roleId}": role ${state.roleId} missing, managed or Administrator, skipped`);
            continue;
          }
          const password = state.secretId ? secrets.get(state.secretId) : undefined;
          if (!password) {
            panel.warnings.push(`button "${button.label ?? roleName(state.roleId) ?? state.roleId}" has no secret code, skipped`);
            continue;
          }
          const opened = channels.filter(
            (ch) =>
              "permission_overwrites" in ch &&
              ch.permission_overwrites?.some((o) => o.id === state.roleId && (BigInt(o.allow) & PermissionFlagsBits.ViewChannel) !== 0n),
          );
          panel.buttons.push({
            name: (button.label || roleName(state.roleId) || t("Button", "Bouton")).slice(0, 80),
            emoji: emojiString(button.emoji),
            roleId: state.roleId,
            password,
            style: button.style && button.style >= 1 && button.style <= 4 ? button.style : 1,
            channelId: opened.length === 1 ? opened[0]!.id : null,
            note: opened.length > 1 ? `opens ${opened.length} channels, no channel link set` : opened.length === 0 ? "no channel detected" : undefined,
          });
        }
        if (panel.buttons.length > MAX_BUTTONS_PER_PANEL) {
          panel.warnings.push(`${panel.buttons.length} buttons, only the first ${MAX_BUTTONS_PER_PANEL} are imported`);
          panel.buttons = panel.buttons.slice(0, MAX_BUTTONS_PER_PANEL);
        }
        if (panel.buttons.length || panel.warnings.length) panels.push(panel);
      }
    }
  }
  return panels;
}

function print(panels: PlannedPanel[]): void {
  for (const p of panels) {
    console.log(`\n📋 ${p.title}  (server ${p.guildId}, channel ${p.channelId}, message ${p.messageId})`);
    for (const l of p.buttons) {
      console.log(`   🔘 ${l.emoji ?? ""} ${l.name} → role ${l.roleId}${l.channelId ? `, channel ${l.channelId}` : ""}${l.note ? ` (${l.note})` : ""}`);
    }
    for (const w of p.warnings) console.log(`   ⚠️  ${w}`);
  }
}

async function apply(panels: PlannedPanel[]): Promise<void> {
  for (const p of panels) {
    if (!p.buttons.length) continue;
    try {
      await store.upsertGuild(p.guildId);
      const panel = await service.createPanel(p.guildId, {
        channelId: p.channelId,
        title: p.title,
        description: p.description,
        color: p.color,
        imageUrl: p.imageUrl,
      });
      for (const [position, l] of p.buttons.entries()) {
        try {
          // Insert directly: createButton would refuse roles placed above the bot, which the
          // admin can still fix afterwards, and would default to lenient matching.
          const source = `easy-roles:${p.messageId}`;
          await sql.begin(async (tx) => {
            const [b] = await tx<{ id: string }[]>`
              insert into buttons (guild_id, panel_id, position, label, emoji, style, case_sensitive, imported_from)
              values (${p.guildId}, ${panel.id}, ${position}, ${l.name}, ${l.emoji}, ${l.style}, true, ${source})
              returning id`;
            await tx`
              insert into codes (guild_id, button_id, role_id, channel_id, manage_permissions, password_enc, imported_from)
              values (${p.guildId}, ${b!.id}, ${l.roleId}, ${l.channelId}, false, ${service.encrypt(l.password)}, ${source})`;
          });
        } catch (err) {
          console.error(`   ❌ ${l.name}: ${err instanceof Error ? err.message : err}`);
        }
      }
      await service.publishPanel(panel.id);
      console.log(`✅ ${p.title} imported (${p.buttons.length} buttons)`);

      if (args["delete-old"]) {
        await rest
          .delete(Routes.webhookMessage(p.webhook.id, p.webhook.token, p.messageId), { auth: false })
          .then(() => console.log("   🗑️  old easy-roles menu deleted"))
          .catch((err) => console.error(`   ⚠️  old menu not deleted (${apiErrorCode(err) ?? err})`));
      }
    } catch (err) {
      console.error(`❌ ${p.title}: ${err instanceof UserError ? err.message : err}`);
    }
  }
}

await migrate();
const guilds = await readExport<ExportedGuild>(join(args.dir!, "guilds.json"));
const secrets = new Map((await readExport<ExportedSecret>(join(args.dir!, "secrets.json"))).map((s) => [oid(s._id), s.text]));
const panels = await plan(guilds, secrets);
print(panels);

if (!panels.some((p) => p.buttons.length)) {
  console.log("\nNothing to import.");
} else if (!args.apply) {
  console.log("\nDry run only. Run again with --apply to import (and --delete-old to delete the old menus).");
} else {
  await apply(panels);
  if (!args["delete-old"]) {
    console.log("\nThe old easy-roles menus are still there. Their buttons will stop working once easy-roles is stopped.");
  }
}
await sql.end();
