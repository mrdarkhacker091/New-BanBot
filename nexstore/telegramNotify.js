// ═══════════════════════════════════════════════════════════
// 📡 Telegram Log-Group Notifier  — GhostShell
// ───────────────────────────────────────────────────────────
// Sends connect / disconnect / pair-attempt alerts to a Telegram
// group (LOG_GROUP_ID) AND directly to the user who requested
// the pairing (telegramChatId stored in rentbotTracker).
// ═══════════════════════════════════════════════════════════

const axios = require('axios');
const fs = require('fs');
const path = require('path');
const { BOT_TOKEN } = require('./token');

const configPath = path.join(__dirname, 'logGroup.json');

function getLogGroupId() {
    try {
        const raw = fs.readFileSync(configPath, 'utf-8');
        const data = JSON.parse(raw);
        return data.groupId || null;
    } catch (e) {
        return null;
    }
}

function setLogGroupId(groupId) {
    fs.writeFileSync(configPath, JSON.stringify({ groupId: String(groupId) }, null, 2));
}

function formatTime() {
    return new Date().toLocaleString('en-GB', {
        day: '2-digit', month: 'short', year: 'numeric',
        hour: '2-digit', minute: '2-digit', hour12: true
    });
}

async function sendToLogGroup(text) {
    const groupId = getLogGroupId();
    if (!groupId) return;
    try {
        await axios.post(`https://api.telegram.org/bot${BOT_TOKEN}/sendMessage`, {
            chat_id: groupId,
            text,
            parse_mode: 'HTML'
        });
    } catch (e) {
        console.log('⚠️ telegramNotify: failed to send log message:', e.message);
    }
}

// ── Send directly to any Telegram chat (e.g. the user who requested pair) ──
async function notifyTelegramUser(chatId, text) {
    if (!chatId) return;
    try {
        await axios.post(`https://api.telegram.org/bot${BOT_TOKEN}/sendMessage`, {
            chat_id: chatId,
            text,
            parse_mode: 'HTML'
        });
    } catch (e) {
        console.log('⚠️ telegramNotify: failed to DM user:', e.message);
    }
}

// ── Public event notifiers ──────────────────────────────────

async function notifyConnected(number, ownerLabel = 'Unknown') {
    const text =
`╔══════════════════════╗
   ✅ <b>WHATSAPP CONNECTED</b>
╚══════════════════════╝

➤ <b>Number</b>   : <code>+${number}</code>
➤ <b>Status</b>   : 🟢 Online
➤ <b>Linked By</b>: ${ownerLabel}
➤ <b>Time</b>     : ${formatTime()}

────────────────────────
👻 <b>GhostShell</b>`;
    await sendToLogGroup(text);
}

async function notifyDisconnected(number, reasonLabel = 'Logged Out') {
    const text =
`╔══════════════════════╗
   ❌ <b>WHATSAPP DISCONNECTED</b>
╚══════════════════════╝

➤ <b>Number</b>   : <code>+${number}</code>
➤ <b>Status</b>   : 🔴 Offline
➤ <b>Reason</b>   : ${reasonLabel}
➤ <b>Time</b>     : ${formatTime()}

────────────────────────
👻 <b>GhostShell</b>`;
    await sendToLogGroup(text);
}

async function notifyPairAttempt(number, requestedByLabel, source = 'Telegram') {
    const text =
`╔══════════════════════╗
   🔗 <b>PAIRING REQUESTED</b>
╚══════════════════════╝

➤ <b>Target Number</b> : <code>+${number}</code>
➤ <b>Requested By</b>  : ${requestedByLabel}
➤ <b>Source</b>        : ${source}
➤ <b>Time</b>          : ${formatTime()}

────────────────────────
👻 <b>GhostShell</b>`;
    await sendToLogGroup(text);
}

module.exports = {
    getLogGroupId,
    setLogGroupId,
    sendToLogGroup,
    notifyTelegramUser,
    notifyConnected,
    notifyDisconnected,
    notifyPairAttempt
};
