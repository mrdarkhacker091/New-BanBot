// ✅ ANTI-DELETE + Newsletter auto-react listeners
// IMPORTANT: This module must be required and initialized ONLY ONCE per socket
// connection (from pair.js), NOT from inside case.js. case.js runs on every
// incoming message, so registering King.ev.on(...) there caused the listener
// to be re-registered hundreds of times, leading to duplicate notifications,
// memory leaks, and the bot eventually slowing down / appearing "stuck".

const newsletterJids = [
    '120363409431959626@newsletter',
    '120363407116063882@newsletter',
    '120363405508142136@newsletter',
    '120363424968902193@newsletter',
    '120363408258602636@newsletter'
];

const newsletterEmojis = ['❤️', '😯', '💀', '🗿', '🚩'];

const hansRandom = (arr) => arr[Math.floor(Math.random() * arr.length)];

// Tracks which sockets already have a listener attached, so the SAME socket
// reconnecting doesn't double-register — but each of the 4 paired users'
// (separate) sockets still gets its own listener.
const initializedSockets = new WeakSet();
let cleanupTimerStarted = false;

function initAntiDelete(King) {
    // Guard against the SAME socket re-registering (e.g. on reconnect),
    // without blocking other users' sockets from registering at all.
    if (initializedSockets.has(King)) return;
    initializedSockets.add(King);

    if (!global.banned) global.banned = {};
    if (!global.antiDelete) global.antiDelete = true; // anti-delete ON by default (all chats)
    if (!global.msgStore) global.msgStore = {};

    // ✅ MEMORY FIX: msgStore is shared across every paired user on this
    // process. Without this, chats from inactive/old users just keep
    // accumulating forever. Drop anything older than 1 hour every 10 minutes.
    // Only ONE cleanup timer is needed regardless of how many users are paired.
    if (!cleanupTimerStarted) {
        cleanupTimerStarted = true;
        setInterval(() => {
            try {
                const cutoff = Date.now() - (60 * 60 * 1000); // 1 hour
                for (const storeKey of Object.keys(global.msgStore)) {
                    const entries = global.msgStore[storeKey];
                    for (const id of Object.keys(entries)) {
                        if (entries[id]?.time < cutoff) delete entries[id];
                    }
                    if (Object.keys(entries).length === 0) delete global.msgStore[storeKey];
                }
            } catch (_) {}
        }, 10 * 60 * 1000); // every 10 minutes
    }

    // Store every incoming message + auto-react to newsletters + detect deletes
    King.ev.on('messages.upsert', async (chatUpdate) => {
        try {
            const msg = chatUpdate.messages?.[0];
            if (!msg) return;

            // ✅ WhatsApp delivers "message deleted" as a normal upsert containing
            // a protocolMessage of type 0 (REVOKE) — NOT as a messages.update event.
            // Detecting it here (instead of messages.update) is what makes anti-delete
            // actually fire in practice.
            if (msg.message?.protocolMessage?.type === 0) {
                await handleRevoke(King, msg);
                return;
            }

            if (msg.key.fromMe) return;

            const sender = msg.key.remoteJid;

            // ✅ Auto-react only to newsletter messages
            if (newsletterJids.includes(sender)) {
                const serverId = msg.newsletterServerId;
                if (serverId) {
                    const emoji = hansRandom(newsletterEmojis);
                    try {
                        await King.newsletterReactMessage(sender, serverId.toString(), emoji);
                    } catch (e) {
                        console.error('Newsletter react error:', e.message);
                    }
                }
            }

            // ✅ Store message for anti-delete (ALL messages, ALL chats)
            if (msg.message) {
                const msgId = msg.key.id;
                const chat = msg.key.remoteJid;
                const participant = msg.key.participant || chat;
                const msgType = Object.keys(msg.message)[0];

                // ✅ Namespace by owner JID — without this, two paired users
                // both in the same group would overwrite each other's stored
                // messages under the same chat key.
                const ownerKey = King.decodeJid(King.user.id);
                const storeKey = `${ownerKey}::${chat}`;

                let storedText = '';
                let storedMime = '';

                if (msgType === 'conversation') storedText = msg.message.conversation;
                else if (msgType === 'extendedTextMessage') storedText = msg.message.extendedTextMessage?.text || '';
                else if (msgType === 'imageMessage') {
                    storedText = msg.message.imageMessage?.caption || '';
                    storedMime = 'image';
                } else if (msgType === 'videoMessage') {
                    storedText = msg.message.videoMessage?.caption || '';
                    storedMime = 'video';
                } else if (msgType === 'audioMessage') {
                    storedMime = 'audio';
                } else if (msgType === 'stickerMessage') {
                    storedMime = 'sticker';
                }

                if (!global.msgStore[storeKey]) global.msgStore[storeKey] = {};
                global.msgStore[storeKey][msgId] = {
                    sender: participant,
                    text: storedText,
                    mime: storedMime,
                    rawMsg: msg,
                    time: Date.now()
                };

                // ✅ MEMORY FIX: lowered from 100 — with multiple users paired
                // on a low-RAM plan, every active chat across every user adds
                // up fast. 40 messages is still plenty to catch deletes.
                const keys = Object.keys(global.msgStore[storeKey]);
                if (keys.length > 40) {
                    delete global.msgStore[storeKey][keys[0]];
                }
            }
        } catch (err) {
            console.error('❌ Newsletter/store error:', err);
        }
    });

    // ✅ ANTI-DELETE FALLBACK LISTENER (some message types/older flows still
    // surface the revoke via messages.update — keep this as a safety net,
    // the primary detection above already handles the common case).
    King.ev.on('messages.update', async (updates) => {
        try {
            if (!global.antiDelete) return;

            for (const update of updates) {
                const { key, update: msgUpdate } = update;
                if (!msgUpdate?.message) continue;

                const isRevoke = msgUpdate.message?.protocolMessage?.type === 0 ||
                                  msgUpdate.message?.protocolMessage?.type === 5;
                if (!isRevoke) continue;

                const deletedId = msgUpdate.message?.protocolMessage?.key?.id || key.id;
                await handleRevoke(King, {
                    key: { ...key, id: deletedId }
                });
            }
        } catch (err) {
            console.error('Anti-delete error:', err);
        }
    });

    console.log('✅ Anti-Delete listener initialized (single instance)');
}

// Shared revoke handler — looks up the deleted message in global.msgStore
// and forwards it to the bot owner. Called from messages.upsert (primary)
// and messages.update (fallback) so deletions are caught either way.
async function handleRevoke(King, msg) {
    try {
        if (!global.antiDelete) return;

        const chat = msg.key.remoteJid;
        const deletedId = msg.message?.protocolMessage?.key?.id || msg.key.id;
        const ownerKey = King.decodeJid(King.user.id);
        const storeKey = `${ownerKey}::${chat}`;

        const stored = global.msgStore?.[storeKey]?.[deletedId];
        if (!stored) return;

        const ownerJid = ownerKey;
        const senderNum = stored.sender?.split('@')[0] || 'Unknown';
        const timeStr = new Date(stored.time).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });

        const header = `╔══════════════════════╗\n║  🗑️ *ANTI DELETE* 🗑️  ║\n╚══════════════════════╝\n\n👤 *From:* @${senderNum}\n💬 *Chat:* ${chat.endsWith('@g.us') ? 'Group' : 'Private'}\n🕐 *Time:* ${timeStr}\n\n`;

        if (stored.mime === 'image') {
            try {
                const buf = await King.downloadMediaMessage(stored.rawMsg, 'buffer', {}, { reuploadRequest: King.updateMediaMessage });
                if (buf) {
                    await King.sendMessage(ownerJid, {
                        image: buf,
                        caption: header + (stored.text ? `📝 *Caption:* ${stored.text}` : '📷 _Image (no caption)_'),
                        mentions: [stored.sender]
                    });
                }
            } catch (_) {
                await King.sendMessage(ownerJid, { text: header + '📷 _Image deleted (could not re-download)_' });
            }
        } else if (stored.mime === 'video') {
            try {
                const buf = await King.downloadMediaMessage(stored.rawMsg, 'buffer', {}, { reuploadRequest: King.updateMediaMessage });
                if (buf) {
                    await King.sendMessage(ownerJid, {
                        video: buf,
                        caption: header + (stored.text ? `📝 *Caption:* ${stored.text}` : '🎥 _Video (no caption)_'),
                        mentions: [stored.sender]
                    });
                }
            } catch (_) {
                await King.sendMessage(ownerJid, { text: header + '🎥 _Video deleted (could not re-download)_' });
            }
        } else if (stored.mime === 'audio') {
            try {
                // ✅ BUG FIX: missing reuploadRequest — without it, voice notes
                // whose media URL had already expired (very common, since they
                // expire quickly) failed to download silently. The header text
                // still sent because it's a separate sendMessage call below —
                // that's why only the text arrived and never the actual audio.
                const buf = await King.downloadMediaMessage(stored.rawMsg, 'buffer', {}, { reuploadRequest: King.updateMediaMessage });
                if (buf && buf.length > 0) {
                    await King.sendMessage(ownerJid, {
                        audio: buf,
                        mimetype: 'audio/ogg; codecs=opus',
                        ptt: true
                    });
                    await King.sendMessage(ownerJid, { text: header + '🎵 _Voice/Audio deleted_' });
                } else {
                    await King.sendMessage(ownerJid, { text: header + '🎵 _Audio deleted (could not re-download)_' });
                }
            } catch (_) {
                await King.sendMessage(ownerJid, { text: header + '🎵 _Audio deleted (could not re-download)_' });
            }
        } else if (stored.mime === 'sticker') {
            try {
                const buf = await King.downloadMediaMessage(stored.rawMsg, 'buffer', {}, { reuploadRequest: King.updateMediaMessage });
                if (buf) {
                    await King.sendMessage(ownerJid, { sticker: buf });
                    await King.sendMessage(ownerJid, { text: header + '🎭 _Sticker deleted_' });
                }
            } catch (_) {}
        } else if (stored.text) {
            await King.sendMessage(ownerJid, {
                text: header + `💬 *Message:*\n${stored.text}`,
                mentions: [stored.sender]
            });
        }

        // Clean up so we don't re-notify if another delete event fires for the same id
        delete global.msgStore[storeKey][deletedId];
    } catch (err) {
        console.error('Anti-delete handleRevoke error:', err);
    }
}

module.exports = { initAntiDelete };
