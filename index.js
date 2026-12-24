import 'dotenv/config';
import fs from 'fs';
import { Client, GatewayIntentBits, Partials } from 'discord.js';
import path from 'path';
import { fileURLToPath } from 'url';
import {
  getTopMessageUser,
  resetMessageCounts,
  addUserXats,
  incrementMessageCount,
  getUserColorRole,
  removeUserColorRole,
  getUserGradient,
  removeUserGradient,
  getUserBanner,
  removeUserBanner,
  getUserCustomRole,
  removeUserCustomRole,
  getSecretMessage,
  deleteSecretMessage,
  incrementWeeklyHearts,
  getWeeklyHeartsLeaderboard,
  resetWeeklyHearts,
  removeWeeklyHearts,
  incrementWeeklyMessages,
  getWeeklyMessagesLeaderboard,
  resetWeeklyMessages,
  removeWeeklyMessages
} from './db.js';

import { setupPokemonReactions } from './commands/poke.js';
import { revokeBlogAccess } from './commands/blog.js';

// Prevent duplicate starts
if (global.xatBotStarted) {
  console.log('[WARN] Duplicate bot start detected - exiting');
  process.exit(0);
}
global.xatBotStarted = true;

global.lootboxActive = false;
global.lootboxClaimed = false;

let lastPokemonSpawnMessages = 0;
let pokemonSpawnMessageThreshold = 50;

const cooldowns = new Map();
const EXCLUDED_ROLE_ID = '1385722392764092558';

// Weekly contest constants
const SELFIE_CHANNEL_ID = '1585580119555178536';
const MOST_POPULAR_ROLE_ID = '1585580946806022184';
const MOST_ACTIVE_ROLE_ID = '1585581399031808080';
const LOBBY_CHANNEL_ID = '1530276633561268284'; // main/lootbox channel

const config = JSON.parse(fs.readFileSync('./config.json', 'utf-8'));
const { prefix } = config;
const token = process.env.DISCORD_TOKEN;

// Load commands with alias support
const commands = new Map();   // primary name → command
const aliases = new Map();    // alias → command

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const commandFiles = fs.readdirSync('./commands').filter(file => file.endsWith('.js'));

for (const file of commandFiles) {
  const command = (await import(`./commands/${file}`)).default;

  if (command.name) {
    commands.set(command.name.toLowerCase(), command);
  }

  if (command.aliases && Array.isArray(command.aliases)) {
    for (const alias of command.aliases) {
      aliases.set(alias.toLowerCase(), command);
    }
  }
}

// Collect slash command data
const slashCommands = [];
for (const command of commands.values()) {
  if (command.data) {
    slashCommands.push(command.data.toJSON());
  }
}

const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMessages,
    GatewayIntentBits.MessageContent,
    GatewayIntentBits.GuildMembers,
    GatewayIntentBits.GuildMessageReactions
  ],
  partials: [
    Partials.Message,
    Partials.Channel,
    Partials.Reaction,
    Partials.User,
    Partials.GuildMember
  ]
});

client.once('ready', async () => {
  console.log(`🟢 Logged in as ${client.user.tag}`);
  client.user.setActivity('for .x help', { type: 3 });
  setupPokemonReactions(client);
  console.log('✅ Pokémon reaction handler registered');

  // ====================== REGISTER SLASH COMMANDS ======================
  try {
    const guild = client.guilds.cache.first();
    if (guild && slashCommands.length > 0) {
      await guild.commands.set(slashCommands);
      console.log(`✅ Registered ${slashCommands.length} slash command(s)`);
    }
  } catch (err) {
    console.error('[Slash Command Registration Error]', err);
  }

  const MAIN_CHANNEL_ID = '1530276633561268284';

  async function getMainChannel(guild) {
    const channel = guild.channels.cache.get(MAIN_CHANNEL_ID);
    if (!channel) {
      console.error(`[Main Channel] Channel with ID ${MAIN_CHANNEL_ID} not found!`);
      return null;
    }
    return channel;
  }

  // ====================== REWARD SYSTEM ======================
  setInterval(async () => {
    const topUser = getTopMessageUser();
    if (!topUser) return console.log('[Reward] No top user found.');

    const guild = client.guilds.cache.first();
    if (!guild) return;

    const channel = await getMainChannel(guild);
    if (!channel) return;

    const member = await guild.members.fetch(topUser.user_id).catch(() => null);
    if (!member || member.roles.cache.has(EXCLUDED_ROLE_ID)) {
      console.log(`[Reward] Skipped user ${topUser.user_id}`);
      return;
    }

    addUserXats(topUser.user_id, 200);
    await channel.send(`🎉 Congratulations ${member} — you've earned **200 xats** for being the most active in the last 12 hours!`);

    console.log(`[Reward] Given to ${member.user.tag}`);
    resetMessageCounts();
  }, 43_200_000);

  // ====================== LOOTBOX SYSTEM ======================
  function scheduleLootbox() {
    const delay = Math.floor(Math.random() * (4 - 2 + 1) + 2) * 60 * 60 * 1000;

    setTimeout(async () => {
      const guild = client.guilds.cache.first();
      if (!guild) return scheduleLootbox();

      const channel = await getMainChannel(guild);
      if (!channel) return scheduleLootbox();

      global.lootboxActive = true;
      global.lootboxClaimed = false;

      await channel.send('🎁 A lootbox has appeared! Type `.x claim` to get the reward!');
      console.log('[Lootbox] Spawned.');

      setTimeout(async () => {
        if (!global.lootboxClaimed) {
          global.lootboxActive = false;
          await channel.send('💥 Sorry! Nobody claimed the lootbox. It has been destroyed!');
        }
      }, 45_000);

      scheduleLootbox();
    }, delay);
  }

  // ====================== AUTO POKÉMON SPAWN ======================
  function schedulePokemonSpawn() {
    const delay = (1 + Math.random() * 2) * 60 * 60 * 1000; // 1 to 3 hours

    setTimeout(async () => {
      const guild = client.guilds.cache.first();
      if (!guild) return schedulePokemonSpawn();

      const currentMessageCount = global.totalMessages || 0;

      if (currentMessageCount - lastPokemonSpawnMessages >= pokemonSpawnMessageThreshold) {
        const channel = await getMainChannel(guild);
        if (channel) {
          try {
            const pokeModule = await import('./commands/poke.js');
            if (pokeModule.spawnPokemon) {
              await pokeModule.spawnPokemon(channel);
              console.log(`[Auto Pokémon] Spawned due to activity (${currentMessageCount - lastPokemonSpawnMessages} messages)`);
              lastPokemonSpawnMessages = currentMessageCount;
            }
          } catch (err) {
            console.error('[Auto Pokémon Spawn Error]', err);
          }
        }
      } else {
        console.log(`[Auto Pokémon] Not enough activity yet (${currentMessageCount - lastPokemonSpawnMessages}/${pokemonSpawnMessageThreshold})`);
      }

      schedulePokemonSpawn(); // chain next attempt
    }, delay);
  }

  scheduleLootbox();
  schedulePokemonSpawn();

  // ====================== WEEKLY CONTESTS RESET (Sunday midnight) ======================
  function scheduleWeeklyReset() {
    const now = new Date();
    const nextSunday = new Date(now);
    nextSunday.setDate(now.getDate() + ((7 - now.getDay()) % 7 || 7));
    nextSunday.setHours(0, 0, 0, 0);
    if (nextSunday <= now) nextSunday.setDate(nextSunday.getDate() + 7);
    const delay = nextSunday.getTime() - now.getTime();

    console.log(`[Weekly] Next reset scheduled in ${Math.round(delay / 1000 / 60)} minutes`);

    setTimeout(() => {
      runWeeklyReset();
      setInterval(runWeeklyReset, 7 * 24 * 60 * 60 * 1000);
    }, delay);
  }

  scheduleWeeklyReset();
});

// ==================== MESSAGE HANDLER ====================
client.on('messageCreate', async message => {
  if (message.author.bot) return;

  incrementMessageCount(message.author.id);

  // Weekly Most Active — only lobby/lootbox channel
  if (message.channel.id === LOBBY_CHANNEL_ID) {
    incrementWeeklyMessages(message.author.id);
  }

  // Track total messages for Pokémon spawn
  global.totalMessages = (global.totalMessages || 0) + 1;

  const now = Date.now();
  const lastUsed = cooldowns.get(message.author.id) || 0;
  if (now - lastUsed >= 10_000) {
    addUserXats(message.author.id, 1);
    cooldowns.set(message.author.id, now);
  }

  if (!message.content.startsWith(prefix)) return;

  const args = message.content.slice(prefix.length).trim().split(/\s+/);
  const commandName = args.shift()?.toLowerCase();

  const command = commands.get(commandName) || aliases.get(commandName);

  if (command) {
    command.execute(message, args, client);
  }
});

// ==================== MOST POPULAR REACTION TRACKING ====================
client.on('messageReactionAdd', async (reaction, user) => {
  if (user.bot) return;

  try {
    if (reaction.partial) await reaction.fetch();
    if (reaction.message.partial) await reaction.message.fetch();
  } catch {
    return;
  }

  if (reaction.message.channel.id !== SELFIE_CHANNEL_ID) return;
  if (reaction.emoji.name !== '❤️') return;
  if (reaction.message.author.id === user.id) return; // no self-reacts
  if (reaction.message.attachments.size === 0) return; // only image posts

  const guild = reaction.message.guild;
  if (!guild) return;

  const authorMember = await guild.members.fetch(reaction.message.author.id).catch(() => null);
  if (!authorMember || !authorMember.premiumSince) return; // only current boosters

  incrementWeeklyHearts(reaction.message.author.id);
});

// ==================== INTERACTION HANDLER (Slash + Buttons) ====================
client.on('interactionCreate', async interaction => {
  // ===== Button clicks (secret messages) =====
  if (interaction.isButton()) {
    if (interaction.customId.startsWith('secret_view:')) {
      const secretId = interaction.customId.split(':')[1];

      try {
        const record = getSecretMessage(secretId);

        if (!record) {
          return interaction.reply({
            content: '❌ This secret message no longer exists.',
            ephemeral: true,
          });
        }

        // 30 minute expiry
        const age = Date.now() - record.created_at;
        if (age > 30 * 60 * 1000) {
          deleteSecretMessage(secretId);
          return interaction.reply({
            content: '⏰ This secret message has expired (30 minutes).',
            ephemeral: true,
          });
        }

        // Show the secret only to the person who clicked
        await interaction.reply({
          content: record.content,
          ephemeral: true,
        });
      } catch (err) {
        console.error('[secret button]', err);
        await interaction.reply({
          content: '❌ Failed to retrieve the secret message.',
          ephemeral: true,
        });
      }
      return;
    }
  }

  // ===== Slash commands =====
  if (!interaction.isChatInputCommand()) return;

  const command =
    commands.get(interaction.commandName) ||
    aliases.get(interaction.commandName);

  if (!command) return;

  try {
    await command.execute(interaction, [], client);
  } catch (err) {
    console.error(`[Slash ${interaction.commandName}]`, err);

    const reply = {
      content: '❌ There was an error while executing this command.',
      ephemeral: true,
    };

    if (interaction.replied || interaction.deferred) {
      await interaction.followUp(reply);
    } else {
      await interaction.reply(reply);
    }
  }
});

// ==================== BOOSTER CLEANUP ====================
client.on('guildMemberUpdate', async (oldMember, newMember) => {
  const userId = newMember.id;
  const wasBoosting = oldMember.premiumSince;
  const isBoosting = newMember.premiumSince;

  if (wasBoosting && !isBoosting) {
    try {
      const colorRecord = getUserColorRole(userId);
      if (colorRecord?.role_id) {
        const role = newMember.guild.roles.cache.get(colorRecord.role_id);
        if (role) await role.delete('User stopped boosting - removing custom color');
        removeUserColorRole(userId);
      }

      const gradRecord = getUserGradient(userId);
      if (gradRecord?.role_id) {
        const role = newMember.guild.roles.cache.get(gradRecord.role_id);
        if (role) await newMember.roles.remove(role);
        removeUserGradient(userId);
      }

      const bannerRecord = getUserBanner(userId);
      if (bannerRecord) {
        removeUserBanner(userId);
        console.log(`[BOOSTER CLEANUP] Removed custom banner from ${newMember.user.tag}`);
      }

      const customRecord = getUserCustomRole(userId);
      if (customRecord?.role_id) {
        const role = newMember.guild.roles.cache.get(customRecord.role_id);
        if (role) await role.delete('User stopped boosting - removing custom role').catch(() => {});
        removeUserCustomRole(userId);
        console.log(`[BOOSTER CLEANUP] Removed custom role from ${newMember.user.tag}`);
      }

      const closed = await revokeBlogAccess(newMember.guild, userId, 'Boost ended');
      if (closed) {
        console.log(`[BLOG CLEANUP] Closed blog for ${newMember.user.tag}`);
      }

      // Disqualify from Most Popular
      removeWeeklyHearts(userId);
      if (newMember.roles.cache.has(MOST_POPULAR_ROLE_ID)) {
        await newMember.roles.remove(MOST_POPULAR_ROLE_ID).catch(() => {});
        console.log(`[MOST POPULAR] Stripped role from ${newMember.user.tag} (stopped boosting)`);
      }
    } catch (err) {
      console.error('[BOOSTER CLEANUP ERROR]', err);
    }
  }
});

// ==================== MEMBER LEAVE DISQUALIFICATION ====================
client.on('guildMemberRemove', async (member) => {
  const userId = member.id;
  removeWeeklyHearts(userId);
  removeWeeklyMessages(userId);
  console.log(`[WEEKLY] Disqualified ${member.user?.tag || userId} (left server)`);
});

// ==================== WEEKLY RESET LOGIC ====================
async function runWeeklyReset() {
  const guild = client.guilds.cache.first();
  if (!guild) return console.error('[Weekly] No guild found');

  console.log('[Weekly] Running Sunday midnight reset...');

  // ----- Most Active -----
  await processContest({
    guild,
    roleId: MOST_ACTIVE_ROLE_ID,
    leaderboard: getWeeklyMessagesLeaderboard(),
    channelId: LOBBY_CHANNEL_ID,
    title: 'Most Active',
    unit: 'messages',
    requireBooster: false
  });
  resetWeeklyMessages();

  // ----- Most Popular -----
  await processContest({
    guild,
    roleId: MOST_POPULAR_ROLE_ID,
    leaderboard: getWeeklyHeartsLeaderboard(),
    channelId: SELFIE_CHANNEL_ID,
    title: 'Most Popular',
    unit: '❤️',
    requireBooster: true
  });
  resetWeeklyHearts();

  console.log('[Weekly] Reset complete.');
}

async function processContest({ guild, roleId, leaderboard, channelId, title, unit, requireBooster }) {
  // Always strip the role from current holders first
  const role = guild.roles.cache.get(roleId);
  if (role) {
    for (const [, member] of role.members) {
      await member.roles.remove(role).catch(() => {});
    }
  }

  // Filter eligible users
  const eligible = [];
  for (const row of leaderboard) {
    if (row.count <= 0) continue;
    const member = await guild.members.fetch(row.user_id).catch(() => null);
    if (!member) continue;
    if (requireBooster && !member.premiumSince) continue;
    eligible.push({ member, count: row.count });
  }

  const channel = guild.channels.cache.get(channelId);
  if (!channel) return;

  if (eligible.length === 0) {
    await channel.send(`It's a tie for **${title}** this week (no eligible entries) — better luck next time!`);
    return;
  }

  const maxCount = Math.max(...eligible.map(e => e.count));
  const winners = eligible.filter(e => e.count === maxCount);

  if (winners.length === 1) {
    const winner = winners[0];
    await winner.member.roles.add(roleId).catch(() => {});
    await channel.send(`🎉 ${winner.member} is the **${title}** this week with **${winner.count}** ${unit}!`);
  } else {
    await channel.send(`It's a tie for **${title}** this week — better luck next time!`);
  }
}

client.login(token);