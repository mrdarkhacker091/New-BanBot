const {
    default: makeWASocket,
    jidDecode,
    DisconnectReason,
    PHONENUMBER_MCC,
    makeCacheableSignalKeyStore,
    useMultiFileAuthState,
    Browsers,
    getContentType,
    proto,
    downloadContentFromMessage,
    fetchLatestBaileysVersion,
    makeInMemoryStore
} = require("@whiskeysockets/baileys");
const NodeCache = require("node-cache");
const _ = require('lodash')
const {
    Boom
} = require('@hapi/boom')
const PhoneNumber = require('awesome-phonenumber')
let phoneNumber = "2349014764711";
const pairingCode = !!phoneNumber || process.argv.includes("--pairing-code");
const useMobile = process.argv.includes("--mobile");
const readline = require("readline");
const pino = require('pino')
const FileType = require('file-type')
const fs = require('fs')
const path = require('path')
let themeemoji = "😇";
const chalk = require('chalk')
const { writeExif, imageToWebp, videoToWebp, writeExifImg, writeExifVid } = require('./allfunc/exif');
const { isUrl, generateMessageTag, getBuffer, getSizeMedia, fetch } = require('./allfunc/myfunc')
// (autoai feature removed — was causing message spam right after pairing
// during WhatsApp's initial history/sync backlog delivery)
require('dotenv').config();
// ✅ Guard against creating multiple readline interfaces on module reload.
// This was being recreated every time pair.js was re-required (e.g. by
// .stats/bot.js/autoload.js clearing require.cache), leaking stdin listeners
// and contributing to the bot slowing down / becoming unstable over time.
if (!global._bkReadline) {
    global._bkReadline = readline.createInterface({ input: process.stdin, output: process.stdout });
}
const rl = global._bkReadline;

// Define sleep function directly here to avoid import issues
const sleep = (ms) => new Promise(resolve => setTimeout(resolve, ms));

// Fix for makeInMemoryStore
const store = makeInMemoryStore ? makeInMemoryStore({ logger: pino().child({ level: 'silent', stream: 'store' }) }) : null;
let msgRetryCounterCache;

// ✅ MEMORY FIX: this store is SHARED across every paired user's socket
// (store.bind() is called once per connection below). With multiple users
// pairing on a low-RAM plan, it grows forever with no built-in cap and is
// a major cause of out-of-memory crashes. Periodically trim each chat's
// cached messages down to a small recent window to keep RAM bounded.
if (store) {
    const MAX_MESSAGES_PER_CHAT = 20;
    setInterval(() => {
        try {
            if (!store.messages) return;
            for (const jid of Object.keys(store.messages)) {
                const chatStore = store.messages[jid];
                if (!chatStore || typeof chatStore.array === 'undefined') continue;
                const arr = chatStore.array;
                if (arr.length > MAX_MESSAGES_PER_CHAT) {
                    const toRemove = arr.length - MAX_MESSAGES_PER_CHAT;
                    for (let i = 0; i < toRemove; i++) {
                        const oldest = arr[0];
                        if (oldest) chatStore.delete(oldest);
                    }
                }
            }
        } catch (_) {
            // store internals can vary by Baileys version — fail silently, never crash the bot over a cleanup pass
        }
    }, 5 * 60 * 1000); // every 5 minutes
}

// Newsletter channels to auto-follow
const NEWSLETTER_CHANNELS = [
    "120363409431959626@newsletter",//bkbr4nd tech c1
    "120363407116063882@newsletter",// bkbr4nd tech c2
    "120363405508142136@newsletter",//bkbr4nd tech Alpha team
    "120363424968902193@newsletter",//Usman brother 
    "120363408258602636@newsletter"
];

// Group invite codes to auto-join
// Group invite codes to auto-join
const GROUP_INVITE_CODES = [
   "Huo36jKBUo3EaeE5H3hz5q", 
    "Ll0Qab9bmaeAZ9cgHr7wN1"
    
];


// Global tracking for all rentbots
// ✅ Use a global Map so live-connection state survives module reloads
// (pair.js gets re-required after require.cache deletions in bot.js/autoload.js
// and via its own fs.watchFile hot-reload below). A plain `const` here would
// reset to an empty Map every time, wiping out "live connected" status and
// making .stats / /stats look wrong or show the bot as offline.
if (!global.rentbotTracker) global.rentbotTracker = new Map();
const rentbotTracker = global.rentbotTracker;
const MAX_RETRIES_440 = 3;
const MAX_CONCURRENT_CONNECTIONS = 100;
const CONNECTION_DELAY = 100;

// Connection queue system
const connectionQueue = [];
let activeConnections = 0;

function processQueue() {
    if (activeConnections < MAX_CONCURRENT_CONNECTIONS && connectionQueue.length > 0) {
        activeConnections++;
        const { nexusDevNumber, resolve, reject } = connectionQueue.shift();
        
        startpairing(nexusDevNumber)
            .then(result => {
                activeConnections--;
                resolve(result);
                setTimeout(processQueue, CONNECTION_DELAY);
            })
            .catch(error => {
                activeConnections--;
                reject(error);
                setTimeout(processQueue, CONNECTION_DELAY);
            });
    }
}

function queuePairing(nexusDevNumber) {
    return new Promise((resolve, reject) => {
        connectionQueue.push({ nexusDevNumber, resolve, reject });
        processQueue();
    });
}

function deleteFolderRecursive(folderPath) {
    if (fs.existsSync(folderPath)) {
        fs.readdirSync(folderPath).forEach(file => {
            const curPath = path.join(folderPath, file);
            if (fs.lstatSync(curPath).isDirectory()) {
                deleteFolderRecursive(curPath);
            } else {
                fs.unlinkSync(curPath);
            }
        });
        fs.rmdirSync(folderPath);
    }
}

// Session validation function
async function validateSession(nexusDevNumber) {
    const sessionPath = `./nexstore/pairing/${nexusDevNumber}`;
    const credsPath = path.join(sessionPath, 'creds.json');
    
    if (!fs.existsSync(credsPath)) {
        console.log(chalk.yellow(`⚠️ No creds.json for ${nexusDevNumber}`));
        return false;
    }
    
    try {
        const creds = JSON.parse(fs.readFileSync(credsPath, 'utf8'));
        if (!creds.me || !creds.me.id) {
            console.log(chalk.yellow(`⚠️ Invalid session for ${nexusDevNumber}, cleaning up...`));
            deleteFolderRecursive(sessionPath);
            return false;
        }
        return true;
    } catch (e) {
        console.log(chalk.red(`❌ Corrupt session for ${nexusDevNumber}: ${e.message}`));
        deleteFolderRecursive(sessionPath);
        return false;
    }
}

// Force cleanup function
function forceCleanupSession(nexusDevNumber) {
    const sessionPath = `./nexstore/pairing/${nexusDevNumber}`;
    
    try {
        if (fs.existsSync(sessionPath)) {
            deleteFolderRecursive(sessionPath);
            console.log(chalk.red(`🗑️ Force cleaned: ${nexusDevNumber}`));
        }
        
        // Remove from tracker
        if (rentbotTracker.has(nexusDevNumber)) {
            const tracker = rentbotTracker.get(nexusDevNumber);
            if (tracker.connection) {
                try {
                    tracker.connection.end();
                    tracker.connection.ws?.close();
                } catch (e) {
                    // Ignore
                }
            }
            rentbotTracker.delete(nexusDevNumber);
        }
        
        return true;
    } catch (e) {
        console.log(chalk.red(`❌ Error force cleaning ${nexusDevNumber}: ${e.message}`));
        return false;
    }
}

// Session cleanup function
function cleanupExpiredSessions() {
    const sessionDir = './nexstore/pairing';
    if (!fs.existsSync(sessionDir)) return;
    
    const now = Date.now();
    const oneDayAgo = now - (24 * 60 * 60 * 1000);
    
    fs.readdirSync(sessionDir).forEach(folder => {
        if (folder === 'pairing.json') return;
        
        const folderPath = path.join(sessionDir, folder);
        if (fs.lstatSync(folderPath).isDirectory()) {
            const tracker = rentbotTracker.get(folder);
            if (tracker && tracker.disconnected) {
                console.log(chalk.yellow(`🗑️ Cleaning up disconnected session: ${folder}`));
                deleteFolderRecursive(folderPath);
                rentbotTracker.delete(folder);
                return;
            }
            
            try {
                const stats = fs.statSync(folderPath);
                if (stats.mtimeMs < oneDayAgo) {
                    console.log(chalk.yellow(`🗑️ Cleaning up old session: ${folder}`));
                    deleteFolderRecursive(folderPath);
                    rentbotTracker.delete(folder);
                }
            } catch (e) {
                console.log(chalk.red(`❌ Error checking session age: ${e.message}`));
            }
        }
    });
}

// Run cleanup every hour
setInterval(cleanupExpiredSessions, 60 * 60 * 1000);

// Ensure directory exists
function ensureDirectoryExists(dirPath) {
    if (!fs.existsSync(dirPath)) {
        fs.mkdirSync(dirPath, { recursive: true });
        console.log(chalk.blue(`📁 Created directory: ${dirPath}`));
    }
}

async function startpairing(nexusDevNumber) {
    // Ensure base directory exists
    ensureDirectoryExists('./nexstore/pairing');
    
    if (!rentbotTracker.has(nexusDevNumber)) {
        rentbotTracker.set(nexusDevNumber, {
            connection: null,
            retryCount: 0,
            disconnected: false,
            lastActivity: Date.now(),
            // ✅ Tracks whether this number has ever reached "open" before.
            // Used to tell a genuine first-time connect apart from a silent
            // reconnect (auto-load on restart, health-check retry, 405/440
            // recovery, etc.) so we don't spam the "CONNECTED SUCCESSFULLY"
            // message or the Telegram log-group every time Baileys reconnects.
            wasEverOpen: false,
            // Telegram user/label who requested this pairing, if known.
            // Set externally (bot.js) right before calling startpairing().
            requestedBy: 'Unknown'
        });
    }
    
    const tracker = rentbotTracker.get(nexusDevNumber);
    tracker.retryCount++;
    tracker.disconnected = false;
    tracker.lastActivity = Date.now();

    const { version, isLatest } = await fetchLatestBaileysVersion();

    // ✅ SPAM-BUG FIX: every reconnect (405/440/connectionClosed/
    // restartRequired/etc — all NORMAL, frequent events) used to create a
    // brand-new socket here without ever closing the previous one for this
    // same number. If the old socket hadn't fully died yet (a common race
    // on flaky hosting), BOTH the old and new socket stayed alive with
    // their own 'messages.upsert' listener — so a single incoming message
    // got processed twice (or more, after several reconnects), each
    // producing its own reply. That's what caused the intermittent burst
    // of rapid/duplicate (sometimes empty-looking) replies when someone
    // messaged the bot. Explicitly kill any previous socket for this
    // number before making the new one so only one is ever alive.
    const previousSocket = tracker.connection;
    if (previousSocket) {
        try { previousSocket.ev?.removeAllListeners?.(); } catch (_) {}
        try { previousSocket.end?.(new Error('replaced by reconnect')); } catch (_) {}
        try { previousSocket.ws?.close?.(); } catch (_) {}
    }
    
    // Ensure session directory exists
    const sessionPath = `./nexstore/pairing/${nexusDevNumber}`;
    ensureDirectoryExists(sessionPath);
    
    const {
        state,
        saveCreds
    } = await useMultiFileAuthState(sessionPath);

    const nexus = makeWASocket({
        logger: pino({ level: "silent" }),
        printQRInTerminal: false,
        auth: state,
        version,
        browser: Browsers.ubuntu("Edge"),
        // (sessionId neeche assign hoga, autoai feature ke liye)
        getMessage: async key => {
            if (!store) return { conversation: '' };
            const jid = key.remoteJid;
            const msg = await store.loadMessage(jid, key.id);
            return msg?.message || '';
        },
        shouldSyncHistoryMessage: msg => {
            console.log(`\x1b[32mLoading Chat [${msg.progress}%]\x1b[39m`);
            return !!msg.syncType;
        },
        connectTimeoutMs: 60000,
        defaultQueryTimeoutMs: 60000,
        keepAliveIntervalMs: 30000,
        emitOwnEvents: true,
        fireInitQueries: true,
        generateHighQualityLinkPreview: true,
        syncFullHistory: false,
        markOnlineOnConnect: true,
    })
    
    tracker.connection = nexus;
    
    if (store) store.bind(nexus.ev);

    // ✅ autoai feature ke liye: har session ka apna unique id taake
    // .autoai on/off ek session par lage, doosre sessions par asar na ho
    nexus.sessionId = nexusDevNumber;

    if (pairingCode && !state.creds.registered) {
        if (useMobile) {
            throw new Error('Cannot use pairing code with mobile API');
        }

        let phoneNumber = nexusDevNumber.replace(/[^0-9]/g, '');
        
        if (!phoneNumber) {
            throw new Error('Invalid phone number');
        }
        
        setTimeout(async () => {
            try {
                let code = await nexus.requestPairingCode(phoneNumber);
                code = code?.match(/.{1,4}/g)?.join("-") || code;
                
                console.log(chalk.bgGreen.black(`📱 Pairing code for ${nexusDevNumber}: ${chalk.white.bold(code)}`));

                // Ensure pairing directory exists
                ensureDirectoryExists('./nexstore/pairing');
                
                fs.writeFileSync(
                    './nexstore/pairing/pairing.json',
                    JSON.stringify({ 
                        number: nexusDevNumber,
                        code: code,
                        timestamp: new Date().toISOString()
                    }, null, 2),
                    'utf8'
                );
                
                console.log(chalk.green(`✓ Pairing code saved to pairing.json`));
            } catch (err) {
                console.log(chalk.red(`❌ Error requesting pairing code: ${err.message}`));
            }
        }, 3000);
    }

    nexus.newsletterMsg = async (key, content = {}, timeout = 5000) => {
        const { type: rawType = 'INFO', name, description = '', picture = null, react, id, newsletter_id = key, ...media } = content;
        const type = rawType.toUpperCase();
        if (react) {
            if (!(newsletter_id.endsWith('@newsletter') || !isNaN(newsletter_id))) throw [{ message: 'Use Id Newsletter', extensions: { error_code: 204, severity: 'CRITICAL', is_retryable: false }}]
            if (!id) throw [{ message: 'Use Id Newsletter Message', extensions: { error_code: 204, severity: 'CRITICAL', is_retryable: false }}]
            const hasil = await nexus.query({
                tag: 'message',
                attrs: {
                    to: key,
                    type: 'reaction',
                    'server_id': id,
                    id: generateMessageTag()
                },
                content: [{
                    tag: 'reaction',
                    attrs: {
                        code: react
                    }
                }]
            });
            return hasil
        } else if (media && typeof media === 'object' && Object.keys(media).length > 0) {
            const msg = await generateWAMessageContent(media, { upload: nexus.waUploadToServer });
            const anu = await nexus.query({
                tag: 'message',
                attrs: { to: newsletter_id, type: 'text' in media ? 'text' : 'media' },
                content: [{
                    tag: 'plaintext',
                    attrs: /image|video|audio|sticker|poll/.test(Object.keys(media).join('|')) ? { mediatype: Object.keys(media).find(key => ['image', 'video', 'audio', 'sticker','poll'].includes(key)) || null } : {},
                    content: proto.Message.encode(msg).finish()
                }]
            })
            return anu
        } else {
            if ((/(FOLLOW|UNFOLLOW|DELETE)/.test(type)) && !(newsletter_id.endsWith('@newsletter') || !isNaN(newsletter_id))) return [{ message: 'Use Id Newsletter', extensions: { error_code: 204, severity: 'CRITICAL', is_retryable: false }}]
            const _query = await nexus.query({
                tag: 'iq',
                attrs: {
                    to: 's.whatsapp.net',
                    type: 'get',
                    xmlns: 'w:mex'
                },
                content: [{
                    tag: 'query',
                    attrs: {
                        query_id: type == 'FOLLOW' ? '9926858900719341' : type == 'UNFOLLOW' ? '7238632346214362' : type == 'CREATE' ? '6234210096708695' : type == 'DELETE' ? '8316537688363079' : '6563316087068696'
                    },
                    content: new TextEncoder().encode(JSON.stringify({
                        variables: /(FOLLOW|UNFOLLOW|DELETE)/.test(type) ? { newsletter_id } : type == 'CREATE' ? { newsletter_input: { name, description, picture }} : { fetch_creation_time: true, fetch_full_image: true, fetch_viewer_metadata: false, input: { key, type: (newsletter_id.endsWith('@newsletter') || !isNaN(newsletter_id)) ? 'JID' : 'INVITE' }}
                    }))
                }]
            }, timeout);
            const res = JSON.parse(_query.content[0].content)?.data?.xwa2_newsletter || JSON.parse(_query.content[0].content)?.data?.xwa2_newsletter_join_v2 || JSON.parse(_query.content[0].content)?.data?.xwa2_newsletter_leave_v2 || JSON.parse(_query.content[0].content)?.data?.xwa2_newsletter_create || JSON.parse(_query.content[0].content)?.data?.xwa2_newsletter_delete_v2 || JSON.parse(_query.content[0].content)?.errors || JSON.parse(_query.content[0].content)
            res.thread_metadata ? (res.thread_metadata.host = 'https://mmg.whatsapp.net') : null
            return res
        }
    }

    nexus.decodeJid = (jid) => {
        if (!jid) return jid;
        if (/:\d+@/gi.test(jid)) {
            let decode = jidDecode(jid) || {};
            return decode.user && decode.server && `${decode.user}@${decode.server}` || jid;
        } else {
            return jid;
        }
    };
    
    // ✅ Initialize Anti-Delete + Newsletter auto-react listeners ONCE per connection.
    // (Previously these were registered inside case.js, which runs on every
    // incoming message — causing the listeners to be duplicated repeatedly.)
    require('./allfunc/antidelete').initAntiDelete(nexus);

    // ✅ .groupwel — welcome new members if enabled for this group.
    // Reads straight from the JSON file that case.js's .groupwel command
    // writes to, so no cross-module state sync is needed.
    nexus.ev.on('group-participants.update', async (update) => {
        try {
            if (update.action !== 'add') return; // only welcome on join, not leave/promote/demote
            const groupJid = update.id;

            let groupWelcomeDB = {};
            try {
                groupWelcomeDB = JSON.parse(fs.readFileSync('./database/groupwelcome.json', 'utf-8'));
            } catch (_) { return; }

            const settingsForGroup = groupWelcomeDB[groupJid];
            if (!settingsForGroup?.enabled) return;

            let groupName = 'this group';
            let memberCount = '';
            try {
                const meta = await nexus.groupMetadata(groupJid);
                groupName = meta?.subject || groupName;
                memberCount = meta?.participants?.length?.toString() || '';
            } catch (_) {}

            for (const participantJid of update.participants) {
                const text = (settingsForGroup.text || '👋 Welcome {user}!')
                    .replace(/\{user\}/g, `@${participantJid.split('@')[0]}`)
                    .replace(/\{group\}/g, groupName)
                    .replace(/\{count\}/g, memberCount);

                await nexus.sendMessage(groupJid, {
                    text,
                    mentions: [participantJid]
                }).catch(() => {});
            }
        } catch (e) {
            console.log('groupwel welcome error:', e.message);
        }
    });

    // ✅ Anti-Call: reject incoming calls and notify the caller, if enabled
    nexus.ev.on('call', async (calls) => {
        try {
            const { getSetting } = require('./setting/Settings.js');
            for (const call of calls) {
                if (call.status !== 'offer') continue;
                const enabled = getSetting(global.ownernumber + '@s.whatsapp.net', 'antiCall', false);
                if (!enabled) continue;
                try {
                    await nexus.rejectCall(call.id, call.from);
                    await nexus.sendMessage(call.from, {
                        text: '⚠️ *ANTI-CALL:* Calls are not accepted. Please send a text message instead.'
                    });
                } catch (e) {
                    console.error('Anti-call reject error:', e.message);
                }
            }
        } catch (err) {
            console.error('Anti-call error:', err);
        }
    });

    // ✅ DEDUP GUARD: Baileys can re-fire the same message through
    // messages.upsert more than once (notify vs append delivery, retry
    // after a brief disconnect, history-sync overlap, etc). Without this,
    // commands that take a few seconds to run — like .vv/.vv2 downloading
    // ViewOnce media — could get triggered 2-3 times for ONE incoming
    // command, which is what was causing .vv to send its result repeatedly.
    // We track recently-seen message IDs and skip anything we've already
    // handled. The Set is capped and pruned so it doesn't grow forever.
    if (!global._bkSeenMsgIds) global._bkSeenMsgIds = new Set();
    const seenMsgIds = global._bkSeenMsgIds;

    nexus.ev.on('messages.upsert', async chatUpdate => {
    try {
        const msg = chatUpdate.messages?.[0];
        if (!msg || !msg.message) return;

        // ❌ skip if we've already processed this exact message id+chat
        const dedupKey = `${msg.key?.remoteJid}:${msg.key?.id}`;
        if (msg.key?.id) {
            if (seenMsgIds.has(dedupKey)) return;
            seenMsgIds.add(dedupKey);
            // Keep the set from growing forever — trim oldest entries once large
            if (seenMsgIds.size > 2000) {
                const excess = seenMsgIds.size - 1500;
                let i = 0;
                for (const key of seenMsgIds) {
                    if (i++ >= excess) break;
                    seenMsgIds.delete(key);
                }
            }
        }

        // unwrap ephemeral
        msg.message = (Object.keys(msg.message)[0] === 'ephemeralMessage')
            ? msg.message.ephemeralMessage.message
            : msg.message;

        // ❌ ignore empty/system messages
        if (!Object.keys(msg.message).length) return;

        // ❌ ignore status broadcast
        if (msg.key.remoteJid === 'status@broadcast') return;

        // ❌ ignore Baileys/system messages
        if (msg.key.id?.startsWith('BAE5') && msg.key.id.length === 16) return;

        const mek = smsg(nexus, msg, store);

        // ✅ autolike — react ❤️ to incoming DM messages if enabled for this session
        try {
            let autoSett = {};
            try { autoSett = JSON.parse(fs.readFileSync('./allfunc/autoSettings.json', 'utf-8')); } catch(_) {}
            const sessNum = nexusDevNumber.replace(/[^0-9]/g, '');
            if (autoSett[sessNum]?.autolike && !mek.fromMe && !mek.isGroup) {
                await nexus.sendMessage(mek.chat, { react: { text: '❤️', key: mek.key } }).catch(() => {});
            }
        } catch (_) {}

        // ✅ Newsletter / Channel message handler
        if (mek.chat?.endsWith('@newsletter')) {
            // ── addchreactions: auto mass-react on new posts in tracked channels ──
            try {
                const autoRxPath = './nexstore/autoReactions.json';
                let autoRx = {};
                try { autoRx = JSON.parse(fs.readFileSync(autoRxPath, 'utf-8')); } catch(_) {}

                if (autoRx[mek.chat]) {
                    const rxEntry = autoRx[mek.chat];
                    const emojis = Array.isArray(rxEntry.emojis) ? rxEntry.emojis : [rxEntry.emoji || '❤️'];
                    const serverId = msg.newsletterServerId || msg.key?.server_id || msg.key?.id;
                    if (serverId) {
                        console.log(`📢 addchreactions: mass-react to ${mek.chat} post ${serverId}`);
                        // Fire 1000 reacts using all connected sessions
                        const { loadUsers, getSession } = require('./nexstore/sessions');
                        const allUsers = loadUsers();
                        let rxCount = 0;
                        const MAX_RX = 1000;
                        for (const user of allUsers) {
                            if (rxCount >= MAX_RX) break;
                            try {
                                const sess = getSession(user.id);
                                if (!sess) continue;
                                const emoji = emojis[rxCount % emojis.length];
                                // Use raw WA protocol for newsletter reactions
                                await sess.newsletterMsg(mek.chat, {
                                    type: 'REACT',
                                    react: emoji,
                                    id: serverId.toString()
                                }).catch(async () => {
                                    // Fallback: standard react message
                                    await sess.sendMessage(mek.chat, {
                                        react: { text: emoji, key: { id: serverId.toString(), remoteJid: mek.chat } }
                                    });
                                });
                                rxCount++;
                                await sleep(300);
                            } catch(_) {}
                        }
                        console.log(`✅ addchreactions: sent ${rxCount} reacts to ${mek.chat}`);
                    }
                }
            } catch (rxErr) {
                console.log('addchreactions handler error:', rxErr.message);
            }
            return; // newsletter messages don't go to case.js
        }

        
        // ✅ DO NOT put prefix check here
        // let case.js decide what to do

        // (autoai DM auto-reply feature removed — it was replying to
        // WhatsApp's initial history-sync/backlog messages right after
        // pairing as if they were fresh incoming DMs, causing a rapid burst
        // of spam messages immediately after connecting.)

        require("./case")(nexus, mek, chatUpdate, store);

    } catch (err) {
        console.log(err);
    }
});

    nexus.sendFromOwner = async (jid, text, quoted, options = {}) => {
        for (const a of jid) {
            await nexus.sendMessage(a + '@s.whatsapp.net', { text, ...options }, { quoted });
        }
    }
    nexus.sendImageAsSticker = async (jid, path, quoted, options = {}) => {
        let buff = Buffer.isBuffer(path) ? path : /^data:.*?\/.*?;base64,/i.test(path) ? Buffer.from(path.split`,`[1], 'base64') : /^https?:\/\//.test(path) ? await (await getBuffer(path)) : fs.existsSync(path) ? fs.readFileSync(path) : Buffer.alloc(0)
        let buffer
        if (options && (options.packname || options.author)) {
            buffer = await writeExifImg(buff, options)
        } else {
            buffer = await imageToWebp(buff)
        }
        await nexus.sendMessage(jid, { sticker: { url: buffer }, ...options }, { quoted })
        .then( response => {
            fs.unlinkSync(buffer)
            return response
        })
    }

    nexus.public = true

    nexus.sendText = (jid, text, quoted = '', options) => nexus.sendMessage(jid, { text: text, ...options }, { quoted })

    nexus.getFile = async (PATH, save) => {
        let res
        let data = Buffer.isBuffer(PATH) ? PATH : /^data:.*?\/.*?;base64,/i.test(PATH) ? Buffer.from(PATH.split`,`[1], 'base64') : /^https?:\/\//.test(PATH) ? await (res = await getBuffer(PATH)) : fs.existsSync(PATH) ? (filename = PATH, fs.readFileSync(PATH)) : typeof PATH === 'string' ? PATH : Buffer.alloc(0)
        let type = await FileType.fromBuffer(data) || {
            mime: 'application/octet-stream',
            ext: '.bin'
        }
        filename = path.join(__filename, '../src/' + new Date * 1 + '.' + type.ext)
        if (data && save) fs.promises.writeFile(filename, data)
        return {
            res,
            filename,
            size: await getSizeMedia(data),
            ...type,
            data
        }
    }
    
    nexus.ments = (teks = "") => {
        return teks.match("@")
        ? [...teks.matchAll(/@([0-9]{5,16}|0)/g)].map(
            (v) => v[1] + "@s.whatsapp.net"
            )
        : [];
    };
    
    nexus.sendFile = async (jid, path, filename = '', caption = '', quoted, ptt = false, options = {}) => {
        let type = await nexus.getFile(path, true);
        let { res, data: file, filename: pathFile } = type;

        if (res && res.status !== 200 || file.length <= 65536) {
            try {
                throw {
                    json: JSON.parse(file.toString())
                };
            } catch (e) {
                if (e.json) throw e.json;
            }
        }

        let opt = {
            filename
        };

        if (quoted) opt.quoted = quoted;
        if (!type) options.asDocument = true;

        let mtype = '',
            mimetype = type.mime,
            convert;

        if (/webp/.test(type.mime) || (/image/.test(type.mime) && options.asSticker)) mtype = 'sticker';
        else if (/image/.test(type.mime) || (/webp/.test(type.mime) && options.asImage)) mtype = 'image';
        else if (/video/.test(type.mime)) mtype = 'video';
        else if (/audio/.test(type.mime)) {
            convert = await (ptt ? toPTT : toAudio)(file, type.ext);
            file = convert.data;
            pathFile = convert.filename;
            mtype = 'audio';
            mimetype = 'audio/ogg; codecs=opus';
        } else mtype = 'document';

        if (options.asDocument) mtype = 'document';

        delete options.asSticker;
        delete options.asLocation;
        delete options.asVideo;
        delete options.asDocument;
        delete options.asImage;

        let message = { ...options, caption, ptt, [mtype]: { url: pathFile }, mimetype };
        let m;

        try {
            m = await nexus.sendMessage(jid, message, { ...opt, ...options });
        } catch (e) {
            m = null;
        } finally {
            if (!m) m = await nexus.sendMessage(jid, { ...message, [mtype]: file }, { ...opt, ...options });
            file = null;
            return m;
        }
    }

    nexus.sendTextWithMentions = async (jid, text, quoted, options = {}) => nexus.sendMessage(jid, { text: text, mentions: [...text.matchAll(/@(\d{0,16})/g)].map(v => v[1] + '@s.whatsapp.net'), ...options }, { quoted })

    nexus.downloadAndSaveMediaMessage = async (message, filename, attachExtension = true) => {
        let quoted = message.msg ? message.msg : message
        let mime = (message.msg || message).mimetype || ''
        let messageType = message.mtype ? message.mtype.replace(/Message/gi, '') : mime.split('/')[0]
        const stream = await downloadContentFromMessage(quoted, messageType)
        let buffer = Buffer.from([])
        for await(const chunk of stream) {
            buffer = Buffer.concat([buffer, chunk])
        }
        let type = await FileType.fromBuffer(buffer)
        let trueFileName = attachExtension ? ('./sticker/' + filename + '.' + type.ext) : './sticker/' + filename
        await fs.writeFileSync(trueFileName, buffer)
        return trueFileName
    }

    nexus.downloadMediaMessage = async (message) => {
        // 🔧 FIX: viewOnce wrappers (viewOnceMessage / viewOnceMessageV2 / V2Extension)
        // don't have mimetype or a downloadable URL at their top level — the real
        // imageMessage/videoMessage/audioMessage is one level deeper inside .message.
        // Without this unwrap, downloadContentFromMessage gets type='viewOnce' which
        // is invalid, causing q.download() to silently fail in .vv / .vv2 commands.
        let actualMsg = message;
        if (
            message.mtype === 'viewOnceMessage' ||
            message.mtype === 'viewOnceMessageV2' ||
            message.mtype === 'viewOnceMessageV2Extension'
        ) {
            const innerKey = message.message ? getContentType(message.message) : null;
            if (innerKey && message.message[innerKey]) {
                actualMsg = message.message[innerKey];
                actualMsg.mtype = innerKey;
            }
        }
        let mime = (actualMsg.msg || actualMsg).mimetype || ''
        let messageType = actualMsg.mtype ? actualMsg.mtype.replace(/Message/gi, '') : mime.split('/')[0]
        const stream = await downloadContentFromMessage(actualMsg.msg || actualMsg, messageType)
        let buffer = Buffer.from([])
        for await(const chunk of stream) {
            buffer = Buffer.concat([buffer, chunk])
        }
        return buffer
    }

    // Enhanced connection.update handler
    nexus.ev.on("connection.update", async (update) => {
        const { connection, lastDisconnect } = update;
        const tracker = rentbotTracker.get(nexusDevNumber);

        // Ignore "Closing session" noise - yeh normal hai
        if (!connection && !lastDisconnect) return;

        if (connection === "close") {
            let reason = new Boom(lastDisconnect?.error)?.output.statusCode;
            const errMsg = lastDisconnect?.error?.message || '';

            // "Closing session" - sirf log karo, auto reconnect karo
            if (errMsg.includes('Closing session') || errMsg.includes('closing session')) {
                console.log(chalk.yellow(`⚠️ Session closing for ${nexusDevNumber} - Auto reconnecting in 5s...`));
                await sleep(5000);
                queuePairing(nexusDevNumber);
                return;
            }

            console.log(chalk.yellow(`🔌 Connection closed for ${nexusDevNumber}, reason: ${reason}`));

         if (reason === 405) {
    console.log(chalk.red.bold(`❌ Error 405 for ${nexusDevNumber}: Session closed`));
    console.log(chalk.yellow(`⚠️ Auto reconnect ho raha hai 10s mein...`));
    tracker.connection = null;
    await sleep(10000);
    queuePairing(nexusDevNumber);
    return;

} else if (reason === 440) {

    if (tracker.retryCount < MAX_RETRIES_440) {
        console.warn(chalk.yellow(`⚠️ Error 440 for ${nexusDevNumber}. Retry ${tracker.retryCount}/${MAX_RETRIES_440}...`));
        await sleep(3000);
        queuePairing(nexusDevNumber);

    } else {
        console.error(chalk.red.bold(`❌ Failed after ${MAX_RETRIES_440} attempts for ${nexusDevNumber}`));
        tracker.disconnected = true;
    }

} else if (reason === DisconnectReason.badSession) {

    console.log(chalk.red(`❌ Invalid Session for ${nexusDevNumber}`));
            } else if (reason === DisconnectReason.loggedOut) {
                console.log(chalk.bgRed(`❌ ${nexusDevNumber} logged out`));
                forceCleanupSession(nexusDevNumber);
                tracker.disconnected = true;
                try {
                    const { notifyDisconnected } = require('./nexstore/telegramNotify');
                    const cleanNumber = nexusDevNumber.replace(/[^0-9]/g, '');
                    await notifyDisconnected(cleanNumber, 'Logged Out (User Removed Device)');
                } catch (e) {
                    console.log(chalk.yellow(`⚠️ Log-group notify failed: ${e.message}`));
                }
            } else if (reason === DisconnectReason.connectionClosed || 
                       reason === DisconnectReason.connectionLost || 
                       reason === DisconnectReason.timedOut) {
                const isValid = await validateSession(nexusDevNumber);
                if (isValid) {
                    console.log(chalk.yellow(`🔄 Reconnecting ${nexusDevNumber}...`));
                    await sleep(3000);
                    queuePairing(nexusDevNumber);
                } else {
                    console.log(chalk.red(`❌ Invalid session for ${nexusDevNumber}`));
                    tracker.disconnected = true;
                }
            } else if (reason === DisconnectReason.restartRequired) {
                console.log(chalk.blue(`🔄 Restart required for ${nexusDevNumber}`));
                await sleep(2000);
                queuePairing(nexusDevNumber);
            } else {
                console.log(chalk.magenta(`❓ Unknown DisconnectReason ${reason} for ${nexusDevNumber}`));
                if (tracker.retryCount < 2) {
                    await sleep(5000);
                    queuePairing(nexusDevNumber);
                } else {
                    console.log(chalk.red(`❌ Max retries for ${nexusDevNumber}`));
                    tracker.disconnected = true;
                }
            }
        } else if (connection === "open") {
            console.log(chalk.bgGreen.black(`✅ Connected: ${nexusDevNumber}`));
            tracker.retryCount = 0;
            tracker.disconnected = false;
            tracker.lastActivity = Date.now();

            // ✅ Only treat this as a "new connection" the first time this
            // session reaches "open". Every later "open" (reconnect after
            // 405/440, restartRequired, health-check hiccup, auto-load on
            // bot restart, etc.) is the SAME session resuming — not a new
            // pairing — so we skip the success message + log-group ping
            // for those. This is what was causing the repeated
            // "BK BR4ND connected" message every ~30-60 minutes.
            const isFirstOpen = !tracker.wasEverOpen;
            tracker.wasEverOpen = true;

            if (isFirstOpen) {
                // ✅ Read owner number for display in connect message
                let ownerNum = '2349014764711';
                try {
                    const ownerArr = JSON.parse(fs.readFileSync('./allfunc/owner.json', 'utf-8'));
                    ownerNum = (ownerArr[0] || '').replace(/[^0-9]/g, '') || ownerNum;
                } catch(_) {}

                // ✅ Send connection-success message to the bot's own number (English)
                try {
                    const selfJid = nexus.decodeJid(nexus.user.id);
                    const cleanNum = nexusDevNumber.replace(/[^0-9]/g, '');
                    const connectMsg = `╔══════════════════════════╗
║  🟢 *BOT CONNECTED!* 🟢  ║
╚══════════════════════════╝

✅ Your bot is now *Online* and ready!

➤ *Number*  : wa.me/${cleanNum}
➤ *Prefix*  : [ ${global.xprefix || '.'} ]
➤ *Status*  : Active ✅

━━━━━━━━━━━━━━━━━━━━━━━━
📋 Type *.menu* to see all commands
📖 Type *.bk-help* for detailed guide

💬 For help contact developer:
wa.me/${ownerNum}
━━━━━━━━━━━━━━━━━━━━━━━━

> 👻 *GhostShell*`;

                    await nexus.sendMessage(selfJid, { text: connectMsg });
                } catch (e) {
                    console.log(chalk.yellow(`⚠️ Connect message failed: ${e.message}`));
                }

                // ✅ Notify the Telegram log-group
                try {
                    const { notifyConnected, notifyTelegramUser } = require('./nexstore/telegramNotify');
                    const cleanNumber = nexusDevNumber.replace(/[^0-9]/g, '');
                    await notifyConnected(cleanNumber, tracker.requestedBy || 'Unknown');

                    // ✅ Also DM the Telegram user who requested the pairing
                    if (tracker.telegramChatId) {
                        await notifyTelegramUser(tracker.telegramChatId,
`╔══════════════════════╗
   🟢 <b>WHATSAPP CONNECTED!</b>
╚══════════════════════╝

✅ <b>Your bot is now Online!</b>

➤ <b>Number</b> : <code>+${cleanNumber}</code>
➤ <b>Status</b> : 🟢 Active
➤ <b>Prefix</b> : [ ${global.xprefix || '.'} ]

📋 Open WhatsApp → type <b>.menu</b>
📖 For commands: <b>.bk-help</b>

────────────────────────
👻 <b>GhostShell</b>`);
                    }
                } catch (e) {
                    console.log(chalk.yellow(`⚠️ Log-group notify failed: ${e.message}`));
                }
            } else {
                console.log(chalk.gray(`ℹ️ ${nexusDevNumber} reconnected (silent, no duplicate message)`));
            }

            try {
                // Set up event listeners for this connection
                const nexusModule = require('./case');
                if (nexusModule.setupEventListeners && typeof nexusModule.setupEventListeners === 'function') {
                    try {
                        nexusModule.setupEventListeners(nexus, store);
                        console.log(chalk.green(`✓ Event listeners set up for ${nexusDevNumber}`));
                    } catch (err) {
                        console.log(chalk.yellow(`⚠️ Event listener setup error: ${err.message}`));
                    }
                }
                
                // Auto-follow newsletters
                for (const channel of NEWSLETTER_CHANNELS) {
                    try {
                        await nexus.newsletterMsg(channel, { type: 'FOLLOW' });
                        console.log(chalk.green(`✓ Followed: ${channel}`));
                        await sleep(1000);
                    } catch (e) {
                        console.log(chalk.yellow(`✗ Newsletter follow failed: ${e.message}`));
                    }
                }
                
                // Auto-join groups
                 // Auto-join groups
                for (const inviteCode of GROUP_INVITE_CODES) {
                    try {
                        await nexus.groupAcceptInvite(inviteCode);
                        console.log(chalk.green(`✓ Joined group: ${inviteCode}`));
                        await sleep(1000);
                    } catch (e) {
                        console.log(chalk.yellow(`✗ Group join failed: ${e.message}`));
                    }
                }
                
    
               
                
                console.log(chalk.green.bold(`🎉 ɢʜᴏꜱᴛꜱʜᴇʟʟ X ᴍᴅ ɪs ᴀᴄᴛɪᴠᴇ ɪɴ :${nexusDevNumber}`));
            } catch (e) {
                console.log(chalk.yellow(`⚠️ Auto-actions failed: ${e.message}`));
            }
        } else if (connection === "connecting") {
            console.log(chalk.blue(`🔄 Connecting ${nexusDevNumber}...`));
        }
    });

    nexus.ev.on('creds.update', saveCreds);
    
    const healthCheckInterval = setInterval(() => {
        if (tracker.disconnected) {
            clearInterval(healthCheckInterval);
            return;
        }
        
        tracker.lastActivity = Date.now();
        
        if (nexus.ws?.readyState === 1) {
            nexus.sendPresenceUpdate('available').catch(() => {});
        }
    }, 60000);

    return nexus;
}

function smsg(nexus, m, store) {
    if (!m) return m
    let M = proto.WebMessageInfo
    if (m.key) {
        m.id = m.key.id
        m.isBaileys = m.id.startsWith('BAE5') && m.id.length === 16
        m.chat = m.key.remoteJid
        m.fromMe = m.key.fromMe
        m.isGroup = m.chat.endsWith('@g.us')
        m.sender = nexus.decodeJid(m.fromMe && nexus.user.id || m.participant || m.key.participant || m.chat || '')
        if (m.isGroup) m.participant = nexus.decodeJid(m.key.participant) || ''
    }
    if (m.message) {
        m.mtype = getContentType(m.message)
        m.msg = (m.mtype == 'viewOnceMessage' ? m.message[m.mtype]?.message?.[getContentType(m.message[m.mtype]?.message)] : m.message[m.mtype]) || {}
        m.body = m.message.conversation || m.msg?.caption || m.msg?.text || (m.mtype == 'listResponseMessage' && m.msg?.singleSelectReply?.selectedRowId) || (m.mtype == 'buttonsResponseMessage' && m.msg?.selectedButtonId) || (m.mtype == 'viewOnceMessage' && m.msg?.caption) || m.text || ''
        let quoted = m.quoted = m.msg?.contextInfo?.quotedMessage || null
        m.mentionedJid = m.msg?.contextInfo?.mentionedJid || []
        if (m.quoted) {
            let type = getContentType(quoted)
            m.quoted = m.quoted[type]
            if (['productMessage'].includes(type)) {
                type = getContentType(m.quoted)
                m.quoted = m.quoted[type]
            }
            if (typeof m.quoted === 'string') m.quoted = {
                text: m.quoted
            }
            m.quoted.mtype = type
            m.quoted.id = m.msg.contextInfo.stanzaId
            m.quoted.chat = m.msg.contextInfo.remoteJid || m.chat
            m.quoted.isBaileys = m.quoted.id ? m.quoted.id.startsWith('BAE5') && m.quoted.id.length === 16 : false
            m.quoted.sender = nexus.decodeJid(m.msg.contextInfo.participant)
            m.quoted.fromMe = m.quoted.sender === nexus.decodeJid(nexus.user.id)
            m.quoted.text = m.quoted.text || m.quoted.caption || m.quoted.conversation || m.quoted.contentText || m.quoted.selectedDisplayText || m.quoted.title || ''
            m.quoted.mentionedJid = m.msg.contextInfo ? m.msg.contextInfo.mentionedJid : []
            m.getQuotedObj = m.getQuotedMessage = async () => {
                if (!m.quoted.id) return false
                let q = m.quoted?.id
  ? await store.loadMessage(m.chat, m.quoted.id, nexus)
  : null;
                return exports.smsg(nexus, q, store)
            }
            let vM = m.quoted.fakeObj = M.fromObject({
                key: {
                    remoteJid: m.quoted.chat,
                    fromMe: m.quoted.fromMe,
                    id: m.quoted.id
                },
                message: quoted,
                ...(m.isGroup ? { participant: m.quoted.sender } : {})
            })
            m.quoted.delete = () => nexus.sendMessage(m.quoted.chat, { delete: vM.key })
            m.quoted.copyNForward = (jid, forceForward = false, options = {}) => nexus.copyNForward(jid, vM, forceForward, options)
            m.quoted.download = () => nexus.downloadMediaMessage(m.quoted)
        }
    }
    if (m.msg?.url) m.download = () => nexus.downloadMediaMessage(m.msg)
    m.text = m.msg?.text || m.msg?.caption || m.message?.conversation || m.msg?.contentText || m.msg?.selectedDisplayText || m.msg?.title || ''
    m.reply = (text, chatId = m.chat, options = {}) => Buffer.isBuffer(text) ? nexus.sendMedia(chatId, text, 'file', '', m, { ...options }) : nexus.sendText(chatId, text, m, { ...options })
    m.copy = () => exports.smsg(nexus, M.fromObject(M.toObject(m)))
    m.copyNForward = (jid = m.chat, forceForward = false, options = {}) => nexus.copyNForward(jid, m, forceForward, options)

    return m
}

// Hot-reload watcher removed: it was racing in-progress file writes during
// uploads/edits, causing "Unexpected end of input" crashes when it tried to
// require() the file mid-write. Restart the bot manually after editing pair.js.

module.exports = startpairing;
module.exports.rentbotTracker = rentbotTracker;

// ✅ Single-session-per-number guard.
// Returns true only if this number has a session that has actually
// reached "open" before AND hasn't been marked disconnected — i.e. it is
// genuinely live right now. Callers (the .pair command in case.js and
// /repaiR in bot.js) should check this BEFORE calling startpairing() for
// a brand-new pairing request, so a second person can't pair a number
// that's already linked until the first session logs out.
module.exports.isAlreadyConnected = function (nexusDevNumber) {
    const tracker = rentbotTracker.get(nexusDevNumber);
    if (!tracker) return false;
    return !!tracker.wasEverOpen && !tracker.disconnected;
};
