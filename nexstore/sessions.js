// ═══════════════════════════════════════════════════════════
// 📦 Shared Session Helpers  — GhostShell
// ───────────────────────────────────────────────────────────
// Used by both case.js and pair.js to list paired users
// and look up their active socket connections.
// No circular dependency: pair.js is lazy-required inside
// getSession() so the module graph stays acyclic at load time.
// ═══════════════════════════════════════════════════════════

const fs = require('fs');
const path = require('path');

/**
 * Returns array of {id: "923xxx@s.whatsapp.net"} for every
 * paired user that has a session folder.
 */
function loadUsers() {
    try {
        const pairingDir = path.join(__dirname, '../nexstore/pairing');
        if (!fs.existsSync(pairingDir)) return [];
        return fs.readdirSync(pairingDir, { withFileTypes: true })
            .filter(d => d.isDirectory() && d.name.endsWith('@s.whatsapp.net'))
            .map(d => ({ id: d.name }));
    } catch (_) {
        return [];
    }
}

/**
 * Returns the active Baileys socket for a given userId,
 * or null if the session is not connected.
 */
function getSession(userId) {
    try {
        // lazy require to avoid circular dependency
        const pairModule = require('../pair');
        const tracker = pairModule.rentbotTracker;
        if (tracker && tracker.has(userId)) {
            const t = tracker.get(userId);
            if (t && t.connection && !t.disconnected) {
                return t.connection;
            }
        }
        return null;
    } catch (_) {
        return null;
    }
}

module.exports = { loadUsers, getSession };
