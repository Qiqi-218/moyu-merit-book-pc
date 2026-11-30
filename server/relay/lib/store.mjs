import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs'
import { dirname } from 'node:path'

let DatabaseSync = null
try {
    ({ DatabaseSync } = await import('node:sqlite'))
} catch {
    DatabaseSync = null
}

class SqliteRelayStore {
    constructor(dbPath) {
        if (dbPath !== ':memory:') mkdirSync(dirname(dbPath), { recursive: true })
        this.db = new DatabaseSync(dbPath)
        try {
            this.db.exec('PRAGMA journal_mode = WAL;')
        } catch {
            /* 内存库不支持 WAL */
        }
        this.migrate()
    }

    migrate() {
        this.db.exec(`
            CREATE TABLE IF NOT EXISTS devices (device_id TEXT PRIMARY KEY, name TEXT NOT NULL, seal TEXT, friend_code TEXT, created_at INTEGER NOT NULL, last_seen INTEGER NOT NULL);
            CREATE TABLE IF NOT EXISTS rooms (code TEXT PRIMARY KEY, host_device_id TEXT NOT NULL, pass_hash TEXT, status TEXT NOT NULL DEFAULT 'open', created_at INTEGER NOT NULL, idle_at INTEGER NOT NULL);
            CREATE TABLE IF NOT EXISTS members (room_code TEXT NOT NULL, device_id TEXT NOT NULL, joined_at INTEGER NOT NULL, PRIMARY KEY (room_code, device_id));
            CREATE TABLE IF NOT EXISTS peer_states (device_id TEXT PRIMARY KEY, room_code TEXT NOT NULL, name TEXT, seal TEXT, title_m TEXT, title_f TEXT, status TEXT, delta_m REAL DEFAULT 0, delta_f REAL DEFAULT 0, updated_at INTEGER NOT NULL);
            CREATE TABLE IF NOT EXISTS share_cards (room_code TEXT NOT NULL, device_id TEXT NOT NULL, name TEXT, seal TEXT, title_m TEXT, title_f TEXT, verdict_text TEXT, created_at INTEGER NOT NULL, PRIMARY KEY (room_code, device_id));
            CREATE TABLE IF NOT EXISTS friendship (a TEXT NOT NULL, b TEXT NOT NULL, created_at INTEGER NOT NULL, PRIMARY KEY (a, b));
            CREATE TABLE IF NOT EXISTS friend_request (from_device_id TEXT NOT NULL, to_device_id TEXT NOT NULL, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL, PRIMARY KEY (from_device_id, to_device_id));
        `)
    }

    close() {
        this.db.close()
    }

    getDevice(deviceId) {
        return this.db.prepare('SELECT * FROM devices WHERE device_id = ?').get(deviceId) ?? null
    }

    upsertDevice({ deviceId, name, seal, friendCode }, now = Date.now()) {
        const existing = this.getDevice(deviceId)
        if (existing) {
            this.db.prepare('UPDATE devices SET name = ?, seal = ?, friend_code = COALESCE(?, friend_code), last_seen = ? WHERE device_id = ?').run(name, seal, friendCode, now, deviceId)
            return
        }
        this.db.prepare('INSERT INTO devices (device_id, name, seal, friend_code, created_at, last_seen) VALUES (?, ?, ?, ?, ?, ?)').run(deviceId, name, seal, friendCode, now, now)
    }

    findDeviceByFriendCode(code) {
        const normalized = typeof code === 'string' ? code.trim().toUpperCase() : ''
        if (!normalized) return null
        return this.db.prepare('SELECT * FROM devices WHERE UPPER(friend_code) = ?').get(normalized) ?? null
    }

    addFriendship(a, b, now = Date.now()) {
        const insert = this.db.prepare('INSERT OR IGNORE INTO friendship (a, b, created_at) VALUES (?, ?, ?)')
        insert.run(a, b, now)
        insert.run(b, a, now)
    }

    removeFriendship(a, b) {
        this.db.prepare('DELETE FROM friendship WHERE (a = ? AND b = ?) OR (a = ? AND b = ?)').run(a, b, b, a)
    }

    listFriends(deviceId) {
        return this.db.prepare('SELECT b FROM friendship WHERE a = ? ORDER BY created_at ASC').all(deviceId).map((r) => r.b)
    }

    addFriendRequest(fromDeviceId, toDeviceId, now = Date.now()) {
        this.db.prepare(`
            INSERT INTO friend_request (from_device_id, to_device_id, created_at, updated_at)
            VALUES (?, ?, ?, ?)
            ON CONFLICT(from_device_id, to_device_id) DO UPDATE SET updated_at = excluded.updated_at
        `).run(fromDeviceId, toDeviceId, now, now)
    }

    listFriendRequests(toDeviceId) {
        return this.db.prepare(`
            SELECT r.from_device_id, r.to_device_id, r.created_at, r.updated_at, d.name, d.seal, d.friend_code
            FROM friend_request r
            LEFT JOIN devices d ON d.device_id = r.from_device_id
            WHERE r.to_device_id = ?
            ORDER BY r.updated_at DESC
        `).all(toDeviceId)
    }

    removeFriendRequest(fromDeviceId, toDeviceId) {
        this.db.prepare('DELETE FROM friend_request WHERE from_device_id = ? AND to_device_id = ?').run(fromDeviceId, toDeviceId)
    }

    hasFriendRequest(fromDeviceId, toDeviceId) {
        return Boolean(this.db.prepare('SELECT 1 FROM friend_request WHERE from_device_id = ? AND to_device_id = ?').get(fromDeviceId, toDeviceId))
    }

    countRooms() {
        return this.db.prepare('SELECT COUNT(*) AS n FROM rooms').get().n
    }

    listRooms() {
        return this.db.prepare('SELECT * FROM rooms').all()
    }

    getRoom(code) {
        return this.db.prepare('SELECT * FROM rooms WHERE code = ?').get(code) ?? null
    }

    createRoom({ code, hostDeviceId, passHash }, now = Date.now()) {
        this.db.prepare('INSERT INTO rooms (code, host_device_id, pass_hash, status, created_at, idle_at) VALUES (?, ?, ?, ?, ?, ?)').run(code, hostDeviceId, passHash, 'open', now, now)
    }

    touchRoom(code, now = Date.now()) {
        this.db.prepare('UPDATE rooms SET idle_at = ? WHERE code = ?').run(now, code)
    }

    transferHost(code, deviceId) {
        this.db.prepare('UPDATE rooms SET host_device_id = ? WHERE code = ?').run(deviceId, code)
    }

    dissolveRoom(code) {
        this.db.exec('BEGIN')
        try {
            this.db.prepare('DELETE FROM share_cards WHERE room_code = ?').run(code)
            this.db.prepare('DELETE FROM peer_states WHERE room_code = ?').run(code)
            this.db.prepare('DELETE FROM members WHERE room_code = ?').run(code)
            this.db.prepare('DELETE FROM rooms WHERE code = ?').run(code)
            this.db.exec('COMMIT')
        } catch (error) {
            this.db.exec('ROLLBACK')
            throw error
        }
    }

    addMember(roomCode, deviceId, now = Date.now()) {
        this.db.prepare('INSERT OR IGNORE INTO members (room_code, device_id, joined_at) VALUES (?, ?, ?)').run(roomCode, deviceId, now)
    }

    removeMember(roomCode, deviceId) {
        this.db.prepare('DELETE FROM members WHERE room_code = ? AND device_id = ?').run(roomCode, deviceId)
        this.db.prepare('DELETE FROM peer_states WHERE room_code = ? AND device_id = ?').run(roomCode, deviceId)
        this.db.prepare('DELETE FROM share_cards WHERE room_code = ? AND device_id = ?').run(roomCode, deviceId)
    }

    getMembers(roomCode) {
        return this.db.prepare('SELECT device_id, joined_at FROM members WHERE room_code = ? ORDER BY joined_at ASC').all(roomCode)
    }

    memberCount(roomCode) {
        return this.db.prepare('SELECT COUNT(*) AS n FROM members WHERE room_code = ?').get(roomCode).n
    }

    deviceRoom(deviceId) {
        const row = this.db.prepare('SELECT room_code FROM members WHERE device_id = ? LIMIT 1').get(deviceId)
        return row?.room_code ?? null
    }

    setPeerState(state, now = Date.now()) {
        this.db.prepare(`
            INSERT INTO peer_states (device_id, room_code, name, seal, title_m, title_f, status, delta_m, delta_f, updated_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT(device_id) DO UPDATE SET room_code = excluded.room_code, name = excluded.name, seal = excluded.seal, title_m = excluded.title_m, title_f = excluded.title_f, status = excluded.status, delta_m = excluded.delta_m, delta_f = excluded.delta_f, updated_at = excluded.updated_at
        `).run(state.deviceId, state.roomCode, state.name, state.seal, state.titleM, state.titleF, state.status, state.deltaM, state.deltaF, now)
    }

    getPeerStates(roomCode) {
        return this.db.prepare('SELECT * FROM peer_states WHERE room_code = ?').all(roomCode)
    }

    setShareCard(card, now = Date.now()) {
        this.db.prepare(`
            INSERT INTO share_cards (room_code, device_id, name, seal, title_m, title_f, verdict_text, created_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT(room_code, device_id) DO UPDATE SET name = excluded.name, seal = excluded.seal, title_m = excluded.title_m, title_f = excluded.title_f, verdict_text = excluded.verdict_text, created_at = excluded.created_at
        `).run(card.roomCode, card.deviceId, card.name, card.seal, card.titleM, card.titleF, card.verdictText, now)
    }

    getShareCards(roomCode) {
        return this.db.prepare('SELECT * FROM share_cards WHERE room_code = ? ORDER BY created_at DESC').all(roomCode)
    }
}

class JsonRelayStore {
    constructor(dbPath) {
        this.path = dbPath === ':memory:' ? null : dbPath.replace(/\.db$/, '.json')
        this.data = { devices: {}, rooms: {}, members: [], peerStates: {}, shareCards: [], friendship: [], friendRequests: [] }
        if (this.path) {
            mkdirSync(dirname(this.path), { recursive: true })
            if (existsSync(this.path)) {
                try {
                    this.data = JSON.parse(readFileSync(this.path, 'utf8'))
                } catch {
                    /* 损坏则从空开始 */
                }
            }
        }
        this.data.devices ??= {}
        this.data.rooms ??= {}
        this.data.members ??= []
        this.data.peerStates ??= {}
        this.data.shareCards ??= []
        this.data.friendship ??= []
        this.data.friendRequests ??= []
    }

    persist() {
        if (!this.path) return
        try {
            writeFileSync(this.path, JSON.stringify(this.data))
        } catch {
            /* 忽略落盘失败 */
        }
    }

    close() {
        this.persist()
    }

    getDevice(deviceId) {
        return this.data.devices[deviceId] ?? null
    }

    upsertDevice({ deviceId, name, seal, friendCode }, now = Date.now()) {
        const existing = this.data.devices[deviceId]
        if (existing) {
            existing.name = name
            existing.seal = seal
            if (friendCode) existing.friend_code = friendCode
            existing.last_seen = now
        } else {
            this.data.devices[deviceId] = { device_id: deviceId, name, seal, friend_code: friendCode ?? null, created_at: now, last_seen: now }
        }
        this.persist()
    }

    findDeviceByFriendCode(code) {
        const normalized = typeof code === 'string' ? code.trim().toUpperCase() : ''
        if (!normalized) return null
        for (const device of Object.values(this.data.devices)) {
            if (typeof device.friend_code === 'string' && device.friend_code.toUpperCase() === normalized) return device
        }
        return null
    }

    addFriendship(a, b, now = Date.now()) {
        const exists = (x, y) => this.data.friendship.some((f) => f.a === x && f.b === y)
        if (!exists(a, b)) this.data.friendship.push({ a, b, created_at: now })
        if (!exists(b, a)) this.data.friendship.push({ a: b, b: a, created_at: now })
        this.persist()
    }

    removeFriendship(a, b) {
        this.data.friendship = this.data.friendship.filter((f) => !((f.a === a && f.b === b) || (f.a === b && f.b === a)))
        this.persist()
    }

    listFriends(deviceId) {
        return this.data.friendship.filter((f) => f.a === deviceId).sort((x, y) => x.created_at - y.created_at).map((f) => f.b)
    }

    addFriendRequest(fromDeviceId, toDeviceId, now = Date.now()) {
        const existing = this.data.friendRequests.find((r) => r.from_device_id === fromDeviceId && r.to_device_id === toDeviceId)
        if (existing) {
            existing.updated_at = now
        } else {
            this.data.friendRequests.push({ from_device_id: fromDeviceId, to_device_id: toDeviceId, created_at: now, updated_at: now })
        }
        this.persist()
    }

    listFriendRequests(toDeviceId) {
        return this.data.friendRequests
            .filter((r) => r.to_device_id === toDeviceId)
            .sort((x, y) => y.updated_at - x.updated_at)
            .map((r) => {
                const device = this.data.devices[r.from_device_id] ?? {}
                return {
                    from_device_id: r.from_device_id,
                    to_device_id: r.to_device_id,
                    created_at: r.created_at,
                    updated_at: r.updated_at,
                    name: device.name ?? null,
                    seal: device.seal ?? null,
                    friend_code: device.friend_code ?? null
                }
            })
    }

    removeFriendRequest(fromDeviceId, toDeviceId) {
        this.data.friendRequests = this.data.friendRequests.filter((r) => !(r.from_device_id === fromDeviceId && r.to_device_id === toDeviceId))
        this.persist()
    }

    hasFriendRequest(fromDeviceId, toDeviceId) {
        return this.data.friendRequests.some((r) => r.from_device_id === fromDeviceId && r.to_device_id === toDeviceId)
    }

    countRooms() {
        return Object.keys(this.data.rooms).length
    }

    listRooms() {
        return Object.values(this.data.rooms)
    }

    getRoom(code) {
        return this.data.rooms[code] ?? null
    }

    createRoom({ code, hostDeviceId, passHash }, now = Date.now()) {
        this.data.rooms[code] = { code, host_device_id: hostDeviceId, pass_hash: passHash ?? null, status: 'open', created_at: now, idle_at: now }
        this.persist()
    }

    touchRoom(code, now = Date.now()) {
        const room = this.data.rooms[code]
        if (room) {
            room.idle_at = now
            this.persist()
        }
    }

    transferHost(code, deviceId) {
        const room = this.data.rooms[code]
        if (room) {
            room.host_device_id = deviceId
            this.persist()
        }
    }

    dissolveRoom(code) {
        delete this.data.rooms[code]
        this.data.members = this.data.members.filter((m) => m.room_code !== code)
        for (const [key, value] of Object.entries(this.data.peerStates)) if (value.room_code === code) delete this.data.peerStates[key]
        this.data.shareCards = this.data.shareCards.filter((s) => s.room_code !== code)
        this.persist()
    }

    addMember(roomCode, deviceId, now = Date.now()) {
        if (!this.data.members.some((m) => m.room_code === roomCode && m.device_id === deviceId)) {
            this.data.members.push({ room_code: roomCode, device_id: deviceId, joined_at: now })
        }
        this.persist()
    }

    removeMember(roomCode, deviceId) {
        this.data.members = this.data.members.filter((m) => !(m.room_code === roomCode && m.device_id === deviceId))
        for (const [key, value] of Object.entries(this.data.peerStates)) if (value.room_code === roomCode && value.device_id === deviceId) delete this.data.peerStates[key]
        this.data.shareCards = this.data.shareCards.filter((s) => !(s.room_code === roomCode && s.device_id === deviceId))
        this.persist()
    }

    getMembers(roomCode) {
        return this.data.members
            .filter((m) => m.room_code === roomCode)
            .map((m) => ({ device_id: m.device_id, joined_at: m.joined_at }))
            .sort((a, b) => a.joined_at - b.joined_at)
    }

    memberCount(roomCode) {
        return this.data.members.filter((m) => m.room_code === roomCode).length
    }

    deviceRoom(deviceId) {
        const member = this.data.members.find((m) => m.device_id === deviceId)
        return member ? member.room_code : null
    }

    setPeerState(state, now = Date.now()) {
        this.data.peerStates[state.deviceId] = {
            device_id: state.deviceId,
            room_code: state.roomCode,
            name: state.name,
            seal: state.seal,
            title_m: state.titleM,
            title_f: state.titleF,
            status: state.status,
            delta_m: state.deltaM,
            delta_f: state.deltaF,
            updated_at: now
        }
        this.persist()
    }

    getPeerStates(roomCode) {
        return Object.values(this.data.peerStates).filter((p) => p.room_code === roomCode)
    }

    setShareCard(card, now = Date.now()) {
        const row = { room_code: card.roomCode, device_id: card.deviceId, name: card.name, seal: card.seal, title_m: card.titleM, title_f: card.titleF, verdict_text: card.verdictText, created_at: now }
        const index = this.data.shareCards.findIndex((s) => s.room_code === card.roomCode && s.device_id === card.deviceId)
        if (index >= 0) this.data.shareCards[index] = row
        else this.data.shareCards.push(row)
        this.persist()
    }

    getShareCards(roomCode) {
        return this.data.shareCards.filter((s) => s.room_code === roomCode).sort((a, b) => b.created_at - a.created_at)
    }
}

export const RelayStore = !DatabaseSync || process.env.RELAY_FORCE_JSON === '1' ? JsonRelayStore : SqliteRelayStore