// ============================================================
// Premium / Reseller / Free-Paid Mode system for GhostShell MD V1
// Controls who is authorized to run /pair (pairing) once the
// bot owner switches the bot into "paid" mode.
// ============================================================
const fs = require('fs').promises;
const path = require('path');

const PREMIUM_FILE = path.join(__dirname, 'telePremium.json');
const RESELLER_FILE = path.join(__dirname, 'teleReseller.json');
const MODE_FILE = path.join(__dirname, 'botMode.json');

const exists = async (p) => {
  try { await fs.access(p); return true; } catch { return false; }
};

const readJson = async (file, fallback) => {
  try {
    if (!(await exists(file))) {
      await fs.writeFile(file, JSON.stringify(fallback, null, 2));
      return fallback;
    }
    const raw = await fs.readFile(file, 'utf8');
    return JSON.parse(raw);
  } catch (e) {
    return fallback;
  }
};

const writeJson = async (file, data) => {
  await fs.writeFile(file, JSON.stringify(data, null, 2));
};

// Parses "1d" / "30d" / "7" into a number of days (defaults to 30 if invalid)
function parseDays(input) {
  if (!input) return null;
  const match = String(input).trim().match(/^(\d+)\s*d?$/i);
  if (!match) return null;
  const days = parseInt(match[1], 10);
  if (!Number.isFinite(days) || days <= 0) return null;
  return days;
}

function formatDate(ts) {
  return new Date(ts).toLocaleString('en-GB', {
    day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: true
  });
}

// ------------------- PREMIUM -------------------
async function getPremiumList() {
  return readJson(PREMIUM_FILE, {});
}

async function addPremium(id, daysInput) {
  const days = parseDays(daysInput);
  if (!days) return { ok: false, reason: 'invalid_duration' };

  const list = await getPremiumList();
  const now = Date.now();
  const expiresAt = now + days * 24 * 60 * 60 * 1000;
  list[String(id)] = { addedAt: now, expiresAt, days };
  await writeJson(PREMIUM_FILE, list);
  return { ok: true, expiresAt, days };
}

async function delPremium(id) {
  const list = await getPremiumList();
  if (!list[String(id)]) return { ok: false, reason: 'not_found' };
  delete list[String(id)];
  await writeJson(PREMIUM_FILE, list);
  return { ok: true };
}

async function isPremiumActive(id) {
  const list = await getPremiumList();
  const entry = list[String(id)];
  if (!entry) return false;
  if (Date.now() > entry.expiresAt) {
    // expired — clean it up
    delete list[String(id)];
    await writeJson(PREMIUM_FILE, list);
    return false;
  }
  return true;
}

async function getPremiumInfo(id) {
  const list = await getPremiumList();
  return list[String(id)] || null;
}

// ------------------- RESELLER / ADMIN (addadmine) -------------------
async function getResellerList() {
  return readJson(RESELLER_FILE, {});
}

async function addReseller(id, daysInput) {
  const days = parseDays(daysInput);
  if (!days) return { ok: false, reason: 'invalid_duration' };

  const list = await getResellerList();
  const now = Date.now();
  const expiresAt = now + days * 24 * 60 * 60 * 1000;
  list[String(id)] = { addedAt: now, expiresAt, days };
  await writeJson(RESELLER_FILE, list);
  return { ok: true, expiresAt, days };
}

async function delReseller(id) {
  const list = await getResellerList();
  if (!list[String(id)]) return { ok: false, reason: 'not_found' };
  delete list[String(id)];
  await writeJson(RESELLER_FILE, list);
  return { ok: true };
}

async function isResellerActive(id) {
  const list = await getResellerList();
  const entry = list[String(id)];
  if (!entry) return false;
  if (Date.now() > entry.expiresAt) {
    delete list[String(id)];
    await writeJson(RESELLER_FILE, list);
    return false;
  }
  return true;
}

// ------------------- BOT MODE (free / paid) -------------------
async function getBotMode() {
  const data = await readJson(MODE_FILE, { mode: 'free' });
  return data.mode === 'paid' ? 'paid' : 'free';
}

async function setBotMode(mode) {
  await writeJson(MODE_FILE, { mode: mode === 'paid' ? 'paid' : 'free', updatedAt: Date.now() });
}

// ------------------- AUTHORIZATION CHECK -------------------
// adminIDs = the Telegram bot-owner list (nexstore/admin.json), always authorized.
async function isAuthorizedToPair(telegramId, adminIDs = []) {
  const idStr = String(telegramId);
  if (adminIDs.includes(idStr)) return true;

  const mode = await getBotMode();
  if (mode === 'free') return true; // everyone allowed while bot is in free mode

  // paid mode — only premium or reseller/admin users allowed
  const [premium, reseller] = await Promise.all([
    isPremiumActive(idStr),
    isResellerActive(idStr)
  ]);
  return premium || reseller;
}

module.exports = {
  parseDays,
  formatDate,
  addPremium,
  delPremium,
  isPremiumActive,
  getPremiumInfo,
  getPremiumList,
  addReseller,
  delReseller,
  isResellerActive,
  getResellerList,
  getBotMode,
  setBotMode,
  isAuthorizedToPair
};
