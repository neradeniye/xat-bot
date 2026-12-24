import Database from 'better-sqlite3';

//const db = new Database('economy.db');
const db = new Database('/var/xat-bot-data/economy.db');

// ✅ Create users table
db.prepare(`
  CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY,
    balance INTEGER DEFAULT 0
  );
`).run();

// ✅ Create user_items table
db.prepare(`
  CREATE TABLE IF NOT EXISTS user_items (
    userId TEXT NOT NULL,
    itemName TEXT NOT NULL,
    PRIMARY KEY (userId, itemName)
  );
`).run();

db.prepare(`
  CREATE TABLE IF NOT EXISTS user_custom_colors (
    user_id TEXT PRIMARY KEY,
    role_id TEXT NOT NULL,
    color1 TEXT,
    color2 TEXT
  );
`).run();

db.prepare(`
  CREATE TABLE IF NOT EXISTS user_custom_roles (
    user_id TEXT PRIMARY KEY,
    role_id TEXT NOT NULL,
    role_name TEXT
  )
`).run();

db.prepare(`
  CREATE TABLE IF NOT EXISTS daily_rewards (
    user_id TEXT PRIMARY KEY,
    last_claim INTEGER
  );
`).run();

db.prepare(`
  CREATE TABLE IF NOT EXISTS user_gradients (
    user_id TEXT PRIMARY KEY,
    role_id TEXT NOT NULL
  );
`).run();

// ✅ Create message_counts table
db.prepare(`
  CREATE TABLE IF NOT EXISTS message_counts (
    user_id TEXT PRIMARY KEY,
    count INTEGER DEFAULT 0
  );
`).run();

// Track enabled items
db.prepare(`
  CREATE TABLE IF NOT EXISTS enabled_items (
    userId TEXT NOT NULL,
    itemName TEXT NOT NULL,
    PRIMARY KEY (userId, itemName)
  );
`).run();

// Weekly contest tables
db.prepare(`
  CREATE TABLE IF NOT EXISTS weekly_hearts (
    user_id TEXT PRIMARY KEY,
    count INTEGER DEFAULT 0
  );
`).run();

db.prepare(`
  CREATE TABLE IF NOT EXISTS weekly_messages (
    user_id TEXT PRIMARY KEY,
    count INTEGER DEFAULT 0
  );
`).run();

// Add this block in db.js, right after the other CREATE TABLE statements
db.prepare(`
  CREATE TABLE IF NOT EXISTS gamble_cooldowns (
    user_id TEXT PRIMARY KEY,
    last_gamble INTEGER
  );
`).run();

// SAFE PROFILE TABLE — AUTO-HEALS CORRUPTED STATUS
try {
  db.prepare('SELECT 1 FROM user_profiles LIMIT 1').run();
  console.log('user_profiles table exists and is healthy');
} catch (err) {
  console.log('BROKEN user_profiles table detected — REBUILDING...');
  db.prepare('DROP TABLE IF EXISTS user_profiles').run();
  db.prepare(`
    CREATE TABLE user_profiles (
      user_id TEXT PRIMARY KEY,
      status TEXT DEFAULT 'Use .x setstatus <text>',
      banner TEXT DEFAULT 'default'
    )
  `).run();
  console.log('CORRUPTED STATUS PURGED. TABLE REBUILT. BOT IS SAFE.');
}

// MARRIAGE SYSTEM — LOVE IS EXPENSIVE
db.prepare(`
  CREATE TABLE IF NOT EXISTS marriages (
    user1 TEXT NOT NULL,
    user2 TEXT NOT NULL,
    married_at INTEGER DEFAULT (strftime('%s', 'now')),
    PRIMARY KEY (user1, user2)
  )
`).run();

db.prepare(`
  CREATE TABLE IF NOT EXISTS steal_cooldowns (
    user_id TEXT PRIMARY KEY,
    last_steal INTEGER
  );
`).run();

db.prepare(`
  CREATE TABLE IF NOT EXISTS bot_config (
    key TEXT PRIMARY KEY,
    value TEXT
  );
`).run();

// === BANNER TABLE (Safe Creation + Migration) ===
db.prepare(`
  CREATE TABLE IF NOT EXISTS user_banners (
    user_id TEXT PRIMARY KEY,
    banner_data TEXT,
    content_type TEXT
  );
`).run();

// Migration for old tables (only runs if needed)
try {
  const cols = db.prepare("PRAGMA table_info('user_banners')").all();
  const colNames = cols.map(c => c.name);

  if (colNames.includes('banner_url')) {
    console.log('[DB] Migrating old banner_url to new system...');
    // You can add migration logic here later if needed
  }

  console.log('[DB] ✅ user_banners table ready');
} catch (err) {
  console.error('[DB Banner Migration ERROR]', err);
}

// Create pokemon tables
db.prepare(`
  CREATE TABLE IF NOT EXISTS user_pokedex (
    user_id TEXT NOT NULL,
    pokemon_name TEXT NOT NULL,
    pokemon_id INTEGER NOT NULL,
    count INTEGER DEFAULT 1,
    shiny INTEGER DEFAULT 0,
    PRIMARY KEY (user_id, pokemon_name)
  );
`).run();

db.prepare(`
  CREATE TABLE IF NOT EXISTS pokemon_battle_cooldowns (
    user_id TEXT PRIMARY KEY,
    last_battle INTEGER
  );
`).run();

db.prepare(`
  CREATE TABLE IF NOT EXISTS say_blacklist (
    user_id TEXT PRIMARY KEY,
    added_by TEXT,
    added_at INTEGER
  );
`).run();

db.prepare(`
  CREATE TABLE IF NOT EXISTS user_blogs (
    user_id TEXT PRIMARY KEY,
    channel_id TEXT NOT NULL UNIQUE,
    created_at INTEGER,
    booster_id TEXT
  );
`).run();

try {
  const blogCols = db.prepare("PRAGMA table_info('user_blogs')").all().map(c => c.name);
  if (!blogCols.includes('booster_id')) {
    db.prepare('ALTER TABLE user_blogs ADD COLUMN booster_id TEXT').run();
    db.prepare('UPDATE user_blogs SET booster_id = user_id WHERE booster_id IS NULL').run();
    console.log('[DB] Added booster_id to user_blogs');
  }
} catch (err) {
  console.error('[DB MIGRATION ERROR user_blogs]', err);
}

// ====================== SECRET MESSAGES ======================
db.prepare(`
  CREATE TABLE IF NOT EXISTS secret_messages (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id TEXT NOT NULL,
    content TEXT NOT NULL,
    created_at INTEGER NOT NULL
  )
`).run();


export function getConfig(key) {
  const row = db.prepare('SELECT value FROM bot_config WHERE key = ?').get(key);
  return row ? row.value : null;
}

export function setConfig(key, value) {
  db.prepare('INSERT OR REPLACE INTO bot_config (key, value) VALUES (?, ?)').run(key, value);
}

// Get current rotator channel ID
export function getRotatorChannelId() {
  return getConfig('rotator_current_channel');
}

export function setRotatorChannelId(channelId) {
  setConfig('rotator_current_channel', channelId);
}

// Get spouse
export function getSpouse(userId) {
  const row = db.prepare(`
    SELECT user2 as spouse FROM marriages WHERE user1 = ?
    UNION
    SELECT user1 as spouse FROM marriages WHERE user2 = ?
  `).get(userId, userId);
  return row?.spouse || null;
}

// Marry (cost 1000 xats)
export function marry(user1, user2) {
  db.prepare(`
    INSERT INTO marriages (user1, user2) VALUES (?, ?)
  `).run(user1, user2);
}

// Divorce
export function divorce(userId) {
  db.prepare(`
    DELETE FROM marriages 
    WHERE user1 = ? OR user2 = ? OR user1 = ? OR user2 = ?
  `).run(userId, userId, userId, userId);
}

// Ensure user_custom_colors has color1 and color2
try {
  const cols = db.prepare("PRAGMA table_info('user_custom_colors')").all();
  const colNames = cols.map(c => c.name);

  if (!colNames.includes('color1')) {
    db.prepare("ALTER TABLE user_custom_colors ADD COLUMN color1 TEXT").run();
    console.log('[DB] Added column color1 to user_custom_colors');
  }

  if (!colNames.includes('color2')) {
    db.prepare("ALTER TABLE user_custom_colors ADD COLUMN color2 TEXT").run();
    console.log('[DB] Added column color2 to user_custom_colors');
  }
} catch (err) {
  console.error('[DB MIGRATION ERROR]', err);
}

export function isItemEnabled(userId, itemName) {
  const row = db.prepare(`
    SELECT 1 FROM enabled_items WHERE userId = ? AND itemName = ?
  `).get(userId, itemName);
  return !!row;
}

export function setItemEnabled(userId, itemName) {
  db.prepare(`
    INSERT OR REPLACE INTO enabled_items (userId, itemName)
    VALUES (?, ?)
  `).run(userId, itemName);
}

export function clearItemEnabled(userId, itemName) {
  db.prepare('DELETE FROM enabled_items WHERE userId = ? AND itemName = ?').run(userId, itemName);
}

export function setUserGradient(userId, roleId) {
  db.prepare(`
    INSERT INTO user_gradients (user_id, role_id)
    VALUES (?, ?)
    ON CONFLICT(user_id) DO UPDATE SET role_id = excluded.role_id
  `).run(userId, roleId);
}

export function removeUserGradient(userId) {
  db.prepare(`DELETE FROM user_gradients WHERE user_id = ?`).run(userId);
}

export function getUserGradient(userId) {
  return db.prepare(`SELECT role_id FROM user_gradients WHERE user_id = ?`).get(userId);
}

export function getLastDailyClaim(userId) {
  const row = db.prepare('SELECT last_claim FROM daily_rewards WHERE user_id = ?').get(userId);
  return row?.last_claim ?? 0;
}

export function setLastDailyClaim(userId, timestamp) {
  db.prepare('INSERT OR REPLACE INTO daily_rewards (user_id, last_claim) VALUES (?, ?)').run(userId, timestamp);
}

export function getUserColorRole(userId) {
  return db.prepare('SELECT role_id FROM user_custom_colors WHERE user_id = ?').get(userId);
}

export function setUserColorRole(userId, roleId, color1, color2) {
  db.prepare(`
    INSERT INTO user_custom_colors (user_id, role_id, color1, color2)
    VALUES (?, ?, ?, ?)
    ON CONFLICT(user_id) DO UPDATE SET role_id = excluded.role_id
  `).run(userId, roleId);
}

export function removeUserColorRole(userId) {
  db.prepare('DELETE FROM user_custom_colors WHERE user_id = ?').run(userId);
}

export function getUserBalance(userId) {
  let user = db.prepare('SELECT * FROM users WHERE id = ?').get(userId);
  if (!user) {
    db.prepare('INSERT INTO users (id, balance) VALUES (?, 0)').run(userId);
    return 0;
  }
  return user.balance;
}

export function addUserXats(userId, amount = 1) {
  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(userId);
  if (!user) {
    db.prepare('INSERT INTO users (id, balance) VALUES (?, ?)').run(userId, amount);
  } else {
    db.prepare('UPDATE users SET balance = balance + ? WHERE id = ?').run(amount, userId);
  }
}

export function userOwnsItem(userId, itemName) {
  const row = db.prepare('SELECT 1 FROM user_items WHERE userId = ? AND itemName = ?').get(userId, itemName);
  return !!row;
}

export function giveUserItem(userId, itemName) {
  db.prepare('INSERT OR IGNORE INTO user_items (userId, itemName) VALUES (?, ?)').run(userId, itemName);
}

export function removeUserItem(userId, itemName) {
  db.prepare('DELETE FROM user_items WHERE userId = ? AND itemName = ?').run(userId, itemName);
}

export function clearAllData() {
  const deletedUsers = db.prepare('DELETE FROM users').run();
  const deletedItems = db.prepare('DELETE FROM user_items').run();
  console.log(`[cleardata] Removed ${deletedUsers.changes} users and ${deletedItems.changes} item records.`);
}

// ✅ Increment a user's message count
export function incrementMessageCount(userId) {
  db.prepare(`
    INSERT INTO message_counts (user_id, count)
    VALUES (?, 1)
    ON CONFLICT(user_id) DO UPDATE SET count = count + 1
  `).run(userId);
}

// ✅ Get top user by message count
export function getTopMessageUser() {
  return db.prepare('SELECT user_id, count FROM message_counts ORDER BY count DESC LIMIT 1').get();
}

export function resetMessageCounts() {
  db.prepare('DELETE FROM message_counts').run();
}

export function getUserProfile(userId) {
  try {
    return db.prepare('SELECT * FROM user_profiles WHERE user_id = ?').get(userId);
  } catch (err) {
    console.log('Safe fallback: status column broken, returning default');
    return { status: 'Use .x setstatus <text>', banner: 'default' };
  }
}

export function setUserStatus(userId, status) {
  let clean = status.trim();
  clean = clean.replace(/'/g, "''"); // escape quotes
  if (clean.length > 100) clean = clean.slice(0, 97) + '...';

  try {
    db.prepare(`
      INSERT INTO user_profiles (user_id, status) 
      VALUES (?, ?)
      ON CONFLICT(user_id) DO UPDATE SET status = excluded.status
    `).run(userId, clean);
  } catch (err) {
    console.error('Failed to save status (table may be broken):', err.message);
  }
}

export function getLastGamble(userId) {
  const row = db.prepare('SELECT last_gamble FROM gamble_cooldowns WHERE user_id = ?').get(userId);
  return row?.last_gamble ?? 0;
}

export function setLastGamble(userId, timestamp) {
  db.prepare('INSERT OR REPLACE INTO gamble_cooldowns (user_id, last_gamble) VALUES (?, ?)').run(userId, timestamp);
}

export function getLastSteal(userId) {
  const row = db.prepare('SELECT last_steal FROM steal_cooldowns WHERE user_id = ?').get(userId);
  return row?.last_steal ?? 0;
}

export function setLastSteal(userId, timestamp) {
  db.prepare('INSERT OR REPLACE INTO steal_cooldowns (user_id, last_steal) VALUES (?, ?)').run(userId, timestamp);
}

export function getUserBanner(userId) {
  return db.prepare('SELECT banner_data, content_type FROM user_banners WHERE user_id = ?').get(userId);
}

export function setUserBanner(userId, bannerData, contentType) {
  db.prepare(`
    INSERT INTO user_banners (user_id, banner_data, content_type)
    VALUES (?, ?, ?)
    ON CONFLICT(user_id) DO UPDATE 
    SET banner_data = excluded.banner_data, 
        content_type = excluded.content_type
  `).run(userId, bannerData, contentType);
}

export function removeUserBanner(userId) {
  db.prepare('DELETE FROM user_banners WHERE user_id = ?').run(userId);
}

// ====================== SLOTS COOLDOWN MIGRATION (AUTO-FIX) ======================
try {
  // Try to see if the column exists
  db.prepare('SELECT last_slots FROM daily_rewards LIMIT 1').get();
  console.log('✅ last_slots column already exists');
} catch (err) {
  if (err.message.includes('no such column')) {
    console.log('🔧 Adding missing last_slots column...');
    db.prepare('ALTER TABLE daily_rewards ADD COLUMN last_slots INTEGER DEFAULT 0').run();
    console.log('✅ last_slots column added successfully!');
  } else {
    console.error('Error checking slots column:', err.message);
  }
}

// IMPOSTER SYSTEM
export function getRecentActiveUsers(limit = 20) {
  return db.prepare(`
    SELECT user_id 
    FROM message_counts 
    ORDER BY count DESC 
    LIMIT ?
  `).all(limit);
}

// ====================== SLOTS FUNCTIONS ======================
export function getLastSlots(userId) {
  try {
    const row = db.prepare('SELECT last_slots FROM daily_rewards WHERE user_id = ?').get(userId);
    return row?.last_slots ?? 0;
  } catch (err) {
    console.error('Error getting last slots:', err.message);
    return 0;
  }
}

export function setLastSlots(userId, timestamp) {
  try {
    db.prepare(`
      INSERT INTO daily_rewards (user_id, last_slots)
      VALUES (?, ?)
      ON CONFLICT(user_id) DO UPDATE SET last_slots = excluded.last_slots
    `).run(userId, timestamp);
  } catch (err) {
    console.error('Error setting last slots:', err.message);
  }
}

export function getUserCustomRole(userId) {
  return db.prepare('SELECT role_id FROM user_custom_roles WHERE user_id = ?').get(userId);
}

export function removeUserCustomRole(userId) {
  db.prepare('DELETE FROM user_custom_roles WHERE user_id = ?').run(userId);
}

export function getUserPokedex(userId) {
  const rows = db.prepare(`
    SELECT pokemon_name, pokemon_id, count, shiny 
    FROM user_pokedex WHERE user_id = ?
  `).all(userId);

  const dex = new Map();
  rows.forEach(row => {
    dex.set(row.pokemon_name, {
      id: row.pokemon_id,
      count: row.count,
      shiny: !!row.shiny
    });
  });
  return dex;
}

export function addToPokedex(userId, pokemonName, pokemonId, isShiny) {
  db.prepare(`
    INSERT INTO user_pokedex (user_id, pokemon_name, pokemon_id, count, shiny)
    VALUES (?, ?, ?, 1, ?)
    ON CONFLICT(user_id, pokemon_name) 
    DO UPDATE SET 
      count = count + 1,
      shiny = MAX(shiny, excluded.shiny)
  `).run(userId, pokemonName, pokemonId, isShiny ? 1 : 0);
}

export function getBattleCooldown(userId) {
  const row = db.prepare('SELECT last_battle FROM pokemon_battle_cooldowns WHERE user_id = ?').get(userId);
  return row ? row.last_battle : 0;
}

export function setBattleCooldown(userId) {
  db.prepare(`
    INSERT INTO pokemon_battle_cooldowns (user_id, last_battle)
    VALUES (?, ?)
    ON CONFLICT(user_id) DO UPDATE SET last_battle = excluded.last_battle
  `).run(userId, Date.now());
}

export function storeSecretMessage(userId, content) {
  const result = db.prepare(`
    INSERT INTO secret_messages (user_id, content, created_at)
    VALUES (?, ?, ?)
  `).run(userId, content, Date.now());
  return result.lastInsertRowid;
}

export function getSecretMessage(id) {
  return db.prepare(`SELECT * FROM secret_messages WHERE id = ?`).get(id);
}

export function deleteSecretMessage(id) {
  db.prepare(`DELETE FROM secret_messages WHERE id = ?`).run(id);
}

export function getUserBlog(userId) {
  return db.prepare('SELECT user_id, channel_id, created_at, booster_id FROM user_blogs WHERE user_id = ?').get(userId);
}

export function getBlogByChannel(channelId) {
  return db.prepare('SELECT user_id, channel_id, created_at, booster_id FROM user_blogs WHERE channel_id = ?').get(channelId);
}

export function getAllBlogs() {
  return db.prepare('SELECT user_id, channel_id, created_at, booster_id FROM user_blogs ORDER BY created_at ASC').all();
}

export function getBlogsByBooster(userId) {
  return db.prepare(`
    SELECT user_id, channel_id, created_at, booster_id
    FROM user_blogs
    WHERE booster_id = ? OR (booster_id IS NULL AND user_id = ?)
  `).all(userId, userId);
}

export function setUserBlog(userId, channelId, boosterId = null) {
  const booster = boosterId || userId;
  // One channel belongs to one user. Drop any other row pointing at this channel.
  db.prepare('DELETE FROM user_blogs WHERE channel_id = ? AND user_id != ?').run(channelId, userId);
  // One user has one blog. Replacing the channel is the override.
  db.prepare('DELETE FROM user_blogs WHERE user_id = ? AND channel_id != ?').run(userId, channelId);
  db.prepare(`
    INSERT INTO user_blogs (user_id, channel_id, created_at, booster_id)
    VALUES (?, ?, ?, ?)
    ON CONFLICT(user_id) DO UPDATE SET
      channel_id = excluded.channel_id,
      booster_id = excluded.booster_id,
      created_at = excluded.created_at
  `).run(userId, channelId, Date.now(), booster);
}

export function removeUserBlog(userId) {
  db.prepare('DELETE FROM user_blogs WHERE user_id = ?').run(userId);
}

export function addSayBlacklist(userId, addedBy = null) {
  db.prepare(`
    INSERT INTO say_blacklist (user_id, added_by, added_at)
    VALUES (?, ?, ?)
    ON CONFLICT(user_id) DO UPDATE SET
      added_by = excluded.added_by,
      added_at = excluded.added_at
  `).run(userId, addedBy, Date.now());
}

export function removeSayBlacklist(userId) {
  db.prepare('DELETE FROM say_blacklist WHERE user_id = ?').run(userId);
}

export function isSayBlacklisted(userId) {
  return !!db.prepare('SELECT 1 FROM say_blacklist WHERE user_id = ?').get(userId);
}

export function getSayBlacklist() {
  return db.prepare('SELECT user_id, added_by, added_at FROM say_blacklist ORDER BY added_at DESC').all();
}

// Weekly hearts (Most Popular)
export function incrementWeeklyHearts(userId) {
  db.prepare(`
    INSERT INTO weekly_hearts (user_id, count)
    VALUES (?, 1)
    ON CONFLICT(user_id) DO UPDATE SET count = count + 1
  `).run(userId);
}

export function getWeeklyHeartsLeaderboard() {
  return db.prepare('SELECT user_id, count FROM weekly_hearts ORDER BY count DESC').all();
}

export function resetWeeklyHearts() {
  db.prepare('DELETE FROM weekly_hearts').run();
}

export function removeWeeklyHearts(userId) {
  db.prepare('DELETE FROM weekly_hearts WHERE user_id = ?').run(userId);
}

// Weekly messages (Most Active)
export function incrementWeeklyMessages(userId) {
  db.prepare(`
    INSERT INTO weekly_messages (user_id, count)
    VALUES (?, 1)
    ON CONFLICT(user_id) DO UPDATE SET count = count + 1
  `).run(userId);
}

export function getWeeklyMessagesLeaderboard() {
  return db.prepare('SELECT user_id, count FROM weekly_messages ORDER BY count DESC').all();
}

export function resetWeeklyMessages() {
  db.prepare('DELETE FROM weekly_messages').run();
}

export function removeWeeklyMessages(userId) {
  db.prepare('DELETE FROM weekly_messages WHERE user_id = ?').run(userId);
}

export { db };