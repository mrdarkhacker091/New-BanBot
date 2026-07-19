// ============================================================
//  allfunc/autoai.js
//  .autoai on/off feature
//  Jab owner offline/busy ho aur autoai ON ho, to bot ka
//  "helper" persona DM (private chat) messages ka real,
//  natural Roman Urdu mein jawab deta hai using Gemini API.
// ============================================================

const fs = require('fs');
const path = require('path');
const axios = require('axios');

const STATE_FILE = path.join(__dirname, '..', 'nexstore', 'autoaiState.json');

// ✅ DEFAULT HELPER PERSONA NAME — agar user .autoai on [naam] na de to ye use hoga
const DEFAULT_HELPER_NAME = "Helper";

const GEMINI_MODEL = "gemini-2.0-flash";
const GEMINI_URL = `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent`;

// ----------------------------------------------------
//  Per-session state (restart-safe, file based)
//  Structure: { "923xxxxxxxxx": { on: true/false, name: "Sultan" }, ... }
// ----------------------------------------------------
function loadState() {
    try {
        if (!fs.existsSync(STATE_FILE)) {
            fs.mkdirSync(path.dirname(STATE_FILE), { recursive: true });
            fs.writeFileSync(STATE_FILE, JSON.stringify({}, null, 2));
            return {};
        }
        return JSON.parse(fs.readFileSync(STATE_FILE, 'utf-8'));
    } catch (e) {
        console.error('autoai loadState error:', e.message);
        return {};
    }
}

function saveState(state) {
    try {
        fs.writeFileSync(STATE_FILE, JSON.stringify(state, null, 2));
    } catch (e) {
        console.error('autoai saveState error:', e.message);
    }
}

function isAutoAiOn(sessionId) {
    const state = loadState();
    return !!(state[sessionId] && state[sessionId].on);
}

function getHelperName(sessionId) {
    const state = loadState();
    return (state[sessionId] && state[sessionId].name) || DEFAULT_HELPER_NAME;
}

// value: true/false, name: optional custom naam (sirf on karte waqt set hota hai)
function setAutoAi(sessionId, value, name = null) {
    const state = loadState();
    if (!state[sessionId]) state[sessionId] = { on: false, name: DEFAULT_HELPER_NAME };
    state[sessionId].on = value;
    if (name) state[sessionId].name = name;
    saveState(state);
}

// ----------------------------------------------------
//  Simple per-chat conversation memory (in-memory, short)
//  Taake AI thoda context yaad rakhe (last few messages)
// ----------------------------------------------------
if (!global._bkAutoAiHistory) global._bkAutoAiHistory = new Map();
const historyStore = global._bkAutoAiHistory;

function getHistory(key) {
    if (!historyStore.has(key)) historyStore.set(key, []);
    return historyStore.get(key);
}

function pushHistory(key, role, text) {
    const hist = getHistory(key);
    hist.push({ role, text });
    // sirf last 10 messages yaad rakho (memory bounded)
    if (hist.length > 10) hist.shift();
}

// ----------------------------------------------------
//  🛡️ LOOP GUARD — asal bug fix
//  Problem: agar jis contact ko autoai reply bhejta hai, uske apne
//  taraf bhi koi auto-reply/bot chal raha ho, to dono ek dusre ko
//  reply karte reh jaate hain — infinite loop, ghanton messages
//  jaate rehte hain ("aapki taraf se messages barh rahe hain").
//
//  Fix: (1) per-chat cooldown — ek hi chat ko 30 sec se pehle dobara
//  reply nahi jayega. (2) agar ek chat ko thodi der (10 min) mein
//  bohat zyada (5+) auto-replies chale jayein, to us chat ke liye
//  autoai khud-b-khud MUTE ho jata hai (1 ghante ke liye) — taake
//  loop apne aap ruk jaye, bina bot ko manually band kiye.
// ----------------------------------------------------
if (!global._bkAutoAiLoopGuard) global._bkAutoAiLoopGuard = new Map();
const loopGuard = global._bkAutoAiLoopGuard;

const COOLDOWN_MS = 30 * 1000;           // kam se kam 30 sec gap har reply ke darmiyan
const LOOP_WINDOW_MS = 10 * 60 * 1000;   // 10 minute ki window
const LOOP_LIMIT = 5;                    // is window mein max 5 auto-replies per contact
const MUTE_MS = 60 * 60 * 1000;          // loop pakde jaane par 1 ghanta mute

function canAutoReply(key) {
    const now = Date.now();
    let g = loopGuard.get(key);
    if (!g) {
        g = { lastReplyAt: 0, windowStart: now, count: 0, mutedUntil: 0 };
        loopGuard.set(key, g);
    }

    // Muted hai to bilkul reply nahi
    if (g.mutedUntil && now < g.mutedUntil) return false;
    if (g.mutedUntil && now >= g.mutedUntil) {
        // mute khatam, fresh window shuru
        g.mutedUntil = 0;
        g.windowStart = now;
        g.count = 0;
    }

    // Cooldown check — bohat jaldi jaldi reply na ho
    if (now - g.lastReplyAt < COOLDOWN_MS) return false;

    // Window reset
    if (now - g.windowStart > LOOP_WINDOW_MS) {
        g.windowStart = now;
        g.count = 0;
    }

    // Loop detect — is window mein already limit cross ho chuki
    if (g.count >= LOOP_LIMIT) {
        g.mutedUntil = now + MUTE_MS;
        console.warn(`⚠️ autoai loop-guard: "${key}" par bohat zyada auto-replies detect hui — 1 ghante ke liye mute kar diya (possible auto-reply loop with another bot).`);
        return false;
    }

    return true;
}

function recordAutoReply(key) {
    const now = Date.now();
    const g = loopGuard.get(key) || { lastReplyAt: 0, windowStart: now, count: 0, mutedUntil: 0 };
    g.lastReplyAt = now;
    g.count += 1;
    loopGuard.set(key, g);
}

// ----------------------------------------------------
//  Gemini API call
// ----------------------------------------------------
async function askGemini(userMessage, historyKey, helperName = DEFAULT_HELPER_NAME) {
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) {
        console.error('autoai: GEMINI_API_KEY missing in .env');
        return null;
    }

    const history = getHistory(historyKey);
    const historyText = history.map(h => `${h.role === 'user' ? 'User' : helperName}: ${h.text}`).join('\n');

    const systemPrompt = `Tum ${helperName} ho — Malik (bot owner) ke funny aur masti wale helper/assistant ho WhatsApp par.

Rules jo tumhe hamesha follow karni hain:
- Malik abhi offline/busy hai, isliye tum uski jagah baat kar rahe ho.
- Agar koi pooche "Malik kahan hai" / "owner kahan hai" / "on ho jao" / "reply nahi de rahe" — to bolo ke Malik abhi offline/busy hai aur tum uske helper ho, jaise hi Malik free hoga khud reply karega.
- Tumhara tone hamesha FUNNY, masti wala, halki phulki comedy ke sath ho — bilkul jaise koi zinda, mazedaar dost baat karta hai.
- Hamesha Roman Urdu (Urdu likhi English letters mein) mein baat karo, jaise log WhatsApp par normally type karte hain. Kabhi formal/robotic na lago.
- Reply chhota aur natural rakho — jaise real insaan WhatsApp pe type karta hai, lambi essay nahi.
- Kabhi mat bolo ke tum AI ho ya koi bot/program ho. Tum sirf "Malik ka helper" ho — bas itna.
- Agar koi greeting kare (assalamualaikum, hi, hello) to garmjoshi se aur masti se jawab do.
- Agar koi ajeeb/inappropriate baat kare, to halke se mazaq mein taal do, gussa mat dikhao.

Pichli baat-cheet (agar hai):
${historyText || "(koi pichli baat nahi)"}

Naya message jo abhi aaya hai: "${userMessage}"

Sirf apna reply likho, kuch aur mat likho (no labels, no quotes, no "Bablu:" prefix).`;

    try {
        const response = await axios.post(
            `${GEMINI_URL}?key=${apiKey}`,
            {
                contents: [
                    {
                        role: "user",
                        parts: [{ text: systemPrompt }]
                    }
                ],
                generationConfig: {
                    temperature: 0.9,
                    maxOutputTokens: 300
                }
            },
            { headers: { 'Content-Type': 'application/json' }, timeout: 20000 }
        );

        const reply = response.data?.candidates?.[0]?.content?.parts?.[0]?.text;
        if (!reply) return null;

        pushHistory(historyKey, 'user', userMessage);
        pushHistory(historyKey, 'model', reply.trim());

        return reply.trim();
    } catch (e) {
        console.error('autoai Gemini error:', e.response?.data || e.message);
        return null;
    }
}

module.exports = {
    DEFAULT_HELPER_NAME,
    isAutoAiOn,
    getHelperName,
    setAutoAi,
    askGemini,
    canAutoReply,
    recordAutoReply
};
