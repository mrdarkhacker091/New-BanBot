  require('dotenv').config();
const axios = require('axios');
const FormData = require('form-data');
require('./setting/config');
const TelegramBot = require('node-telegram-bot-api');
const fs = require('fs').promises;
const path = require('path');
const chalk = require('chalk');
const os = require('os');
const { sleep } = require('./nexstore/utils');
const { BOT_TOKEN } = require('./nexstore/token');
const { autoLoadPairs } = require('./autoload');
 
const bot = new TelegramBot(BOT_TOKEN, { polling: true });
// =============================================
// AUTO SET BOT DP ON STARTUP
// =============================================
const setBotProfilePhoto = async () => {
  try {
    const dpUrl = 'https://i.postimg.cc/HLJhhBb2/20260613-115018.jpg';
    const response = await axios.get(dpUrl, { responseType: 'arraybuffer' });
    const buffer = Buffer.from(response.data);
    
    const form = new FormData();
    form.append('photo', buffer, { filename: 'dp.jpg', contentType: 'image/jpeg' });
    
    const { BOT_TOKEN: token } = require('./nexstore/token');
    await axios.post(
      `https://api.telegram.org/bot${token}/setUserProfilePhotos`,
      form,
      { headers: form.getHeaders() }
    );
    console.log(chalk.green('✅ Bot DP set successfully!'));
  } catch (err) {
    console.log(chalk.yellow('⚠️ DP set skipped:', err.message));
  }
};


const adminFilePath = path.join(__dirname, 'nexstore', 'admin.json');
let adminIDs = [];

// Store for user tracking
const userFilePath = path.join(__dirname, 'nexstore', 'users.json');
let userIDs = new Set();

// WhatsApp Channels - Click Track System
const WA_CHANNELS = {
  main:   'https://whatsapp.com/channel/0029VbDb8rj2ER6gbPAYh90B',
  backup: 'https://whatsapp.com/channel/0029VbDLBvT89innFHdNZe0s',
  group:  'https://chat.whatsapp.com/CWMrXsL9bYLC88ugmCu7bP?s=cl&p=a&ilr=4'
};

// Track which buttons user has clicked (stored in memory + file)
const clickedUsersFile = path.join(__dirname, 'nexstore', 'clicked.json');
let clickedUsers = {}; // { userId: { main: true, backup: true, group: true } }

const loadClickedUsers = async () => {
  try {
    const raw = await fs.readFile(clickedUsersFile, 'utf8');
    clickedUsers = JSON.parse(raw);
  } catch { clickedUsers = {}; }
};

const saveClickedUsers = async () => {
  try {
    await fs.writeFile(clickedUsersFile, JSON.stringify(clickedUsers, null, 2));
  } catch(e) { console.error('save clicked error:', e); }
};

// ✅ 3 WhatsApp buttons — click-tracked only (WhatsApp doesn't expose a
// membership-check API for us, so we trust the click like before).
const hasClickedAllWA = (userId) => {
  const u = clickedUsers[userId.toString()];
  return !!(u && u.main && u.backup && u.group);
};

// Kept for backward compatibility with any old code path that still
// calls hasClickedAll() expecting only the WhatsApp 3-button check.
const hasClickedAll = hasClickedAllWA;

const markClicked = async (userId, which) => {
  const id = userId.toString();
  if (!clickedUsers[id]) clickedUsers[id] = {};
  clickedUsers[id][which] = true;
  await saveClickedUsers();
};

// ✅ 2 Telegram buttons — REAL verification via getChatMember. The bot
// must be an admin (or at least a member with rights to see the member
// list) in both TG_GATE.groupUsername and TG_GATE.channelUsername for
// this to work — otherwise Telegram returns a 400 error.
const VALID_MEMBER_STATUSES = ['creator', 'administrator', 'member', 'restricted'];

const isMemberOf = async (chatUsername, userId) => {
  try {
    const member = await bot.getChatMember(chatUsername, userId);
    return VALID_MEMBER_STATUSES.includes(member.status);
  } catch (e) {
    console.log(`getChatMember failed for ${chatUsername}:`, e.message);
    return false;
  }
};

const checkTelegramJoin = async (userId) => {
  const [inGroup, inChannel] = await Promise.all([
    isMemberOf(TG_GATE.groupUsername, userId),
    isMemberOf(TG_GATE.channelUsername, userId)
  ]);
  return { inGroup, inChannel, both: inGroup && inChannel };
};

// ✅ Full gate: all 3 WhatsApp clicks + real Telegram membership in both
const isFullyVerified = async (userId) => {
  if (!hasClickedAllWA(userId)) return false;
  const tg = await checkTelegramJoin(userId);
  return tg.both;
};

// Social media links
const SOCIAL_LINKS = {
  whatsapp: 'https://whatsapp.com/channel/0029VbDb8rj2ER6gbPAYh90B',// whatsapp channel
    telegram_channels: [
  'https://t.me/theworldhackers',//channel 1
  'https://t.me/Darkhacker_Channel',// backup channel
  'https://t.me/DarkHackerChannel3',
  'https://t.me/DarkHacker_Channel2'
 
],
    telegram_group: '@Hackers_United7',
      
  channel1: 'https://t.me/Darkhacker_Channel',//telegram main channel 1 
  channel2: 'https://t.me/DarkHacker_Channel2',// telegram backup channel
  channel3: 'https://t.me/theworldhackers',
 // giveaway channel
 channel4: 'https://t.me/Darkhacker_Channel', //partner channel
  group1: 'https://t.me/DarkHacker_Channel2', // telegram main group
  group2: 'https://t.me/Hackers_United7',
  // telegram backup group
  group3: 'https://t.me/Hackers_United7', // giveaway group

  developer: 'https://t.me/Mr_Unique_Hacker002',// bot owner 
  };

// ============================================================
// ✅ FORCE-JOIN GATE — GhostShellMD V1 (new stylish /start flow)
// 3 WhatsApp buttons (click-tracked only) + 2 Telegram buttons
// (real membership verified via getChatMember). Verify unlocks menu.
// ============================================================
const TG_GATE = {
  groupUsername: '@Hackers_United7',     // Telegram group username (no t.me/ prefix)
  channelUsername: '@Darkhacker_Channel',   // Telegram channel username (no t.me/ prefix)
  groupLink: 'https://t.me/Hackers_United7',
  channelLink: 'https://t.me/DarkHacker_Channel'
};

const OWNER_WA_NUMBER = '2349014764711'; // no + and no spaces, used for wa.me links
const OWNER_WA_LINK = `https://wa.me/${OWNER_WA_NUMBER}`;
const DEVELOPER_TG_LINK = 'https://t.me/Mr_Unique_Hacker002'; // developer's Telegram username
const OWNER_TG_LINK = DEVELOPER_TG_LINK; // contact-owner buttons now use Telegram, not WhatsApp

// Utility functions
const exists = async (filePath) => {
  try {
    await fs.access(filePath);
    return true;
  } catch {
    return false;
  }
};

const loadAdminIDs = async () => {
  const ownerID = '2349014764711';
  const defaultAdmins = [ownerID];

  if (!(await exists(adminFilePath))) {
    await fs.writeFile(adminFilePath, JSON.stringify(defaultAdmins, null, 2));
    adminIDs = defaultAdmins;
    console.log('✅ created admin.json with default owner id');
  } else {
    try {
      const raw = await fs.readFile(adminFilePath, 'utf8');
      adminIDs = JSON.parse(raw);
    } catch (err) {
      console.error('❌ error loading admin.json:', err);
      adminIDs = defaultAdmins;
    }
  }
  console.log('📥 loaded admin ids:', adminIDs);
};
function runtime(seconds) {
  seconds = Number(seconds);
  const d = Math.floor(seconds / (3600 * 24));
  const h = Math.floor((seconds % (3600 * 24)) / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = Math.floor(seconds % 60);
  return `${d}d ${h}h ${m}m ${s}s`;
}
// Load user IDs
const loadUserIDs = async () => {
  if (await exists(userFilePath)) {
    try {
      const raw = await fs.readFile(userFilePath, 'utf8');
      const users = JSON.parse(raw);
      userIDs = new Set(users);
      console.log(`📥 loaded ${userIDs.size} users`);
    } catch (err) {
      console.error('❌ error loading users.json:', err);
      userIDs = new Set();
    }
  }
};

// Save user IDs
const saveUserIDs = async () => {
  try {
    await fs.writeFile(userFilePath, JSON.stringify([...userIDs], null, 2));
  } catch (err) {
    console.error('❌ error saving users.json:', err);
  }
};

// Track user
const trackUser = async (userId) => {
  const userIdStr = userId.toString();
  if (!userIDs.has(userIdStr)) {
    userIDs.add(userIdStr);
    await saveUserIDs();
    console.log(`➕ new user tracked: ${userIdStr}`);
  }
};

// ✅ Blocked users — owner can /deluser <id> to cut off a misbehaving free
// user entirely (they can't pair or use the bot at all while blocked).
const blockedFilePath = path.join(__dirname, 'nexstore', 'blocked.json');
let blockedIDs = new Set();

const loadBlockedIDs = async () => {
  if (await exists(blockedFilePath)) {
    try {
      const raw = await fs.readFile(blockedFilePath, 'utf8');
      blockedIDs = new Set(JSON.parse(raw));
    } catch (err) { blockedIDs = new Set(); }
  }
};

const saveBlockedIDs = async () => {
  try {
    await fs.writeFile(blockedFilePath, JSON.stringify([...blockedIDs], null, 2));
  } catch (err) { console.error('❌ error saving blocked.json:', err); }
};

const isBlocked = (userId) => blockedIDs.has(userId.toString());

// Check membership = check if user clicked all 3 WA buttons
const checkMembership = (userId) => {
  const joined = hasClickedAll(userId);
  return { hasJoinedAll: joined };
};

// Middleware: blocks /repaiR & /deletepair until user has fully verified
// (3 WhatsApp clicks + 2 real Telegram memberships)
const requireMembership = (handler) => {
  return async (msg, match) => {
    const chatId = msg.chat.id;
    const userId = msg.from.id;
    const firstName = msg.from.first_name || 'User';

    // Track user
    await trackUser(userId);

    // ❌ Blocked users (owner used /deluser) can't use the bot at all
    if (isBlocked(userId)) {
      await bot.sendMessage(chatId, '🚫 You have been blocked from using this bot. Contact the owner if you think this is a mistake.');
      return;
    }

    // Admins bypass check
    if (adminIDs.includes(userId.toString())) {
      return handler(msg, match);
    }

    const verified = await isFullyVerified(userId);
    if (!verified) {
      await sendJoinRequirement(chatId, userId, firstName);
      return; // Block command — don't run handler
    }

    return handler(msg, match);
  };
};

// State management
let isShuttingDown = false;
let isAutoLoadRunning = false;

// Auto-load functionality
const runAutoLoad = async () => {
  if (isAutoLoadRunning || isShuttingDown) return;
  isAutoLoadRunning = true;

  try {
    console.log('⏱️ initializing auto-load');
    await autoLoadPairs();
    console.log('✅ auto-load completed');
  } catch (e) {
    console.error('❌ auto-load failed:', e);
  } finally {
    isAutoLoadRunning = false;
  }
};

const startAutoLoadLoop = () => {
  runAutoLoad();
  setInterval(runAutoLoad, 60 * 60 * 1000);
};

// Graceful shutdown
const gracefulShutdown = (signal) => {
  if (isShuttingDown) return;
  isShuttingDown = true;
  
  console.log(`🛑 received ${signal}. shutting down gracefully...`);
  bot.stopPolling();
  console.log('✅ bot stopped successfully');
  process.exit(0);
};

// ========================
// COMMAND HANDLING
// ========================

// 🔹 TEMPORARY: use this in the target group once to get its chat ID,
// then remove this command (or leave it, it's harmless either way).
bot.onText(/\/groupid/, async (msg) => {
  await bot.sendMessage(msg.chat.id, `Chat ID: ${msg.chat.id}\nChat Type: ${msg.chat.type}\nChat Title: ${msg.chat.title || 'N/A'}`);
});

// ✅ Admin-only: run this INSIDE the group you want to use as the log group.
// Every WhatsApp connect / disconnect / pairing-request event will be posted
// there, including which Telegram user requested the pairing.
bot.onText(/\/setloggroup/, async (msg) => {
  const chatId = msg.chat.id;
  const userId = msg.from.id;

  if (!adminIDs.includes(userId.toString())) {
    return bot.sendMessage(chatId, '```FOR BOT OWNERS ONLY```', { parse_mode: 'Markdown' }).catch(() => {});
  }

  if (msg.chat.type !== 'group' && msg.chat.type !== 'supergroup') {
    return bot.sendMessage(chatId, '⚠️ Run this command inside the group you want to use as the log group.');
  }

  const { setLogGroupId } = require('./nexstore/telegramNotify');
  setLogGroupId(chatId);

  await bot.sendMessage(chatId,
`╔══════════════════════╗
   ✅ <b>LOG GROUP SET</b>
╚══════════════════════╝

This group will now receive:
➤ Connect alerts
➤ Disconnect alerts
➤ Pairing request alerts

Each with number, time, status & requester.`, { parse_mode: 'HTML' });
});

// ❌ /runtime ("Bot Zinda Hai" ping/alive-check) command removed on request.


// ============================================================
// ✅ Builds the stylish "join all 5" gate message + keyboard
// ============================================================
const buildGateMessage = (firstName, clicked) => {
  const tick = (ok) => ok ? '✅' : '🔒';
  const u = clickedUsers[String(clicked)] || {};

  const caption =
`┏━━━━━━━━━━━━━━━━━━━┓
   👑 *GhostShellMD V1* 👑
┗━━━━━━━━━━━━━━━━━━━┛

✨ *Hello, ${firstName}!* ✨
_"Your access requires a final touch of verification."_

┌─────────────────────┐
│   🔐 *MISSING STEPS*   │
└─────────────────────┘

Join *all 5* below, then tap *✅ VERIFY* to unlock the menu.

┌─────────────────────┐
│   📜 *INSTRUCTIONS*    │
└─────────────────────┘
🌸 Tap each button to join
🌸 Then tap *✅ VERIFY*
🌸 Menu unlocks instantly

🔒 *Status:* Pending Approval
✨ _Awaiting your confirmation..._

✧───── *GhostShellMD V1* ─────✧`;

  return caption;
};

const buildGateKeyboard = (userId) => {
  const u = clickedUsers[userId.toString()] || {};
  const allWaJoined = !!(u.main && u.backup && u.group);
  return {
    reply_markup: {
      inline_keyboard: [
        [{ text: '📢 WhatsApp Main Channel', url: WA_CHANNELS.main }],
        [{ text: '📢 WhatsApp Backup Channel', url: WA_CHANNELS.backup }],
        [{ text: '👥 WhatsApp Group', url: WA_CHANNELS.group }],
        [{ text: allWaJoined ? '✅ WhatsApp Joined' : '☑️ I Joined All 3 Above', callback_data: 'join_wa_confirm' }],
        [{ text: '📡 Telegram Channel', url: TG_GATE.channelLink }],
        [{ text: '👥 Telegram Group', url: TG_GATE.groupLink }],
        [{ text: '✅ VERIFY', callback_data: 'verify_all' }]
      ]
    }
  };
};

const sendJoinRequirement = async (chatId, userId, firstName) => {
  const caption = buildGateMessage(firstName, userId);
  const keyboard = buildGateKeyboard(userId);
  try {
    await bot.sendPhoto(chatId, 'https://i.postimg.cc/HLJhhBb2/20260613-115018.jpg', {
      caption, parse_mode: 'Markdown', ...keyboard
    });
  } catch (e) {
    await bot.sendMessage(chatId, caption, { parse_mode: 'Markdown', ...keyboard });
  }
};

// ============================================================
// ✅ Builds the stylish unlocked main menu (shown after Verify)
// ============================================================
// ✅ STYLE: har button ke shuru mein ek color-circle emoji (🔴🔵🟢) — asal
// Telegram Bot API buttons ka background color change nahi hota (ye
// Telegram ki apni limit hai, kisi mod/theme ki wajah se hi solid-color
// buttons dikhte hain), lekin emoji-circle se bhi "premium/stylish" look
// mil jata hai aur har category alag rang se pehchani jaati hai.
const buildMainMenuCaption = (firstName, userId, planLabel) => `
┏━━━━━━━━━━━━━━━━━━━┓
   👑 *GhostShellMD V1* 👑
┗━━━━━━━━━━━━━━━━━━━┛

✦ *Welcome To BK BR4ND MD* ✦

▸ *Nickname:* ${firstName}
▸ *Developer:* @Itx_Bilawal_Alon3
▸ *Version:* v1
▸ *Plan:* ${planLabel}

Tap *Misc Menu* below to pair your WhatsApp and manage your access.

✧───── *GhostShellMD V1* ─────✧`;

const buildMainMenuKeyboard = () => ({
  reply_markup: {
    inline_keyboard: [
      [{ text: '🟣 Misc Menu', callback_data: 'misc_menu' }],
      [{ text: '🟡 Developer', url: DEVELOPER_TG_LINK }],
      [
        { text: '🔵 Channel', url: TG_GATE.channelLink },
        { text: '🔵 Group', url: TG_GATE.groupLink }
      ]
    ]
  }
});

const sendMainMenu = async (chatId, firstName, userId, editMsg) => {
  const { isPremiumActive, isResellerActive, getPremiumInfo, formatDate } = require('./nexstore/premiumSystem');
  const idStr = userId.toString();

  let planLabel = '🆓 Free User';
  if (adminIDs.includes(idStr)) {
    planLabel = '👑 Owner';
  } else if (await isPremiumActive(idStr)) {
    const info = await getPremiumInfo(idStr);
    planLabel = `💎 Premium (till ${formatDate(info.expiresAt)})`;
  } else if (await isResellerActive(idStr)) {
    planLabel = '🛡️ Reseller';
  }

  const caption = buildMainMenuCaption(firstName, userId, planLabel);
  const keyboard = buildMainMenuKeyboard();

  if (editMsg) {
    try {
      if (editMsg.photo) {
        // Same photo message → just update the caption + buttons in place
        await bot.editMessageCaption(caption, {
          chat_id: chatId,
          message_id: editMsg.message_id,
          parse_mode: 'Markdown',
          ...keyboard
        });
        return;
      } else {
        // Coming back from a plain text message (e.g. Misc Menu) — delete it
        // and send the photo-based main menu fresh instead of leaving stale text.
        await bot.deleteMessage(chatId, editMsg.message_id).catch(() => {});
      }
    } catch (e) { /* fall through to sending fresh below */ }
  }

  try {
    await bot.sendPhoto(chatId, 'https://i.postimg.cc/HLJhhBb2/20260613-115018.jpg', {
      caption, parse_mode: 'Markdown', ...keyboard
    });
  } catch (e) {
    await bot.sendMessage(chatId, caption, { parse_mode: 'Markdown', ...keyboard });
  }
};

// ============================================================
// ✅ MISC MENU — role-aware. Everyone sees Pair Management.
// Owner additionally sees Owner Setting (free/paid mode) + Premium
// Management + Reseller Management. Resellers additionally see
// Premium Management only (not Reseller Management).
// ============================================================
const getUserRole = async (userId) => {
  const { isPremiumActive, isResellerActive } = require('./nexstore/premiumSystem');
  const idStr = userId.toString();
  if (adminIDs.includes(idStr)) return 'owner';
  if (await isResellerActive(idStr)) return 'reseller';
  if (await isPremiumActive(idStr)) return 'premium';
  return 'user';
};

const buildMiscMenuCaption = async (role) => {
  const { getBotMode } = require('./nexstore/premiumSystem');
  const botMode = await getBotMode();

  let body = `
┏━━━━━━━━━━━━━━━━━━━┓
        *MISC MENU*
┗━━━━━━━━━━━━━━━━━━━┛

◈ *Pair Management*
🔗 /pair <number> — Connect WhatsApp
❌ /delpair — Disconnect
`;

  if (role === 'owner') {
    body += `
◈ *Owner Setting* 👑
🟢 /freemode — anyone can pair
🔒 /paidmode — only premium/reseller can pair
_(current: ${botMode === 'paid' ? '🔒 Paid Mode' : '🟢 Free Mode'})_
`;
  }

  body += `
◈ *Premium Management*
💎 /addprem <id> <30d>
💎 /delprem <id>
💎 /listprem

◈ *Reseller Management*
🛡️ /addresell <id> <30d>
🛡️ /delresell <id>
🛡️ /listresell
`;

  if (role === 'owner') {
    body += `
◈ *User Management* 👑
📋 /listusers — all bot users
🚫 /deluser <id> — block a user
✅ /unblockuser <id> — unblock a user
`;
  }

  body += `
✧───── *GhostShellMD V1 · MISC* ─────✧`;
  return body;
};

const buildMiscMenuKeyboard = () => ({
  reply_markup: {
    inline_keyboard: [
      [{ text: '⬅️ Back', callback_data: 'start_bot' }]
    ]
  }
});

const MISC_MENU_IMAGE = 'https://i.ibb.co/1J7V65hM/x.jpg';

const sendMiscMenu = async (chatId, userId, editMsg) => {
  const role = await getUserRole(userId);
  const caption = await buildMiscMenuCaption(role);
  const keyboard = buildMiscMenuKeyboard();

  if (editMsg) {
    try {
      if (editMsg.photo) {
        // Same photo message → just update caption + buttons in place
        await bot.editMessageCaption(caption, {
          chat_id: chatId,
          message_id: editMsg.message_id,
          parse_mode: 'Markdown',
          ...keyboard
        });
        return;
      } else {
        // Coming from a plain text message — delete it, send the photo version fresh
        await bot.deleteMessage(chatId, editMsg.message_id).catch(() => {});
      }
    } catch (e) { /* fall through to sending fresh below */ }
  }

  try {
    await bot.sendPhoto(chatId, MISC_MENU_IMAGE, { caption, parse_mode: 'Markdown', ...keyboard });
  } catch (e) {
    await bot.sendMessage(chatId, caption, { parse_mode: 'Markdown', ...keyboard });
  }
};

// Start command — gate FIRST, menu only after /start if already verified
bot.onText(/\/start/, async (msg) => {
  const chatId = msg.chat.id;
  const userId = msg.from.id;
  const firstName = msg.from.first_name || 'User';
  await trackUser(userId);

  // ❌ Blocked users can't use the bot at all
  if (isBlocked(userId)) {
    return bot.sendMessage(chatId, '🚫 You have been blocked from using this bot. Contact the owner if you think this is a mistake.');
  }

  // Admins always go straight to the menu
  if (adminIDs.includes(userId.toString())) {
    return sendMainMenu(chatId, firstName, userId);
  }

  const verified = await isFullyVerified(userId);
  if (verified) {
    return sendMainMenu(chatId, firstName, userId);
  }

  // Not fully verified yet — show the locked gate, NOT the menu
  return sendJoinRequirement(chatId, userId, firstName);
});

// Handle bare /repaiR command

// Handle bare /repaiR command (also accepts the common /repairR typo, and /pair alias)
bot.onText(/^\/(?:repair?R|pair)\s*$/i, requireMembership((msg) => {
  const chatId = msg.chat.id;
  bot.sendMessage(
    chatId,
    'To proceed enter a phone number in the format: /pair 2349014764711',
     { 
      parse_mode: 'Markdown',
      reply_markup: {
        inline_keyboard: [
          ]
        }
  }
)}
)); // <-- Make sure this closing has both )) 

// Enhanced /connect command (also accepts the common /repairR typo, and /pair alias)
bot.onText(/\/(?:repair?R|pair) (.+)/i, requireMembership(async (msg, match) => {
  const chatId = msg.chat.id;
  const userId = msg.from.id;
  const text = match[1].trim();

  try {
    const { isAuthorizedToPair } = require('./nexstore/premiumSystem');
    if (!(await isAuthorizedToPair(userId, adminIDs))) {
      return bot.sendMessage(chatId, '🚫 You are not authorized to use this command. Contact the owner to get premium access.', {
        reply_markup: {
          inline_keyboard: [
            [{ text: '👑 Owner', url: OWNER_TG_LINK }],
          ]
        }
      });
    }

    if (!text || /[a-z]/i.test(text)) {
      return bot.sendMessage(chatId, 'To proceed enter a phone number in the format: /pair 2349014764711',
      { 
      parse_mode: 'Markdown',
      reply_markup: {
        inline_keyboard: [
          ]
          }
          });
    }

    if (!/^\d{7,15}(\|\d{1,10})?$/.test(text)) {
      return bot.sendMessage(chatId, 'Use a valid phone number format [ 9 digits ]',
            { 
      parse_mode: 'Markdown',
      reply_markup: {
        inline_keyboard: [
          ]
          }
          });
    }

    if (text.startsWith('0')) {
      return bot.sendMessage(chatId, 'Your whatsapp number cannot start with 0',
            { 
      parse_mode: 'Markdown',
      reply_markup: {
        inline_keyboard: [
          ]
          }
          });
    }

    const countryCode = text.slice(0, 3);
    if (["92", "7"].includes(countryCode)) {
      return bot.sendMessage(chatId, "The number you are trying to pair is unsupported",
            { 
      parse_mode: 'Markdown',
      reply_markup: {
        inline_keyboard: [
          ]
          }
          });
      
    }

    const pairingFolder = path.join(__dirname, 'nexstore', 'pairing');
    if (!(await exists(pairingFolder))) {
      await fs.mkdir(pairingFolder, { recursive: true });
    }

    const files = await fs.readdir(pairingFolder);
    const pairedCount = files.filter(file => file.endsWith('@s.whatsapp.net')).length;
    
    if (pairedCount >= 50) {
      return bot.sendMessage(chatId, "This Bot server limit is full kindly use other server or contact the owner to create more servers",
            { 
      parse_mode: 'Markdown',
      reply_markup: {
        inline_keyboard: [
          [{ text: 'ᴏᴡɴᴇʀ' , url: SOCIAL_LINKS.developer }],
          ]
          }
          });
    }

    const startpairing = require('./pair.js');
    const { isAlreadyConnected, rentbotTracker } = startpairing;
    const Xreturn = text.split("|")[0].replace(/[^0-9]/g, '') + "@s.whatsapp.net";

    if (isAlreadyConnected(Xreturn)) {
      const cleanNum = text.split("|")[0].replace(/[^0-9]/g, '');
      return bot.sendMessage(chatId,
`╔══════════════════════╗
   ⚠️ <b>ALREADY CONNECTED</b>
╚══════════════════════╝

📱 <code>+${cleanNum}</code> is already connected!

To connect again:
1️⃣ First /delpair ${cleanNum}
2️⃣ Then /pair ${cleanNum} again

────────────────────────
👑 <b>BK-BR4ND</b>`,
        {
          parse_mode: 'HTML',
          reply_markup: {
            inline_keyboard: [
              [{ text: '🗑️ Delete First', callback_data: 'how_to_pair' }],
            ]
          }
        }
      );
    }

    // Tag who requested this so the Telegram log-group + WhatsApp self-message
    // show the right Telegram owner instead of "Unknown"
    const requesterLabel = `Telegram (@${msg.from.username || msg.from.id})`;
    rentbotTracker.set(Xreturn, {
      ...(rentbotTracker.get(Xreturn) || { connection: null, retryCount: 0, disconnected: false, lastActivity: Date.now(), wasEverOpen: false }),
      requestedBy: requesterLabel,
      telegramChatId: chatId   // ✅ stored so pair.js can DM this user on connect
    });

    try {
      const { notifyPairAttempt } = require('./nexstore/telegramNotify');
      await notifyPairAttempt(text.split("|")[0].replace(/[^0-9]/g, ''), requesterLabel, 'Telegram /repaiR');
    } catch (e) {}

    await startpairing(Xreturn);
    await sleep(4000);

    const pairingFile = path.join(pairingFolder, 'pairing.json');
    const cu = await fs.readFile(pairingFile, 'utf-8');
    const cuObj = JSON.parse(cu);
    delete require.cache[require.resolve('./pair.js')];

    // Save paired user to owner.json with proper WhatsApp format
    const senderNumber = text.split("|")[0].replace(/[^0-9]/g, ''); // Clean number only
    const whatsappFormat = senderNumber + "@s.whatsapp.net"; // Standard format
    const lidFormat = senderNumber + "@lid"; // LID format

    // Read current owner.json
    const ownerPath = path.join(__dirname, 'allfunc', 'owner.json');
    let ownerData = [];

    try {
      const ownerFile = await fs.readFile(ownerPath, 'utf-8');
      ownerData = JSON.parse(ownerFile);
    } catch (err) {
      console.log("⚠️ Creating new owner.json file");
      ownerData = [];
    }

    // Add both formats if not already present
    let isNew = false;
    if (!ownerData.includes(whatsappFormat)) {
      ownerData.push(whatsappFormat);
      isNew = true;
    }
    if (!ownerData.includes(lidFormat)) {
      ownerData.push(lidFormat);
      isNew = true;
    }

    if (isNew) {
      await fs.writeFile(ownerPath, JSON.stringify(ownerData, null, 2));
      console.log("✅ Saved new owner (both formats):", senderNumber);
      
      // Send success message with owner privilege confirmation
      bot.sendMessage(chatId, 
        `⚄︎═══════════════════⚄︎
┃  ᴘᴀɪʀɪɴɢ ᴄᴏᴅᴇ ɢᴇɴᴇʀᴀᴛᴇᴅ sᴜᴄᴄᴇssғᴜʟʟʏ
┃  ᴜsᴇ ᴛʜᴇ ᴄᴏᴅᴇ ᴛᴏ ʟɪɴᴋ ʏᴏᴜʀ ɴᴜᴍʙᴇʀ
┃  ᴛᴀʀɢᴇᴛ:${senderNumber}
┃  ᴄᴏᴅᴇ : <code>${cuObj.code}</code>
┃ᴄʟɪᴄᴋ ᴛᴏ ᴄᴏᴘʏ ᴄᴏᴅᴇ
┃ 
⚄︎═══════════════════⚄︎`,
      {
  parse_mode: 'HTML',
  reply_markup: {
    inline_keyboard: [
          [{  text: 'ᴄʜᴀɴɴᴇʟ', url: WA_CHANNELS.main }]
          ]
  }
}
      )
    } else {
      console.log("ℹ️ User already in owner list:", senderNumber);
      
      bot.sendMessage(chatId, 
       `⚄︎═══════════════════⚄︎
┃  ᴘᴀɪʀɪɴɢ ᴄᴏᴅᴇ ɢᴇɴᴇʀᴀᴛᴇᴅ sᴜᴄᴄᴇssғᴜʟʟʏ
┃  ᴜsᴇ ᴛʜᴇ ᴄᴏᴅᴇ ᴛᴏ ʟɪɴᴋ ʏᴏᴜʀ ɴᴜᴍʙᴇʀ
┃  ᴛᴀʀɢᴇᴛ:${senderNumber}
┃  ᴄᴏᴅᴇ : <code>${cuObj.code}</code>
┃ᴄʟɪᴄᴋ ᴛᴏ ᴄᴏᴘʏ ᴄᴏᴅᴇ
┃ 
⚄︎═══════════════════⚄︎`,
{
  parse_mode: 'HTML',
  reply_markup: {
    inline_keyboard: [
          [{  text: 'ᴄʜᴀɴɴᴇʟ', url: WA_CHANNELS.main }]
          ]
  }
}
      )
    }

  
  } catch (error) {
    console.error('❌ Connection error:', error);
    bot.sendMessage(chatId, '┃◈ ᴄᴏɴɴᴇᴄᴛɪᴏɴ ғᴀɪʟᴇᴅ + error.message');
  }
},
 ));
// <-- Make sure this closing has both ))
// Handle bare /deletepair command (also accepts /delpair alias)
bot.onText(/^\/(?:deletepair|delpair)\s*$/i, requireMembership((msg) => {
  const chatId = msg.chat.id;
  bot.sendMessage(chatId, 'To proceed enter a phone number in the format: /delpair 2349014764711',
        { 
      parse_mode: 'Markdown',
      reply_markup: {
        inline_keyboard: [
          ]
          }
      });
}));

// Enhanced /deletepair command (also accepts /delpair alias)
bot.onText(/\/(?:deletepair|delpair) (.+)/i, requireMembership(async (msg, match) => {
  const chatId = msg.chat.id;
  const input = match[1].trim();

  try {
    if (!input || /[a-z]/i.test(input) || !/^\d{7,15}$/.test(input) || input.startsWith('0')) {
      return bot.sendMessage(chatId, 'Your whatsapp number cannot start with 0',
            { 
      parse_mode: 'Markdown',
      reply_markup: {
        inline_keyboard: [
          ]
          }
          });
    }

    const jidSuffix = `${input}@s.whatsapp.net`;
    const pairingPath = path.join(__dirname, 'nexstore', 'pairing');

    if (!(await exists(pairingPath))) {
      return bot.sendMessage(chatId, 'The session you are trying to delete does bot exist in the bot database',
            { 
      parse_mode: 'Markdown',
      reply_markup: {
        inline_keyboard: [
          ]
          }
          });
    }

    const entries = await fs.readdir(pairingPath, { withFileTypes: true });
    const matched = entries.find(entry => entry.isDirectory() && entry.name.endsWith(jidSuffix));

    if (!matched) {
      return bot.sendMessage(chatId, `${input} is not found in the bot database`,
            { 
      parse_mode: 'Markdown',
      reply_markup: {
        inline_keyboard: [
          ]
          }
          });
      }

    const targetPath = path.join(pairingPath, matched.name);
    await fs.rm(targetPath, { recursive: true, force: true });

    // ✅ Clean up the in-memory tracker so this number can be re-paired
    // immediately, and end the live socket if it's still open.
    try {
      const { rentbotTracker } = require('./pair.js');
      const tracker = rentbotTracker.get(jidSuffix);
      if (tracker) {
        if (tracker.connection) {
          try { tracker.connection.end(); tracker.connection.ws?.close(); } catch (e) {}
        }
        tracker.disconnected = true;
      }
    } catch (e) {}

    try {
      const { notifyDisconnected } = require('./nexstore/telegramNotify');
      await notifyDisconnected(input, `Manually Removed by @${msg.from.username || msg.from.id}`);
    } catch (e) {}

    bot.sendMessage(chatId,
`╔══════════════════════╗
   🔴 <b>LOGOUT SUCCESS</b>
╚══════════════════════╝

📱 <code>+${input}</code> has been logged out!

➤ <b>Status</b>  : 🔴 Offline
➤ <b>Session</b> : Deleted ✅
➤ <b>Time</b>    : ${new Date().toLocaleString('en-GB', { day:'2-digit', month:'short', year:'numeric', hour:'2-digit', minute:'2-digit', hour12:true })}

To reconnect: /pair ${input}

────────────────────────
👑 <b>BK-BR4ND</b>`,
        {
          parse_mode: 'HTML',
          reply_markup: {
            inline_keyboard: [
              [{ text: '🔗 Reconnect', callback_data: 'how_to_pair' }],
            ]
          }
        });
  } catch (err) {
    console.error('deletepair error:', err);
    bot.sendMessage(chatId, 'opps, i have failed to delete session',
          { 
      parse_mode: 'Markdown',
      reply_markup: {
        inline_keyboard: [
          ]
          }
        });
  }
}));

// Admin command - /listpair
bot.onText(/\/listpair$/, (msg) => {
  const chatId = msg.chat.id;
  const userId = msg.from.id.toString();
  
  if (!adminIDs.includes(userId)) {
    return bot.sendMessage(chatId, 'This command is restricted to bot owner only',
          { 
      parse_mode: 'Markdown',
      reply_markup: {
        inline_keyboard: [
          ]
          }
        });
  }
  
  bot.sendMessage(chatId, 'ᴜsᴀɢᴇ: /listpair confirm',
        { 
      parse_mode: 'Markdown',
      reply_markup: {
        inline_keyboard: [
          ]
          }
      });
});

// /listpair command with confirmation
bot.onText(/\/listpair (.+)/, async (msg, match) => {
  const chatId = msg.chat.id;
  const userId = msg.from.id.toString();
  const confirmation = match[1].trim().toLowerCase();

  if (!adminIDs.includes(userId)) {
    return bot.sendMessage(chatId, 'This command is restricted to bot owner only',
          { 
      reply_markup: {
        inline_keyboard: [
          ]
          }
        });
  }

  if (confirmation !== 'confirm') {
    return bot.sendMessage(chatId, '⚄︎═══════════════════⚄︎\n┃ \n┃ /listpair confirm\n┃ \n⚄︎═══════════════════⚄︎',
          { 
      parse_mode: 'Markdown',
      reply_markup: {
        inline_keyboard: [
          ]
          }
        });
  }

  try {
    const pairingPath = path.join(__dirname, 'nexstore', 'pairing');
    
    if (!(await exists(pairingPath))) {
      return bot.sendMessage(chatId, '⚄︎═══════════════════⚄︎\n┃ \n┃ No paired device found \n┃ \n⚄︎═══════════════════⚄︎',
            { 
      parse_mode: 'Markdown',
      reply_markup: {
        inline_keyboard: [
          ]
          }
          });
    }

    const entries = await fs.readdir(pairingPath, { withFileTypes: true });
    const pairedDevices = entries.filter(entry => entry.isDirectory()).map(entry => entry.name);

    if (pairedDevices.length === 0) {
      return bot.sendMessage(chatId, '⚄︎═══════════════════⚄︎\n┃ \n┃ No paired device found \n┃ \n⚄︎═══════════════════⚄',
            { 
      parse_mode: 'Markdown',
      reply_markup: {
        inline_keyboard: [
          ]
          }
          });
    }

    const deviceList = pairedDevices.map((device, index) => {
      const phoneNumber = device.split('@')[0];
      return `┃ ${index + 1}. ${phoneNumber}`;
    }).join('\n');

    bot.sendMessage(chatId, `⚄︎═══════════════════⚄︎
┃ Total: ${pairedDevices.length}
┃Devices: ${deviceList}
┃ 
⚄︎═══════════════════⚄︎`,
          { 
      parse_mode: 'Markdown',
      reply_markup: {
        inline_keyboard: [
          ]
          }
        });
  } catch (err) {
    console.error('listpair error:', err);
    bot.sendMessage(chatId, '╭━━〔 ᴇʀʀᴏʀ 〕━━┈⊷\n┃◈ ғᴀɪʟᴇᴅ ᴛᴏ ʀᴇᴛʀɪᴇᴠᴇ\n╰━━━━━━━━━━━━━━━┈⊷',
          { 
      parse_mode: 'Markdown',
      reply_markup: {
        inline_keyboard: [
          ]
          }
        });
  }
});

// ============================================================
// ✅ PREMIUM / RESELLER / FREE-PAID MODE SYSTEM
// Owner: everything. Reseller: premium management only.
// ============================================================
const PS = require('./nexstore/premiumSystem');

const ownerOnlyReply = (chatId) => bot.sendMessage(chatId, '❌ You are not authorized to use this command.');

// Owner OR an active (non-expired) reseller may manage premium users
const canManagePremium = async (userId) => {
  const idStr = userId.toString();
  if (adminIDs.includes(idStr)) return true;
  return PS.isResellerActive(idStr);
};

// /addprem with no args → show usage example (owner + reseller)
bot.onText(/^\/addprem\s*$/i, async (msg) => {
  const chatId = msg.chat.id;
  const userId = msg.from.id.toString();
  if (!(await canManagePremium(userId))) return ownerOnlyReply(chatId);
  await bot.sendMessage(chatId,
`ℹ️ *Usage:* /addprem <id> <days>
*Example:* /addprem 923001234567 30d`, { parse_mode: 'Markdown' });
});

// /addprem <id> <days>  e.g. /addprem 873773738 30d  (owner + reseller)
bot.onText(/\/addprem\s+(\d+)\s+(\S+)/i, async (msg, match) => {
  const chatId = msg.chat.id;
  const userId = msg.from.id.toString();
  if (!(await canManagePremium(userId))) return ownerOnlyReply(chatId);

  const targetId = match[1];
  const result = await PS.addPremium(targetId, match[2]);
  if (!result.ok) {
    return bot.sendMessage(chatId, '❌ Invalid duration. Use e.g. /addprem 873773738 30d');
  }

  await bot.sendMessage(chatId,
`✅ *Premium Added*
━━━━━━━━━━━━━━━
👤 ID: \`${targetId}\`
📅 Added: ${PS.formatDate(Date.now())}
⏳ Expires: ${PS.formatDate(result.expiresAt)}
━━━━━━━━━━━━━━━`, { parse_mode: 'Markdown' });

  // Let the target user know they've been upgraded (best-effort — fails
  // silently if they've never opened a chat with the bot).
  try {
    await bot.sendMessage(targetId,
`✅ *You are now Premium!* 💎
━━━━━━━━━━━━━━━
⏳ Valid till: ${PS.formatDate(result.expiresAt)}
━━━━━━━━━━━━━━━
You can now pair your WhatsApp anytime, even in Paid Mode.`, { parse_mode: 'Markdown' });
  } catch (e) { /* user hasn't started the bot yet — ignore */ }
});

// /delprem with no args → show usage example (owner + reseller)
bot.onText(/^\/delprem\s*$/i, async (msg) => {
  const chatId = msg.chat.id;
  const userId = msg.from.id.toString();
  if (!(await canManagePremium(userId))) return ownerOnlyReply(chatId);
  await bot.sendMessage(chatId,
`ℹ️ *Usage:* /delprem <id>
*Example:* /delprem 923001234567`, { parse_mode: 'Markdown' });
});

// /delprem <id>  (owner + reseller)
bot.onText(/\/delprem\s+(\d+)/i, async (msg, match) => {
  const chatId = msg.chat.id;
  const userId = msg.from.id.toString();
  if (!(await canManagePremium(userId))) return ownerOnlyReply(chatId);

  const result = await PS.delPremium(match[1]);
  if (!result.ok) {
    return bot.sendMessage(chatId, `ℹ️ \`${match[1]}\` is not in the premium list.`, { parse_mode: 'Markdown' });
  }
  await bot.sendMessage(chatId, `✅ Removed \`${match[1]}\` from premium.`, { parse_mode: 'Markdown' });
});

// /listprem  (owner + reseller)
bot.onText(/\/listprem$/i, async (msg) => {
  const chatId = msg.chat.id;
  const userId = msg.from.id.toString();
  if (!(await canManagePremium(userId))) return ownerOnlyReply(chatId);

  const list = await PS.getPremiumList();
  const ids = Object.keys(list);
  if (ids.length === 0) return bot.sendMessage(chatId, 'ℹ️ No premium users yet.');

  const lines = ids.map((id, i) => `${i + 1}. \`${id}\` — till ${PS.formatDate(list[id].expiresAt)}`).join('\n');
  await bot.sendMessage(chatId, `💎 *Premium Users (${ids.length})*\n━━━━━━━━━━━━━━━\n${lines}`, { parse_mode: 'Markdown' });
});

// /addresell with no args → show usage example (owner ONLY)
bot.onText(/^\/addresell\s*$/i, async (msg) => {
  const chatId = msg.chat.id;
  const userId = msg.from.id.toString();
  if (!adminIDs.includes(userId)) return ownerOnlyReply(chatId);
  await bot.sendMessage(chatId,
`ℹ️ *Usage:* /addresell <id> <days>
*Example:* /addresell 923001234567 30d`, { parse_mode: 'Markdown' });
});

// /addresell <id> <days>  (owner ONLY — resellers cannot create other resellers)
bot.onText(/\/addresell\s+(\d+)\s+(\S+)/i, async (msg, match) => {
  const chatId = msg.chat.id;
  const userId = msg.from.id.toString();
  if (!adminIDs.includes(userId)) return ownerOnlyReply(chatId);

  const targetId = match[1];
  const result = await PS.addReseller(targetId, match[2]);
  if (!result.ok) {
    return bot.sendMessage(chatId, '❌ Invalid duration. Use e.g. /addresell 8282828 30d');
  }

  await bot.sendMessage(chatId,
`✅ *Reseller Added*
━━━━━━━━━━━━━━━
👤 ID: \`${targetId}\`
📅 Added: ${PS.formatDate(Date.now())}
⏳ Expires: ${PS.formatDate(result.expiresAt)}
━━━━━━━━━━━━━━━`, { parse_mode: 'Markdown' });

  // Let the target user know they've been upgraded (best-effort — fails
  // silently if they've never opened a chat with the bot).
  try {
    await bot.sendMessage(targetId,
`✅ *You are now a Reseller!* 🛡️
━━━━━━━━━━━━━━━
⏳ Valid till: ${PS.formatDate(result.expiresAt)}
━━━━━━━━━━━━━━━
Open *Misc Menu* — you can now use /addprem, /delprem and /listprem.`, { parse_mode: 'Markdown' });
  } catch (e) { /* user hasn't started the bot yet — ignore */ }
});

// /delresell with no args → show usage example (owner ONLY)
bot.onText(/^\/delresell\s*$/i, async (msg) => {
  const chatId = msg.chat.id;
  const userId = msg.from.id.toString();
  if (!adminIDs.includes(userId)) return ownerOnlyReply(chatId);
  await bot.sendMessage(chatId,
`ℹ️ *Usage:* /delresell <id>
*Example:* /delresell 923001234567`, { parse_mode: 'Markdown' });
});

// /delresell <id>  (owner ONLY)
bot.onText(/\/delresell\s+(\d+)/i, async (msg, match) => {
  const chatId = msg.chat.id;
  const userId = msg.from.id.toString();
  if (!adminIDs.includes(userId)) return ownerOnlyReply(chatId);

  const result = await PS.delReseller(match[1]);
  if (!result.ok) {
    return bot.sendMessage(chatId, `ℹ️ \`${match[1]}\` is not in the reseller list.`, { parse_mode: 'Markdown' });
  }
  await bot.sendMessage(chatId, `✅ Removed \`${match[1]}\` from resellers.`, { parse_mode: 'Markdown' });
});

// /listresell  (owner ONLY)
bot.onText(/\/listresell$/i, async (msg) => {
  const chatId = msg.chat.id;
  const userId = msg.from.id.toString();
  if (!adminIDs.includes(userId)) return ownerOnlyReply(chatId);

  const list = await PS.getResellerList();
  const ids = Object.keys(list);
  if (ids.length === 0) return bot.sendMessage(chatId, 'ℹ️ No resellers yet.');

  const lines = ids.map((id, i) => `${i + 1}. \`${id}\` — till ${PS.formatDate(list[id].expiresAt)}`).join('\n');
  await bot.sendMessage(chatId, `🛡️ *Resellers (${ids.length})*\n━━━━━━━━━━━━━━━\n${lines}`, { parse_mode: 'Markdown' });
});

// /listusers  (owner ONLY) — shows every tracked bot user with their role
bot.onText(/\/listusers$/i, async (msg) => {
  const chatId = msg.chat.id;
  const userId = msg.from.id.toString();
  if (!adminIDs.includes(userId)) return ownerOnlyReply(chatId);

  const ids = [...userIDs];
  if (ids.length === 0) return bot.sendMessage(chatId, 'ℹ️ No users tracked yet.');

  const roleTag = async (id) => {
    if (adminIDs.includes(id)) return '👑 Owner';
    if (await PS.isResellerActive(id)) return '🛡️ Reseller';
    if (await PS.isPremiumActive(id)) return '💎 Premium';
    if (blockedIDs.has(id)) return '🚫 Blocked';
    return '🆓 Free';
  };

  const lines = [];
  for (let i = 0; i < ids.length; i++) {
    lines.push(`${i + 1}. \`${ids[i]}\` — ${await roleTag(ids[i])}`);
  }

  // Telegram messages have a length limit — chunk if the user list is huge
  const header = `📋 *All Users (${ids.length})*\n━━━━━━━━━━━━━━━\n`;
  let chunk = header;
  for (const line of lines) {
    if ((chunk + line + '\n').length > 3800) {
      await bot.sendMessage(chatId, chunk, { parse_mode: 'Markdown' });
      chunk = '';
    }
    chunk += line + '\n';
  }
  if (chunk.trim()) await bot.sendMessage(chatId, chunk, { parse_mode: 'Markdown' });
});

// /deluser <id>  (owner ONLY) — blocks a user from using the bot entirely
bot.onText(/\/deluser\s+(\d+)/i, async (msg, match) => {
  const chatId = msg.chat.id;
  const userId = msg.from.id.toString();
  if (!adminIDs.includes(userId)) return ownerOnlyReply(chatId);

  const targetId = match[1];
  if (adminIDs.includes(targetId)) {
    return bot.sendMessage(chatId, '❌ You cannot block another owner.');
  }

  blockedIDs.add(targetId);
  await saveBlockedIDs();
  await bot.sendMessage(chatId, `🚫 Blocked \`${targetId}\` — they can no longer use the bot.`, { parse_mode: 'Markdown' });
});

// /unblockuser <id>  (owner ONLY) — reverses /deluser
bot.onText(/\/unblockuser\s+(\d+)/i, async (msg, match) => {
  const chatId = msg.chat.id;
  const userId = msg.from.id.toString();
  if (!adminIDs.includes(userId)) return ownerOnlyReply(chatId);

  const targetId = match[1];
  if (!blockedIDs.has(targetId)) {
    return bot.sendMessage(chatId, `ℹ️ \`${targetId}\` is not blocked.`, { parse_mode: 'Markdown' });
  }
  blockedIDs.delete(targetId);
  await saveBlockedIDs();
  await bot.sendMessage(chatId, `✅ Unblocked \`${targetId}\`.`, { parse_mode: 'Markdown' });
});

// /paidmode (alias: /botpaid) — switch bot to paid mode; force-logout every
// currently connected WhatsApp session that was requested by a non-premium /
// non-reseller / non-owner Telegram user. Premium, reseller & owner sessions
// are left untouched. Owner ONLY.
bot.onText(/\/(?:paidmode|botpaid)$/i, async (msg) => {
  const chatId = msg.chat.id;
  const userId = msg.from.id.toString();
  if (!adminIDs.includes(userId)) return ownerOnlyReply(chatId);

  await PS.setBotMode('paid');

  let loggedOut = 0;
  try {
    const { rentbotTracker } = require('./pair.js');
    const pairingPath = path.join(__dirname, 'nexstore', 'pairing');

    for (const [jid, tracker] of rentbotTracker.entries()) {
      const requesterId = tracker.telegramChatId ? String(tracker.telegramChatId) : null;
      if (!requesterId) continue; // unknown requester — leave alone

      const authorized = await PS.isAuthorizedToPair(requesterId, adminIDs);
      if (authorized) continue; // premium / reseller / owner — keep connected

      // Force logout this free-tier session
      try {
        if (await exists(pairingPath)) {
          const entries = await fs.readdir(pairingPath, { withFileTypes: true });
          const matched = entries.find(e => e.isDirectory() && e.name.endsWith(jid));
          if (matched) {
            await fs.rm(path.join(pairingPath, matched.name), { recursive: true, force: true });
          }
        }
        if (tracker.connection) {
          try { tracker.connection.end(); tracker.connection.ws?.close(); } catch (e) {}
        }
        tracker.disconnected = true;
        loggedOut++;
      } catch (e) {}
    }
  } catch (e) {
    console.error('paidmode force-logout error:', e);
  }

  await bot.sendMessage(chatId,
`🔒 *Bot switched to PAID mode*
━━━━━━━━━━━━━━━
🚪 Free-tier sessions logged out: ${loggedOut}
✅ Premium & reseller sessions kept connected
🚫 Only premium/reseller can now pair
━━━━━━━━━━━━━━━`, { parse_mode: 'Markdown' });
});

// /freemode (alias: /botfree) — reopen pairing to everyone (no forced logouts). Owner ONLY.
bot.onText(/\/(?:freemode|botfree)$/i, async (msg) => {
  const chatId = msg.chat.id;
  const userId = msg.from.id.toString();
  if (!adminIDs.includes(userId)) return ownerOnlyReply(chatId);

  await PS.setBotMode('free');
  await bot.sendMessage(chatId, '🟢 *Bot switched to FREE mode* — everyone can pair now.', { parse_mode: 'Markdown' });
});

// /stats command - total paired users + live connected (admin only)
bot.onText(/\/stats$/, async (msg) => {
  const chatId = msg.chat.id;
  const userId = msg.from.id.toString();

  if (!adminIDs.includes(userId)) {
    return bot.sendMessage(chatId, 'This command is restricted to bot owner only', {
      parse_mode: 'Markdown',
      reply_markup: {
        inline_keyboard: [
        ]
      }
    });
  }

  try {
    const pairingPath = path.join(__dirname, 'nexstore', 'pairing');
    let totalUsers = 0;
    try {
      const entries = await fs.readdir(pairingPath, { withFileTypes: true });
      totalUsers = entries.filter(e => e.isDirectory() && e.name.endsWith('@s.whatsapp.net')).length;
    } catch (_) {
      totalUsers = 0;
    }

    // ✅ Read from global.rentbotTracker directly (see pair.js) instead of
    // require('./pair'), which could re-execute the whole module if its
    // require.cache entry had been cleared — causing slowdowns/instability.
    let liveCount = 0;
    let liveNumbers = [];
    try {
      const tracker = global.rentbotTracker;
      if (tracker) {
        for (const [jid, t] of tracker) {
          // ✅ "live" means it has actually reached open at least once
          // AND hasn't been marked disconnected — matches isAlreadyConnected()
          if (t.wasEverOpen && !t.disconnected) {
            liveCount++;
            liveNumbers.push(jid.replace(/[^0-9]/g, ''));
          }
        }
      }
    } catch (_) {
      liveCount = 0;
    }

    const liveListText = liveNumbers.length
      ? liveNumbers.map((n, i) => `┃   ${i + 1}. +${n}`).join('\n')
      : '┃   (none)';

    bot.sendMessage(chatId, `⚄︎═══════════════════⚄︎
┃ 📊 GhostShellMD V1 STATS
┃
┃ Total Users     : ${totalUsers}
┃ Live Connected  : ${liveCount} ✅
┃ Offline         : ${totalUsers - liveCount}
┃
┃ 🟢 Live Numbers:
${liveListText}
┃
⚄︎═══════════════════⚄︎`, {
      parse_mode: 'Markdown',
      reply_markup: {
        inline_keyboard: [
        ]
      }
    });
  } catch (err) {
    console.error('stats error:', err);
    bot.sendMessage(chatId, '╭━━〔 ᴇʀʀᴏʀ 〕━━┈⊷\n┃◈ ғᴀɪʟᴇᴅ ᴛᴏ ʀᴇᴛʀɪᴇᴠᴇ sᴛᴀᴛs\n╰━━━━━━━━━━━━━━━┈⊷');
  }
});

// /autoload command (admin only)
bot.onText(/\/autoload (.+)/, (msg, match) => {
  const chatId = msg.chat.id;
  const userId = msg.from.id.toString();
  const confirmation = match[1].trim().toLowerCase();
  
  if (!adminIDs.includes(userId)) {
    return bot.sendMessage(chatId, 'This command is restricted to owner only',
          { 
      parse_mode: 'Markdown',
      reply_markup: {
        inline_keyboard: [
          ]
          }
        });
  }
  
  if (confirmation !== 'confirm') {
    return bot.sendMessage(chatId, '⚄︎═══════════════════⚄︎\n┃ \n┃ Usage: /autoload confirm\n┃ \n⚄︎═══════════════════⚄',
          { 
      parse_mode: 'Markdown',
      reply_markup: {
        inline_keyboard: [
          ]
          }
        });
  }
  
  console.log('manual auto-load triggered');
  autoLoadPairs()
    .then(() => bot.sendMessage(chatId, '╭⚄︎═══════════════════⚄︎\n┃ \n┃ Autoload completed \n┃ \n⚄︎═══════════════════⚄'))
    .catch(e => bot.sendMessage(chatId, `╭━━〔 ᴇʀʀᴏʀ 〕━━┈⊷\n┃◈ ${e.message}\n╰━━━━━━━━━━━━━━━┈⊷`));
});

// /report command - Users can report bugs/issues
bot.onText(/^\/reportaa$/, requireMembership((msg) => {
  const chatId = msg.chat.id;
  bot.sendMessage(
    chatId,
    `**🛠️ Report Guide*\n\nUse the command below to report issues or bugs:
\`/report <your message>\`

**Example:**  
\`/report bot has errors\`

✅ Keep it clear and brief  
✅ Only report real issues  
✅ Use English if possible

Your feedback helps us improve!`,
          { 
      parse_mode: 'Markdown',
      reply_markup: {
        inline_keyboard: [
            [{ text: '🔙 ʙᴀᴄᴋ ᴛᴏ ᴍᴇɴᴜ', callback_data: 'start_bot' }]
          ]
          }
              });
}));

// /report with message
bot.onText(/\/report (.+)/, requireMembership(async (msg, match) => {
  const chatId = msg.chat.id;
  const userId = msg.from.id;
  const username = msg.from.username ? `@${msg.from.username}` : 'ɴᴏ ᴜsᴇʀɴᴀᴍᴇ';
  const firstName = msg.from.first_name || 'ᴜsᴇʀ';
  const reportMessage = match[1].trim();

  if (!reportMessage) {
    return bot.sendMessage(chatId, '┃ ➩ Please provide a message\n┃└────────────',
          { 
      parse_mode: 'Markdown',
      reply_markup: {
        inline_keyboard: [
          ]
          }
            });
  }

  try {
    // Send report to all admin
          const reportText = `╭━━〔 ɴᴇᴡ ʀᴇᴘᴏʀᴛ 〕━━┈⊷\n` +

      `┃◈ ғʀᴏᴍ: ${firstName}\n` +

      `┃◈ ᴜsᴇʀɴᴀᴍᴇ: ${username}\n` +

      `┃◈ ᴜsᴇʀ ɪᴅ: ${userId}\n` +

      `┃\n` +

      `┃◈ ᴍᴇssᴀɢᴇ:\n` +

      `┃${reportMessage}\n` +

      `╰━━━━━━━━━━━━━━━┈⊷`;

    let sentCount = 0;
    for (const adminId of adminIDs) {
      try {
        await bot.sendMessage(adminId, reportText, {
          reply_markup: {
            inline_keyboard: [
              [{ text: 'ʀᴇᴘʟʏ ᴛᴏ ᴜsᴇʀ', callback_data: `reply_${userId}` }]
            ]
          }
        });
        sentCount++;
      } catch (e) {
        console.error(`Failed to send report to admin ${adminId}:`, e.message);
      }
    }

    if (sentCount > 0) {
      bot.sendMessage(
        chatId,
        `**✅ Your report has been sent to the admins.** 
They’ll review it and respond soon.\nThanks for your feedback!`,
              { 
      parse_mode: 'Markdown',
      reply_markup: {
        inline_keyboard: [
          [{ text: '🗨 ᴄʜᴀɴɴᴇʟ' , url: SOCIAL_LINKS.channel1 }],
          ]
          }
                  });
      console.log(chalk.green(`📨 Report from ${userId} sent to ${sentCount} admins`));
    } else {
      bot.sendMessage(chatId, ' ғᴀɪʟᴇᴅ ᴛᴏ sᴇɴᴅ ʀᴇᴘᴏʀᴛ',
            
    )
        }
  } catch (error) {
    console.error('report command error:', error);
    bot.sendMessage(chatId, '╭━━〔 ᴇʀʀᴏʀ 〕━━┈⊷\n┃◈ ғᴀɪʟᴇᴅ ᴛᴏ sᴇɴᴅ ʀᴇᴘᴏʀᴛ\n╰━━━━━━━━━━━━━━━┈⊷',
          { 
      parse_mode: 'Markdown',
      reply_markup: {
        inline_keyboard: [
          [{ text: '🗨 ᴄʜᴀɴɴᴇʟ' , url: SOCIAL_LINKS.channel1 }]
          ]
          }
        });
  }
}));
// /cleansession command (admin only) - Clean up invalid sessions
bot.onText(/\/clean$/, async (msg) => {
  const chatId = msg.chat.id;
  const userId = msg.from.id.toString();
  
  if (!adminIDs.includes(userId)) {
    return bot.sendMessage(chatId, 'This command is restricted to owner only',
          { 
      parse_mode: 'Markdown',
      reply_markup: {
        inline_keyboard: [
          ]
          }
        });
  }
  
  try {
    const pairingPath = path.join(__dirname, 'nexstore', 'pairing');
    
    if (!(await exists(pairingPath))) {
      return bot.sendMessage(chatId, '╭━━〔 ɴᴏ sᴇssɪᴏɴs 〕━━┈⊷\n┃◈ ɴᴏ sᴇssɪᴏɴs ᴛᴏ ᴄʟᴇᴀɴ\n╰━━━━━━━━━━━━━━━┈⊷',
            { 
      parse_mode: 'Markdown',
      reply_markup: {
        inline_keyboard: [
          ]
          }
          });
    }

    const entries = await fs.readdir(pairingPath, { withFileTypes: true });
    let cleaned = 0;
    let kept = 0;

    for (const entry of entries) {
      if (!entry.isDirectory() || entry.name === 'pairing.json') continue;
      
      const sessionPath = path.join(pairingPath, entry.name);
      const credsPath = path.join(sessionPath, 'creds.json');
      
      // Check if session is valid
      let isValid = false;
      if (await exists(credsPath)) {
        try {
          const creds = JSON.parse(await fs.readFile(credsPath, 'utf8'));
          isValid = !!(creds.me && creds.me.id && creds.registered);
        } catch (e) {
          isValid = false;
        }
      }
      
      if (!isValid) {
        await fs.rm(sessionPath, { recursive: true, force: true });
        console.log(`🗑️ Cleaned invalid session: ${entry.name}`);
        cleaned++;
      } else {
        kept++;
      }
    }

    bot.sendMessage(
      chatId, 
      `⚄︎═══════════════════⚄︎\n`+
      `┃  ᴄʟᴇᴀɴ ᴜᴘ ᴄᴏᴍᴘʟᴇᴛᴇ\n`+
      `┃  ᴄʟᴇᴀɴᴇᴅ: ${cleaned}\n`+
      `┃ ᴋᴇᴘᴛ: ${kept}\n`+
      `⚄︎═══════════════════⚄︎`,
            { 
      parse_mode: 'Markdown',
      reply_markup: {
        inline_keyboard: [
          ]
          }
                });
  } catch (err) {
    console.error('cleansession error:', err);
    bot.sendMessage(chatId, '╭━━〔 ᴇʀʀᴏʀ 〕━━┈⊷\n┃◈ ᴄʟᴇᴀɴᴜᴘ ғᴀɪʟᴇᴅ\n╰━━━━━━━━━━━━━━━┈⊷');
  }
});
// /broadcast with message
bot.onText(/\/cast (.+)/, async (msg, match) => {
  const chatId = msg.chat.id;
  const userId = msg.from.id.toString();
  const message = match[1].trim();

  if (!adminIDs.includes(userId)) {
    return bot.sendMessage(chatId, 'Only owner can use this command');
  }

  if (!message) {
    return bot.sendMessage(chatId, '╭━━〔 ᴇʀʀᴏʀ 〕━━┈⊷\n┃◈ ᴘʟᴇᴀsᴇ ᴘʀᴏᴠɪᴅᴇ ᴀ ᴍᴇssᴀɢᴇ\n╰━━━━━━━━━━━━━━━┈⊷');
  }

  const totalUsers = userIDs.size;
  
  if (totalUsers === 0) {
    return bot.sendMessage(chatId, '╭━━〔 ɴᴏ ᴜsᴇʀs 〕━━┈⊷\n┃◈ ɴᴏ ᴜsᴇʀs ᴛᴏ ʙʀᴏᴀᴅᴄᴀsᴛ ᴛᴏ\n╰━━━━━━━━━━━━━━━┈⊷');
  }

  // Send initial status
  const statusMsg = await bot.sendMessage(
    chatId,
    '╭━━〔 ʙʀᴏᴀᴅᴄᴀsᴛɪɴɢ 〕━━┈⊷\n' +
    '┃◈ sᴛᴀʀᴛɪɴɢ ʙʀᴏᴀᴅᴄᴀsᴛ...\n' +
    `┃◈ ᴛᴏᴛᴀʟ ᴜsᴇʀs: ${totalUsers}\n` +
    '┃◈ sᴇɴᴛ: 0\n' +
    '┃◈ ғᴀɪʟᴇᴅ: 0\n' +
    '╰━━━━━━━━━━━━━━━┈⊷'
  );

  let sent = 0;
  let failed = 0;
  const users = [...userIDs];

  // Broadcast message
  for (let i = 0; i < users.length; i++) {
    try {
      await bot.sendMessage(
        users[i],
        `⚄︎═══════════════════⚄︎\n┃ ɢʜᴏꜱᴛꜱʜᴇʟʟ ᴍᴅ ᴠ1 ʙʀᴏᴀᴅᴄᴀsᴛ:\n┃ ${message}\n┃ \n⚄︎═══════════════════⚄︎`,
        {
          reply_markup: {
            inline_keyboard: [
            ]
          }
        }
      );
      sent++;
      
      // Update status every 10 messages
      if (i % 10 === 0 || i === users.length - 1) {
        try {
          await bot.editMessageText(
            '╭━━〔 ʙʀᴏᴀᴅᴄᴀsᴛɪɴɢ 〕━━┈⊷\n' +
            '┃◈ ɪɴ ᴘʀᴏɢʀᴇss...\n' +
            `┃◈ ᴛᴏᴛᴀʟ ᴜsᴇʀs: ${totalUsers}\n` +
            `┃◈ sᴇɴᴛ: ${sent}\n` +
            `┃◈ ғᴀɪʟᴇᴅ: ${failed}\n` +
            `┃◈ ᴘʀᴏɢʀᴇss: ${Math.round((i + 1) / users.length * 100)}%\n` +
            '╰━━━━━━━━━━━━━━━┈⊷',
            {
              chat_id: chatId,
              message_id: statusMsg.message_id
            }
          );
        } catch (e) {
          // Ignore edit errors
        }
      }
      
      // Delay to avoid rate limits
      await sleep(100);
      
    } catch (error) {
      failed++;
      console.log(`Failed to send to ${users[i]}: ${error.message}`);
      
      // Remove blocked users
      if (error.response && error.response.body && error.response.body.error_code === 403) {
        userIDs.delete(users[i]);
        await saveUserIDs();
      }
    }
  }

  // Final status
  await bot.editMessageText(
    '╭━━〔 ʙʀᴏᴀᴅᴄᴀsᴛ ᴄᴏᴍᴘʟᴇᴛᴇᴅ 〕━━┈⊷\n' +
    `┃◈ ᴛᴏᴛᴀʟ ᴜsᴇʀs: ${totalUsers}\n` +
    `┃◈ sᴜᴄᴄᴇssғᴜʟ: ${sent}\n` +
    `┃◈ ғᴀɪʟᴇᴅ: ${failed}\n` +
    `┃◈ sᴜᴄᴄᴇss ʀᴀᴛᴇ: ${Math.round(sent / totalUsers * 100)}%\n` +
    '╰━━━━━━━━━━━━━━━┈⊷',
    {
      chat_id: chatId,
      message_id: statusMsg.message_id
    }
  );

  console.log(chalk.green(`✅ Broadcast completed: ${sent}/${totalUsers} sent, ${failed} failed`));
});

// (Old "unrecognized command" catch-all + Support/Channel fallback removed —
// it used a hardcoded command whitelist that didn't know about the newer
// /pair, /delpair, /freemode, /paidmode, /addprem, /addresell etc. commands,
// so it kept firing "❌ Unknown command" alongside the real, correct reply.
// Unmatched text is now simply ignored instead of showing a Support menu.)

// Handle text messages for admin replies
bot.on('message', async (msg) => {
  const chatId = msg.chat.id;
  const userId = msg.from.id.toString();
  
  // Check if this is an admin replying to a user
  if (adminIDs.includes(userId) && msg.reply_to_message) {
    const replyToText = msg.reply_to_message.text;
    
    // Check if the replied message is a report
    if (replyToText && replyToText.includes('ɴᴇᴡ ʀᴇᴘᴏʀᴛ')) {
      // Extract user ID from the report
      const userIdMatch = replyToText.match(/ᴜsᴇʀ ɪᴅ: (\d+)/);
      
      if (userIdMatch && userIdMatch[1]) {
        const targetUserId = userIdMatch[1];
        const adminReply = msg.text;
        
        try {
          // Send admin's reply to the user
          await bot.sendMessage(
            targetUserId,
            `ᴀᴅᴍɪɴ ʀᴇᴘʟʏ\n\n${adminReply}\n\n`,
            {
              reply_markup: {
                inline_keyboard: [
                  [{ text: '👨‍💻 ᴏᴡɴᴇʀ ', url: SOCIAL_LINKS.developer }]
                ]
              }
            }
          );
          
          // Confirm to admin
          bot.sendMessage(chatId, '╭━━〔 sᴇɴᴛ 〕━━┈⊷\n┃◈ ʀᴇᴘʟʏ sᴇɴᴛ ᴛᴏ ᴜsᴇʀ\n╰━━━━━━━━━━━━━━━┈⊷');
          
          console.log(chalk.green(`📬 Admin ${userId} replied to user ${targetUserId}`));
        } catch (error) {
          console.error('Error sending admin reply:', error);
          bot.sendMessage(chatId, '╭━━〔 ᴇʀʀᴏʀ 〕━━┈⊷\n┃◈ ғᴀɪʟᴇᴅ ᴛᴏ sᴇɴᴅ ʀᴇᴘʟʏ\n╰━━━━━━━━━━━━━━━┈⊷');
        }
      }
    }
  }
});

// Enhanced Callback handler
bot.on('callback_query', async (callbackQuery) => {
  const msg = callbackQuery.message;
  const data = callbackQuery.data;
  const userId = callbackQuery.from.id;
  const firstName = callbackQuery.from.first_name || 'User';
  const chatId = msg.chat.id;

  // Track user
  await trackUser(userId);

  // ❌ Blocked users can't tap any button either
  if (isBlocked(userId) && !adminIDs.includes(userId.toString())) {
    await bot.answerCallbackQuery(callbackQuery.id, { text: '🚫 You have been blocked from using this bot.', show_alert: true });
    return;
  }

  // ── WhatsApp join confirm — links now open directly (url buttons), this
  // single button just marks all 3 as joined so VERIFY can pass. ──
  if (data === 'join_wa_confirm') {
    await markClicked(userId, 'main');
    await markClicked(userId, 'backup');
    await markClicked(userId, 'group');
    await bot.answerCallbackQuery(callbackQuery.id, { text: '✅ Marked! Now tap VERIFY.' });

    try {
      await bot.editMessageReplyMarkup(buildGateKeyboard(userId).reply_markup, {
        chat_id: chatId,
        message_id: msg.message_id
      });
    } catch (e) { /* message may not be editable (e.g. text fallback) — ignore */ }
    return;
  }

  // ── ✅ VERIFY button — checks all 3 WhatsApp clicks + real Telegram membership ──
  if (data === 'verify_all') {
    await bot.answerCallbackQuery(callbackQuery.id, { text: '🔍 Checking...' });

    const waDone = hasClickedAllWA(userId);
    const tg = await checkTelegramJoin(userId);

    if (waDone && tg.both) {
      await bot.sendMessage(chatId, '✅ *Verification successful! Unlocking menu...*', { parse_mode: 'Markdown' });
      return sendMainMenu(chatId, firstName, userId);
    }

    // Build a clear "what's missing" message
    const missing = [];
    if (!clickedUsers[userId.toString()]?.main) missing.push('📢 WhatsApp Main Channel');
    if (!clickedUsers[userId.toString()]?.backup) missing.push('📢 WhatsApp Backup Channel');
    if (!clickedUsers[userId.toString()]?.group) missing.push('👥 WhatsApp Group');
    if (!tg.inChannel) missing.push('📡 Telegram Channel');
    if (!tg.inGroup) missing.push('👥 Telegram Group');

    await bot.sendMessage(chatId,
      `🔒 *Not Verified Yet!*\n\nYou still need to join:\n${missing.map(m => `• ${m}`).join('\n')}\n\nJoin them, then tap *✅ VERIFY* again.`,
      { parse_mode: 'Markdown' }
    );
    return;
  }
  // ─────────────────────────────────────────────────────────────

  if (data === 'how_to_pair') {
    await bot.answerCallbackQuery(callbackQuery.id);
    const joinedAll = adminIDs.includes(userId.toString()) || await isFullyVerified(userId);
    if (!joinedAll) {
      await bot.sendMessage(chatId,
`❌ *You have not completed verification yet!*

Please join all 5 below, then tap *✅ VERIFY*:
1. 📢 WhatsApp Main Channel
2. 📢 WhatsApp Backup Channel
3. 👥 WhatsApp Group
4. 📡 Telegram Channel
5. 👥 Telegram Group

Then come back and try /pair`,
        { parse_mode: 'Markdown' }
      );
    } else {
      await bot.sendMessage(chatId,
`✅ *Verified! Full access granted.*

Now send your WhatsApp number:
\`/pair 2348108324742\`

Example: \`/pair 2348108324742\``,
        { parse_mode: 'Markdown' }
      );
    }
    return;
  }

  if (data === 'misc_menu') {
    await bot.answerCallbackQuery(callbackQuery.id);
    return sendMiscMenu(chatId, userId, msg);
  }

  if (data === 'start_bot') {
    await bot.answerCallbackQuery(callbackQuery.id);
    return sendMainMenu(chatId, firstName, userId, msg);
  } else if (data.startsWith('reply_')) {
    // Admin wants to reply to a user report
    const targetUserId = data.replace('reply_', '');
    
    await bot.answerCallbackQuery(callbackQuery.id, { 
      text: 'ʀᴇᴘʟʏ ᴛᴏ ᴛʜᴇ ʀᴇᴘᴏʀᴛ ᴍᴇssᴀɢᴇ', 
      show_alert: true 
    });
    
    // Send instruction to admin
    await bot.sendMessage(
      chatId,
      `╭━━〔 ʀᴇᴘʟʏ ᴍᴏᴅᴇ 〕━━┈⊷\n` +
      `┃◈ ʀᴇᴘʟʏ ᴛᴏ ᴛʜᴇ ʀᴇᴘᴏʀᴛ ᴍᴇssᴀɢᴇ\n` +
      `┃◈ ᴀʙᴏᴠᴇ ᴛᴏ sᴇɴᴅ ʏᴏᴜʀ\n` +
      `┃◈ ʀᴇsᴘᴏɴsᴇ ᴛᴏ ᴛʜᴇ ᴜsᴇʀ\n` +
      `╰━━━━━━━━━━━━━━━┈⊷`,
      {
        reply_to_message_id: msg.message_id
      }
    );
  } else if (data === 'help_msg') {
    await bot.answerCallbackQuery(callbackQuery.id);
    
    const caption = `
╔══════════════════════════╗
║  ℹ️ *GhostShellMD V1 HELP* ℹ️  ║
╚══════════════════════════╝

╔══════════════════════════╗
║    ⚙️ ALL COMMANDS       ║
╠══════════════════════════╣
║
║ 🔗 /pair <number>
║   └ Connect WhatsApp
║
║ ❌ /delpair <number>
║   └ Remove Pairing
║
║ 📢 /report
║   └ Report a problem to admin
║
║ ℹ️ /help
║   └ View this menu
║
╚══════════════════════════╝

╔══════════════════════════╗
║    📢 CHANNELS & GROUP   ║
╠══════════════════════════╣
║ 📲 WA Main Channel:
║ https://whatsapp.com/channel/0029VbDb8rj2ER6gbPAYh90B
║
║ 📲 WA Backup Channel:
║ https://whatsapp.com/channel/0029VbDLBvT89innFHdNZe0s
║
║ 👥 WA Group:
║ https://chat.whatsapp.com/CWMrXsL9bYLC88ugmCu7bP?s=cl&p=a&ilr=4
╚══════════════════════════╝

💎 *GhostShellMD V1* 💎`;

const keyboard = {
    reply_markup: {
      inline_keyboard: [
        [{ text: '📢 ᴡᴀ ᴄʜᴀɴɴᴇʟ (ᴍᴀɪɴ)', url: 'https://whatsapp.com/channel/0029VbDb8rj2ER6gbPAYh90B' }],
        [{ text: '📢 ᴡᴀ ᴄʜᴀɴɴᴇʟ (ʙᴀᴄᴋᴜᴘ)', url: 'https://whatsapp.com/channel/0029VbDLBvT89innFHdNZe0s' }],
        [{ text: '👥 ᴡᴀ ɢʀᴏᴜᴘ', url: 'https://chat.whatsapp.com/CWMrXsL9bYLC88ugmCu7bP?s=cl&p=a&ilr=4' }],
        [
          { text: '📡 ᴛɢ ᴄʜᴀɴɴᴇʟ', url: SOCIAL_LINKS.channel1 },
          { text: '💬 ᴛɢ ɢʀᴏᴜᴘ', url: SOCIAL_LINKS.group1 }
        ],
        [{ text: '🔙 ʙᴀᴄᴋ ᴛᴏ ᴍᴇɴᴜ', callback_data: 'start_bot' }]
      ]
    }
  };
    {
      await bot.sendMessage(chatId, caption, { parse_mode: 'Markdown', ...keyboard });
    }

}
  
});

// Required groups and channels for force-join (add your group/channel IDs here)
const REQUIRED_GROUPS = [];   // e.g. ['-1001234567890']
const REQUIRED_CHANNELS = []; // e.g. ['@yourchannel']

// Initialize and start
(async () => {
  await loadAdminIDs();
  await loadUserIDs();
  await loadClickedUsers();
  await loadBlockedIDs();
  await setBotProfilePhoto();
  //startAutoLoadLoop(); // Uncomment if you want auto-load
  
  const restartCount = parseInt(process.env.RESTART_COUNT || '0', 10);
  console.log(`♻️ restart #${restartCount + 1}`);
  process.env.RESTART_COUNT = String(restartCount + 1);

  console.log(chalk.magenta('🤖 bot is running...'));
  console.log(chalk.blue(`📢 required groups: ${REQUIRED_GROUPS.join(', ') || 'none'}`));
  console.log(chalk.red(`📢 required channels: ${REQUIRED_CHANNELS.join(', ') || 'none'}`));
  console.log('🔗 social links updated:');
  console.log(chalk.green(` 💬 wa channel: ${SOCIAL_LINKS.whatsapp}`));
  console.log(`📢 telegram channels: ${SOCIAL_LINKS.telegram_channels.join(', ')}`);
  console.log('🔗 social links updated:');
  console.log(chalk.cyan(` 👥 telegram group: ${SOCIAL_LINKS.telegram_group}`));
  console.log(chalk.yellow(`   👨‍💻 developer: ${SOCIAL_LINKS.developer}`));
  console.log('');
  console.log(chalk.green('✅ Membership checking: ENABLED'));
  console.log(chalk.green('✅ Report system: ENABLED'));
  console.log(chalk.yellow('⚠️  Make sure bot is admin in group and channels!'));
})();

// Shutdown handlers
process.once('SIGINT', () => gracefulShutdown('SIGINT'));
process.once('SIGTERM', () => gracefulShutdown('SIGTERM'));
process.on('message', (msg) => {
  if (msg === 'shutdown') gracefulShutdown('PM2_SHUTDOWN');
});
