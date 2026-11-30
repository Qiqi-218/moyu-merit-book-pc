export const PROTOCOL_VERSION = 1

export const MESSAGE_TYPES = new Set([
    'hello',
    'welcome',
    'room-create',
    'room-join',
    'room-leave',
    'room-dissolved',
    'roster',
    'peer-state',
    'board',
    'share-offer',
    'share-card',
    'friend-add',
    'friend-request',
    'friend-request-list',
    'friend-request-accept',
    'friend-request-reject',
    'friend-list',
    'friend-remove',
    'friend-invite',
    'chat',
    'announce',
    'kick',
    'transfer-host',
    'kicked',
    'host-changed',
    'focus-start',
    'focus-stop',
    'team-goal',
    'focus-state',
    'team-progress',
    'cheer',
    'cheer-board',
    'verdict-like',
    'verdict-consensus',
    'verdict-board',
    'room-report-request',
    'room-report',
    'error',
    'ping',
    'pong'
])

export const PEER_STATUS = new Set(['online', 'focus', 'rest', 'away', 'offline'])

export const PEER_STATE_KEYS = ['deviceId', 'name', 'seal', 'titleM', 'titleF', 'status', 'deltaM', 'deltaF']

const FORBIDDEN_KEYS = [
    'content',
    'note',
    'notes',
    'diary',
    'diaries',
    'items',
    'target',
    'targetValue',
    'frequency',
    'ledger',
    'ledgerEntries',
    'entries',
    'passHash',
    'passSalt',
    'passphrase',
    'backup',
    'snapshot',
    'snapshots',
    'history',
    'trend',
    'title',
    'emoji',
    'tagIds',
    'intensity'
]

const ROOM_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'

export const FRIEND_CODE_LENGTH = 6
export const FRIEND_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'

export function normalizeFriendCode(code) {
    return typeof code === 'string' ? code.trim().toUpperCase() : ''
}

export function isValidFriendCode(code) {
    const normalized = normalizeFriendCode(code)
    return normalized.length === FRIEND_CODE_LENGTH && /^[A-Z0-9]+$/.test(normalized)
}

export function envelopeError(raw, maxBytes = 4096) {
    if (Buffer.byteLength(raw, 'utf8') > maxBytes) return 'MESSAGE_TOO_LARGE'
    let msg
    try {
        msg = JSON.parse(raw)
    } catch {
        return 'MESSAGE_INVALID_JSON'
    }
    if (typeof msg !== 'object' || msg === null || Array.isArray(msg)) return 'MESSAGE_INVALID'
    if (!Number.isInteger(msg.v)) return 'MESSAGE_INVALID_VERSION'
    if (typeof msg.type !== 'string' || !MESSAGE_TYPES.has(msg.type)) return 'MESSAGE_UNKNOWN_TYPE'
    if (typeof msg.ts !== 'number') return 'MESSAGE_INVALID_TS'
    if (!Number.isInteger(msg.seq)) return 'MESSAGE_INVALID_SEQ'
    if (typeof msg.payload !== 'object' || msg.payload === null || Array.isArray(msg.payload)) return 'MESSAGE_INVALID_PAYLOAD'
    return null
}

export function peerStateError(payload) {
    if (typeof payload !== 'object' || payload === null) return 'PEER_STATE_INVALID'
    for (const key of Object.keys(payload)) {
        if (FORBIDDEN_KEYS.includes(key)) return 'PEER_STATE_FORBIDDEN_FIELD'
        if (!PEER_STATE_KEYS.includes(key)) return 'PEER_STATE_UNKNOWN_FIELD'
    }
    if (typeof payload.deviceId !== 'string' || payload.deviceId.length < 1 || payload.deviceId.length > 128) return 'PEER_STATE_DEVICE'
    if (typeof payload.name !== 'string' || payload.name.length > 64) return 'PEER_STATE_NAME'
    if (payload.seal !== undefined && typeof payload.seal !== 'string') return 'PEER_STATE_SEAL'
    if (payload.titleM !== undefined && typeof payload.titleM !== 'string') return 'PEER_STATE_TITLE'
    if (payload.titleF !== undefined && typeof payload.titleF !== 'string') return 'PEER_STATE_TITLE'
    if (!PEER_STATUS.has(payload.status)) return 'PEER_STATE_STATUS'
    for (const key of ['deltaM', 'deltaF']) {
        if (!Number.isFinite(payload[key]) || payload[key] < 0) return 'PEER_STATE_DELTA'
    }
    return null
}

export function isValidRoomCode(code) {
    return typeof code === 'string' && /^[A-Z0-9]{6,8}$/.test(code)
}

export function roomJoinError(payload) {
    if (typeof payload !== 'object' || payload === null) return 'ROOM_JOIN_INVALID'
    if (!isValidRoomCode(payload.roomCode)) return 'ROOM_CODE_INVALID'
    if (payload.passphrase !== undefined && typeof payload.passphrase !== 'string') return 'ROOM_PASSPHRASE_INVALID'
    return null
}

export function generateRoomCode(random = Math.random) {
    const body = Array.from({ length: 5 }, () => ROOM_ALPHABET[Math.floor(random() * ROOM_ALPHABET.length)]).join('')
    const sum = [...body].reduce((acc, ch) => acc + ROOM_ALPHABET.indexOf(ch), 0)
    return body + ROOM_ALPHABET[sum % ROOM_ALPHABET.length]
}

export function computeBoard(peers) {
    return peers
        .map((peer) => ({
            deviceId: peer.deviceId,
            name: peer.name,
            seal: peer.seal,
            titleM: peer.titleM,
            titleF: peer.titleF,
            deltaM: peer.deltaM,
            deltaF: peer.deltaF,
            status: peer.status
        }))
        .sort((a, b) => b.deltaM - a.deltaM || b.deltaF - a.deltaF || a.name.localeCompare(b.name))
}

export function roomCreateError(payload) {
    if (typeof payload !== 'object' || payload === null) return 'ROOM_CREATE_INVALID'
    if (payload.passphrase !== undefined && (typeof payload.passphrase !== 'string' || payload.passphrase.length > 64)) return 'ROOM_PASSPHRASE_INVALID'
    return null
}
export function friendAddError(payload) {
    if (typeof payload !== 'object' || payload === null) return 'FRIEND_ADD_INVALID'
    if (typeof payload.friendCode !== 'string' || payload.friendCode.trim().length < 1 || payload.friendCode.length > 32) return 'FRIEND_CODE_INVALID'
    return null
}

export function friendRequestError(payload) {
    if (typeof payload !== 'object' || payload === null) return 'FRIEND_REQUEST_INVALID'
    if (!isValidFriendCode(payload.friendCode)) return 'FRIEND_CODE_INVALID'
    return null
}

export function friendRequestActionError(payload) {
    if (typeof payload !== 'object' || payload === null) return 'FRIEND_REQUEST_INVALID'
    if (typeof payload.fromDeviceId !== 'string' || payload.fromDeviceId.length < 1 || payload.fromDeviceId.length > 128) return 'FRIEND_DEVICE_INVALID'
    return null
}

export function friendRemoveError(payload) {
    if (typeof payload !== 'object' || payload === null) return 'FRIEND_REMOVE_INVALID'
    if (typeof payload.deviceId !== 'string' || payload.deviceId.length < 1 || payload.deviceId.length > 128) return 'FRIEND_DEVICE_INVALID'
    return null
}

export function friendInviteError(payload) {
    if (typeof payload !== 'object' || payload === null) return 'FRIEND_INVITE_INVALID'
    if (typeof payload.toDeviceId !== 'string' || payload.toDeviceId.length < 1 || payload.toDeviceId.length > 128) return 'FRIEND_DEVICE_INVALID'
    if (payload.roomCode !== undefined && !isValidRoomCode(payload.roomCode)) return 'ROOM_CODE_INVALID'
    return null
}
export function chatError(payload) {
    if (typeof payload !== 'object' || payload === null) return 'CHAT_INVALID'
    if (typeof payload.text !== 'string' || payload.text.trim().length < 1 || payload.text.length > 500) return 'CHAT_TEXT_INVALID'
    return null
}

export function announceError(payload) {
    if (typeof payload !== 'object' || payload === null) return 'ANNOUNCE_INVALID'
    if (typeof payload.text !== 'string' || payload.text.length > 200) return 'ANNOUNCE_TEXT_INVALID'
    return null
}

export function roomMemberError(payload) {
    if (typeof payload !== 'object' || payload === null) return 'MEMBER_INVALID'
    if (typeof payload.deviceId !== 'string' || payload.deviceId.length < 1 || payload.deviceId.length > 128) return 'MEMBER_DEVICE_INVALID'
    return null
}
export function focusStartError(payload) {
    if (typeof payload !== 'object' || payload === null) return 'FOCUS_INVALID'
    const minutes = payload.plannedMinutes
    if (typeof minutes !== 'number' || !Number.isFinite(minutes) || minutes < 1 || minutes > 180) return 'FOCUS_MINUTES_INVALID'
    return null
}

export function teamGoalError(payload) {
    if (typeof payload !== 'object' || payload === null) return 'TEAM_GOAL_INVALID'
    const target = payload.targetMinutes
    if (typeof target !== 'number' || !Number.isFinite(target) || target < 0 || target > 100000) return 'TEAM_TARGET_INVALID'
    return null
}
export function cheerError(payload) {
    if (typeof payload !== 'object' || payload === null) return 'CHEER_INVALID'
    if (typeof payload.toDeviceId !== 'string' || payload.toDeviceId.length < 1 || payload.toDeviceId.length > 128) return 'CHEER_DEVICE_INVALID'
    if (payload.kind !== 'like' && payload.kind !== 'flower') return 'CHEER_KIND_INVALID'
    return null
}
export function verdictCardError(payload) {
    if (typeof payload !== 'object' || payload === null) return 'VERDICT_INVALID'
    if (typeof payload.cardId !== 'string' || payload.cardId.length < 1 || payload.cardId.length > 128) return 'VERDICT_CARD_INVALID'
    return null
}