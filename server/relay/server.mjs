import http from 'node:http'
import https from 'node:https'
import fs from 'node:fs'
import crypto from 'node:crypto'
import { WebSocketServer } from 'ws'
import { loadConfig } from './config.mjs'
import { RelayStore } from './lib/store.mjs'
import {
    PROTOCOL_VERSION,
    envelopeError,
    peerStateError,
    roomJoinError,
    roomCreateError,
    friendRequestError,
    friendRequestActionError,
    normalizeFriendCode,
    isValidFriendCode,
    friendRemoveError,
    friendInviteError,
    chatError,
    announceError,
    roomMemberError,
    focusStartError,
    teamGoalError,
    cheerError,
    verdictCardError,
    generateRoomCode,
    computeBoard
} from './lib/protocol.mjs'

const config = loadConfig()
const store = new RelayStore(config.dbPath)
const startedAt = Date.now()

const conns = new Map()
const ipConnections = new Map()
const createWindows = new Map()
const registerWindows = new Map()
const graceTimers = new Map()
const profiles = new Map()
const friendCodes = new Map()

const announcements = new Map()
const roomFocus = new Map()
const roomTeam = new Map()
const roomCheers = new Map()
const roomVerdicts = new Map()
const roomConsensus = new Map()
let closing = false

function log(event) {
    process.stdout.write(`${JSON.stringify({ t: new Date().toISOString(), ...event })}\n`)
}

function maskId(id) {
    return id ? crypto.createHash('sha256').update(id).digest('hex').slice(0, 8) : '-'
}

function hashPass(pass) {
    return crypto.createHash('sha256').update(`moyu-relay:${pass}`).digest('hex')
}

function tokenOf(deviceId) {
    return crypto.createHmac('sha256', config.tokenSecret).update(deviceId).digest('hex')
}

function rateOk(bucket, key, limit) {
    const now = Date.now()
    const arr = (bucket.get(key) ?? []).filter((t) => now - t < 3600_000)
    if (arr.length >= limit) {
        bucket.set(key, arr)
        return false
    }
    arr.push(now)
    bucket.set(key, arr)
    return true
}

function send(ws, type, payload) {
    if (ws.readyState === 1) ws.send(JSON.stringify({ v: PROTOCOL_VERSION, type, ts: Date.now(), seq: 0, payload }))
}

function sendErr(ws, code, message) {
    send(ws, 'error', { code, message })
}

function illegal(ws, state, code) {
    state.invalidCount += 1
    sendErr(ws, code, '消息不合法')
    if (state.invalidCount >= 10) ws.close()
}

function roomConns(roomCode) {
    const list = []
    for (const [ws, state] of conns) if (state.roomCode === roomCode && ws.readyState === 1) list.push(ws)
    return list
}

function broadcast(roomCode, type, payload) {
    const raw = JSON.stringify({ v: PROTOCOL_VERSION, type, ts: Date.now(), seq: 0, payload })
    for (const ws of roomConns(roomCode)) ws.send(raw)
}

function rosterPayload(code) {
    return { roomCode: code, members: store.getMembers(code).map((m) => ({ deviceId: m.device_id, joinedAt: m.joined_at })) }
}

function boardPayload(code) {
    const peers = store.getPeerStates(code).map((r) => ({
        deviceId: r.device_id,
        name: r.name,
        seal: r.seal,
        titleM: r.title_m,
        titleF: r.title_f,
        deltaM: r.delta_m,
        deltaF: r.delta_f,
        status: r.status
    }))
    return { rows: computeBoard(peers) }
}

function pushRosterBoard(code) {
    broadcast(code, 'roster', rosterPayload(code))
    broadcast(code, 'board', boardPayload(code))
}

function shareCardsPayload(code) {
    return store.getShareCards(code).map((r) => ({
        deviceId: r.device_id,
        name: r.name,
        seal: r.seal,
        titleM: r.title_m,
        titleF: r.title_f,
        verdictText: r.verdict_text,
        createdAt: r.created_at
    }))
}

function recordProfile(deviceId, patch) {
    const prev = profiles.get(deviceId) ?? {}
    profiles.set(deviceId, {
        name: typeof patch.name === 'string' ? patch.name.slice(0, 64) : prev.name ?? '修行者',
        seal: typeof patch.seal === 'string' ? patch.seal.slice(0, 32) : prev.seal ?? null,
        titleM: typeof patch.titleM === 'string' ? patch.titleM.slice(0, 32) : prev.titleM ?? null,
        titleF: typeof patch.titleF === 'string' ? patch.titleF.slice(0, 32) : prev.titleF ?? null
    })
}

function isOnline(deviceId) {
    for (const [socket, other] of conns) if (other.deviceId === deviceId && socket.readyState === 1) return true
    return false
}

function friendsPayload(deviceId) {
    const ids = store.listFriends(deviceId)
    return ids.map((id) => {
        const device = store.getDevice(id) ?? {}
        const profile = profiles.get(id) ?? {}
        const online = isOnline(id)
        return {
            deviceId: id,
            name: profile.name ?? device.name ?? '修行者',
            seal: profile.seal ?? device.seal ?? null,
            titleM: profile.titleM ?? null,
            titleF: profile.titleF ?? null,
            friendCode: device.friend_code ?? null,
            online,
            status: online ? 'online' : 'offline'
        }
    })
}

function pushToDevice(deviceId, type, payload) {
    let delivered = false
    for (const [socket, other] of conns) {
        if (other.deviceId === deviceId && socket.readyState === 1) {
            send(socket, type, payload)
            delivered = true
        }
    }
    return delivered
}

function sendFriendList(deviceId) {
    pushToDevice(deviceId, 'friend-list', { friends: friendsPayload(deviceId) })
}

function friendRequestsPayload(deviceId) {
    return store.listFriendRequests(deviceId).map((r) => {
        const profile = profiles.get(r.from_device_id) ?? {}
        return {
            fromDeviceId: r.from_device_id,
            name: profile.name ?? r.name ?? '修行者',
            seal: profile.seal ?? r.seal ?? null,
            titleM: profile.titleM ?? null,
            titleF: profile.titleF ?? null,
            friendCode: r.friend_code ?? null,
            createdAt: r.created_at,
            updatedAt: r.updated_at
        }
    })
}

function sendFriendRequestList(deviceId) {
    pushToDevice(deviceId, 'friend-request-list', { requests: friendRequestsPayload(deviceId) })
}

function clearGrace(deviceId) {
    const timer = graceTimers.get(deviceId)
    if (timer) {
        clearTimeout(timer)
        graceTimers.delete(deviceId)
    }
}

function leaveRoom(deviceId, roomCode, reason) {
    clearGrace(deviceId)
    const room = store.getRoom(roomCode)
    if (!room) return
    store.removeMember(roomCode, deviceId)
    const remaining = store.getMembers(roomCode)
    if (remaining.length === 0) {
        broadcast(roomCode, 'room-dissolved', { roomCode, reason })
        store.dissolveRoom(roomCode)
        log({ event: 'room_dissolved', code: roomCode, reason })
        return
    }
    if (room.host_device_id === deviceId) {
        store.transferHost(roomCode, remaining[0].device_id)
        log({ event: 'host_transfer', code: roomCode, to: maskId(remaining[0].device_id) })
    }
    pushRosterBoard(roomCode)
}

function onHello(ws, state, payload) {
    if (state.deviceId) return sendErr(ws, 'ALREADY_REGISTERED', '本连接已注册')
    if (typeof payload.deviceId !== 'string' || payload.deviceId.length < 1 || payload.deviceId.length > 128) {
        return sendErr(ws, 'HELLO_INVALID', '设备标识不正确')
    }
    const existing = store.getDevice(payload.deviceId)
    if (!existing && !rateOk(registerWindows, payload.deviceId, config.limits.registerPerHour)) {
        return sendErr(ws, 'REGISTER_RATE_LIMIT', '注册过于频繁，请稍后再试')
    }
    state.deviceId = payload.deviceId
    state.name = typeof payload.name === 'string' ? payload.name.slice(0, 64) : '修行者'
    const seal = typeof payload.seal === 'string' ? payload.seal.slice(0, 32) : null

    let candidate = ''
    if (typeof payload.friendCode === 'string' && payload.friendCode.trim()) {
        const normalized = normalizeFriendCode(payload.friendCode)
        if (isValidFriendCode(normalized)) candidate = normalized
        else sendErr(ws, 'FRIEND_CODE_INVALID', '修行号需为 6 位字母或数字')
    } else if (existing && existing.friend_code) {
        candidate = existing.friend_code
    }

    let friendCodeToStore = null
    if (candidate) {
        const onlineOwner = friendCodes.get(candidate)
        const storedRow = store.findDeviceByFriendCode(candidate)
        const conflict = (onlineOwner && onlineOwner !== state.deviceId) || (storedRow && storedRow.device_id !== state.deviceId)
        if (conflict) {
            log({ level: 'warn', event: 'friend_code_conflict', device: maskId(state.deviceId) })
        } else {
            friendCodeToStore = candidate
            friendCodes.set(candidate, state.deviceId)
        }
    }

    store.upsertDevice({
        deviceId: payload.deviceId,
        name: state.name,
        seal,
        friendCode: friendCodeToStore
    })
    recordProfile(state.deviceId, { name: state.name, seal })
    send(ws, 'welcome', { token: tokenOf(payload.deviceId), protocolVersion: PROTOCOL_VERSION, serverTime: Date.now() })
    sendFriendList(state.deviceId)
    sendFriendRequestList(state.deviceId)
    log({ event: 'hello', device: maskId(payload.deviceId) })
}

function onCreate(ws, state, payload) {
    if (!state.deviceId) return sendErr(ws, 'NOT_REGISTERED', '请先注册设备')
    const err = roomCreateError(payload)
    if (err) return sendErr(ws, err, '建房参数不正确')
    if (store.deviceRoom(state.deviceId)) return sendErr(ws, 'ALREADY_IN_ROOM', '你已在房间中，请先退出')
    if (!rateOk(createWindows, state.deviceId, config.limits.createPerHour)) return sendErr(ws, 'CREATE_RATE_LIMIT', '建房过于频繁，请稍后再试')
    if (store.countRooms() >= config.limits.maxRooms) return sendErr(ws, 'SERVER_BUSY', '服务繁忙，请稍后再试')
    let code = generateRoomCode()
    let guard = 0
    while (store.getRoom(code) && guard < 20) {
        code = generateRoomCode()
        guard += 1
    }
    store.createRoom({ code, hostDeviceId: state.deviceId, passHash: payload.passphrase ? hashPass(payload.passphrase) : null })
    store.addMember(code, state.deviceId)
    state.roomCode = code
    pushRosterBoard(code)
    log({ event: 'room_create', code, host: maskId(state.deviceId) })
}

function onJoin(ws, state, payload) {
    if (!state.deviceId) return sendErr(ws, 'NOT_REGISTERED', '请先注册设备')
    const err = roomJoinError(payload)
    if (err) return sendErr(ws, err, '房间码不正确')
    if (store.deviceRoom(state.deviceId)) return sendErr(ws, 'ALREADY_IN_ROOM', '你已在房间中，请先退出')
    const room = store.getRoom(payload.roomCode)
    if (!room || room.status === 'dissolved') return sendErr(ws, 'ROOM_NOT_FOUND', '房间不存在或已解散')
    if (store.memberCount(payload.roomCode) >= config.limits.maxMembers) return sendErr(ws, 'ROOM_FULL', '房间已满')
    if (room.pass_hash && hashPass(payload.passphrase ?? '') !== room.pass_hash) return sendErr(ws, 'ROOM_PASSPHRASE_WRONG', '房间口令不正确')
    store.addMember(payload.roomCode, state.deviceId)
    store.touchRoom(payload.roomCode)
    state.roomCode = payload.roomCode
    clearGrace(state.deviceId)
    pushRosterBoard(payload.roomCode)
    send(ws, 'roster', rosterPayload(payload.roomCode))
    send(ws, 'board', boardPayload(payload.roomCode))
    for (const card of shareCardsPayload(payload.roomCode)) send(ws, 'share-card', card)
    log({ event: 'room_join', code: payload.roomCode, device: maskId(state.deviceId) })
}

function onLeave(ws, state, payload) {
    if (!state.deviceId || !state.roomCode) return sendErr(ws, 'NOT_IN_ROOM', '你不在任何房间')
    const code = state.roomCode
    const room = store.getRoom(code)
    const dissolve = Boolean(payload && payload.dissolve)
    if (dissolve && room && room.host_device_id === state.deviceId) {
        broadcast(code, 'room-dissolved', { roomCode: code, reason: 'host' })
        store.dissolveRoom(code)
        for (const [, other] of conns) if (other.roomCode === code) other.roomCode = null
        log({ event: 'room_dissolved', code, reason: 'host' })
    } else {
        leaveRoom(state.deviceId, code, 'leave')
        state.roomCode = null
    }
    send(ws, 'roster', { roomCode: null, members: [] })
}

function onPeerState(ws, state, payload) {
    if (!state.deviceId || !state.roomCode) return sendErr(ws, 'NOT_IN_ROOM', '你不在任何房间')
    if (payload.deviceId !== state.deviceId) return sendErr(ws, 'PEER_STATE_MISMATCH', '设备标识不一致')
    const err = peerStateError(payload)
    if (err) return sendErr(ws, err, '状态字段不合法')
    const now = Date.now()
    if (now - state.lastStateAt < config.limits.stateMinIntervalMs) return
    state.lastStateAt = now
    store.setPeerState({
        deviceId: payload.deviceId,
        roomCode: state.roomCode,
        name: typeof payload.name === 'string' ? payload.name.slice(0, 64) : state.name,
        seal: typeof payload.seal === 'string' ? payload.seal.slice(0, 32) : null,
        titleM: typeof payload.titleM === 'string' ? payload.titleM.slice(0, 32) : null,
        titleF: typeof payload.titleF === 'string' ? payload.titleF.slice(0, 32) : null,
        status: payload.status,
        deltaM: Math.max(0, payload.deltaM),
        deltaF: Math.max(0, payload.deltaF)
    }, now)
    recordProfile(state.deviceId, { name: payload.name, seal: payload.seal, titleM: payload.titleM, titleF: payload.titleF })
    store.touchRoom(state.roomCode, now)
    broadcast(state.roomCode, 'peer-state', {
        deviceId: payload.deviceId,
        name: payload.name,
        seal: payload.seal,
        titleM: payload.titleM,
        titleF: payload.titleF,
        status: payload.status,
        deltaM: payload.deltaM,
        deltaF: payload.deltaF
    })
    broadcast(state.roomCode, 'board', boardPayload(state.roomCode))
}

function onFriendRequest(ws, state, payload) {
    if (!state.deviceId) return sendErr(ws, 'NOT_REGISTERED', '请先注册设备')
    const err = friendRequestError(payload)
    if (err) return sendErr(ws, err, '修行号不正确')
    const code = normalizeFriendCode(payload.friendCode)
    let target = friendCodes.get(code) ?? null
    if (!target) {
        const row = store.findDeviceByFriendCode(code)
        if (row) target = row.device_id
    }
    if (!target) return sendErr(ws, 'FRIEND_NOT_FOUND', '没有找到该修行号对应的道友')
    if (target === state.deviceId) return sendErr(ws, 'FRIEND_SELF', '不能添加自己为好友')
    if (store.listFriends(state.deviceId).includes(target)) return sendErr(ws, 'ALREADY_FRIEND', '你们已经是好友')
    if (!store.hasFriendRequest(state.deviceId, target)) {
        store.addFriendRequest(state.deviceId, target)
        const device = store.getDevice(state.deviceId) ?? {}
        const profile = profiles.get(state.deviceId) ?? {}
        pushToDevice(target, 'friend-request', {
            fromDeviceId: state.deviceId,
            fromName: profile.name ?? device.name ?? state.name ?? '修行者',
            fromSeal: profile.seal ?? device.seal ?? null,
            fromFriendCode: device.friend_code ?? null,
            fromTitleM: profile.titleM ?? null,
            fromTitleF: profile.titleF ?? null
        })
        log({ event: 'friend_request', from: maskId(state.deviceId), to: maskId(target) })
    }
    sendFriendRequestList(state.deviceId)
}

function onFriendRequestList(ws, state) {
    if (!state.deviceId) return sendErr(ws, 'NOT_REGISTERED', '请先注册设备')
    sendFriendRequestList(state.deviceId)
}

function onFriendRequestAccept(ws, state, payload) {
    if (!state.deviceId) return sendErr(ws, 'NOT_REGISTERED', '请先注册设备')
    const err = friendRequestActionError(payload)
    if (err) return sendErr(ws, err, '参数不正确')
    const fromId = payload.fromDeviceId
    if (!store.hasFriendRequest(fromId, state.deviceId)) return sendErr(ws, 'FRIEND_REQUEST_NOT_FOUND', '好友申请不存在')
    store.addFriendship(fromId, state.deviceId)
    store.removeFriendRequest(fromId, state.deviceId)
    sendFriendList(state.deviceId)
    sendFriendList(fromId)
    sendFriendRequestList(state.deviceId)
    sendFriendRequestList(fromId)
    log({ event: 'friend_request_accept', from: maskId(fromId), to: maskId(state.deviceId) })
}

function onFriendRequestReject(ws, state, payload) {
    if (!state.deviceId) return sendErr(ws, 'NOT_REGISTERED', '请先注册设备')
    const err = friendRequestActionError(payload)
    if (err) return sendErr(ws, err, '参数不正确')
    const fromId = payload.fromDeviceId
    store.removeFriendRequest(fromId, state.deviceId)
    sendFriendRequestList(state.deviceId)
    sendFriendRequestList(fromId)
    log({ event: 'friend_request_reject', from: maskId(fromId), to: maskId(state.deviceId) })
}

function onFriendRemove(ws, state, payload) {
    if (!state.deviceId) return sendErr(ws, 'NOT_REGISTERED', '请先注册设备')
    const err = friendRemoveError(payload)
    if (err) return sendErr(ws, err, '参数不正确')
    const target = payload.deviceId
    store.removeFriendship(state.deviceId, target)
    sendFriendList(state.deviceId)
    sendFriendList(target)
    log({ event: 'friend_remove', a: maskId(state.deviceId), b: maskId(target) })
}

function onFriendList(ws, state) {
    if (!state.deviceId) return sendErr(ws, 'NOT_REGISTERED', '请先注册设备')
    sendFriendList(state.deviceId)
}

function onFriendInvite(ws, state, payload) {
    if (!state.deviceId) return sendErr(ws, 'NOT_REGISTERED', '请先注册设备')
    const err = friendInviteError(payload)
    if (err) return sendErr(ws, err, '邀请参数不正确')
    const target = payload.toDeviceId
    if (!store.listFriends(state.deviceId).includes(target)) return sendErr(ws, 'NOT_FRIEND', '对方还不是你的好友')
    const roomCode = payload.roomCode ?? state.roomCode
    if (!roomCode) return sendErr(ws, 'NOT_IN_ROOM', '你不在任何房间，无法邀请')
    const device = store.getDevice(state.deviceId) ?? {}
    const delivered = pushToDevice(target, 'friend-invite', {
        fromDeviceId: state.deviceId,
        fromName: state.name,
        fromFriendCode: device.friend_code ?? null,
        roomCode
    })
    if (!delivered) return sendErr(ws, 'FRIEND_OFFLINE', '对方不在线，暂时无法邀请')
    log({ event: 'friend_invite', from: maskId(state.deviceId), to: maskId(target) })
}

function onChat(ws, state, payload) {
    if (!state.deviceId || !state.roomCode) return sendErr(ws, 'NOT_IN_ROOM', '你不在任何房间')
    const err = chatError(payload)
    if (err) return sendErr(ws, err, '消息不合法')
    broadcast(state.roomCode, 'chat', { deviceId: state.deviceId, name: state.name, text: payload.text.slice(0, 500), at: Date.now() })
}

function onAnnounce(ws, state, payload) {
    if (!state.deviceId || !state.roomCode) return sendErr(ws, 'NOT_IN_ROOM', '你不在任何房间')
    const room = store.getRoom(state.roomCode)
    if (!room || room.host_device_id !== state.deviceId) return sendErr(ws, 'NOT_HOST', '只有房主可以发布公告')
    const err = announceError(payload)
    if (err) return sendErr(ws, err, '公告不合法')
    const text = payload.text.slice(0, 200)
    announcements.set(state.roomCode, text)
    broadcast(state.roomCode, 'announce', { text, fromName: state.name })
}

function onKick(ws, state, payload) {
    if (!state.deviceId || !state.roomCode) return sendErr(ws, 'NOT_IN_ROOM', '你不在任何房间')
    const room = store.getRoom(state.roomCode)
    if (!room || room.host_device_id !== state.deviceId) return sendErr(ws, 'NOT_HOST', '只有房主可以移出成员')
    const err = roomMemberError(payload)
    if (err) return sendErr(ws, err, '参数不正确')
    const target = payload.deviceId
    if (target === state.deviceId) return sendErr(ws, 'KICK_SELF', '不能移出自己')
    const code = state.roomCode
    for (const [socket, other] of conns) {
        if (other.deviceId === target && other.roomCode === code) {
            send(socket, 'kicked', { roomCode: code })
            other.roomCode = null
        }
    }
    store.removeMember(code, target)
    pushRosterBoard(code)
    broadcast(code, 'chat', { deviceId: 'system', name: '系统', text: '有成员被房主移出了房间', at: Date.now() })
}

function onTransferHost(ws, state, payload) {
    if (!state.deviceId || !state.roomCode) return sendErr(ws, 'NOT_IN_ROOM', '你不在任何房间')
    const room = store.getRoom(state.roomCode)
    if (!room || room.host_device_id !== state.deviceId) return sendErr(ws, 'NOT_HOST', '只有房主可以转让')
    const err = roomMemberError(payload)
    if (err) return sendErr(ws, err, '参数不正确')
    const target = payload.deviceId
    if (target === state.deviceId) return sendErr(ws, 'TRANSFER_SELF', '不能转让给自己')
    store.transferHost(state.roomCode, target)
    broadcast(state.roomCode, 'host-changed', { hostDeviceId: target })
    pushRosterBoard(state.roomCode)
}

function onFocusStart(ws, state, payload) {
    if (!state.deviceId || !state.roomCode) return sendErr(ws, 'NOT_IN_ROOM', '你不在任何房间')
    const err = focusStartError(payload)
    if (err) return sendErr(ws, err, '专注时长不正确')
    const plannedSeconds = Math.round(payload.plannedMinutes * 60)
    const startedAt = Date.now()
    roomFocus.set(state.roomCode, { startedAt, plannedSeconds, byName: state.name })
    broadcast(state.roomCode, 'focus-state', { active: true, startedAt, plannedSeconds, byName: state.name })
}

function onFocusStop(ws, state) {
    if (!state.deviceId || !state.roomCode) return sendErr(ws, 'NOT_IN_ROOM', '你不在任何房间')
    const code = state.roomCode
    const focus = roomFocus.get(code)
    if (!focus) return
    const elapsed = Math.min(focus.plannedSeconds, Math.max(0, (Date.now() - focus.startedAt) / 1000))
    const team = roomTeam.get(code) ?? { minutes: 0, target: 0 }
    team.minutes = Math.round((team.minutes + elapsed / 60) * 10) / 10
    roomTeam.set(code, team)
    roomFocus.delete(code)
    broadcast(code, 'focus-state', { active: false, startedAt: 0, plannedSeconds: 0, byName: '' })
    broadcast(code, 'team-progress', { totalMinutes: team.minutes, targetMinutes: team.target })
}

function onTeamGoal(ws, state, payload) {
    if (!state.deviceId || !state.roomCode) return sendErr(ws, 'NOT_IN_ROOM', '你不在任何房间')
    const room = store.getRoom(state.roomCode)
    if (!room || room.host_device_id !== state.deviceId) return sendErr(ws, 'NOT_HOST', '只有房主可以设置组队目标')
    const err = teamGoalError(payload)
    if (err) return sendErr(ws, err, '目标不正确')
    const team = roomTeam.get(state.roomCode) ?? { minutes: 0, target: 0 }
    team.target = payload.targetMinutes
    roomTeam.set(state.roomCode, team)
    broadcast(state.roomCode, 'team-progress', { totalMinutes: team.minutes, targetMinutes: team.target })
}

function onCheer(ws, state, payload) {
    if (!state.deviceId || !state.roomCode) return sendErr(ws, 'NOT_IN_ROOM', '你不在任何房间')
    const err = cheerError(payload)
    if (err) return sendErr(ws, err, '点赞参数不正确')
    const code = state.roomCode
    const target = payload.toDeviceId
    if (target === state.deviceId) return sendErr(ws, 'CHEER_SELF', '不能给自己送花')
    if (!store.getMembers(code).some((m) => m.device_id === target)) return sendErr(ws, 'CHEER_TARGET', '对方不在房间里')
    const board = roomCheers.get(code) ?? new Map()
    const current = board.get(target) ?? { likes: 0, flowers: 0, combo: 0, lastAt: 0 }
    const now = Date.now()
    current.combo = now - current.lastAt <= 60000 ? current.combo + 1 : 1
    current.lastAt = now
    if (payload.kind === 'flower') current.flowers += 1
    else current.likes += 1
    board.set(target, current)
    roomCheers.set(code, board)
    broadcast(code, 'cheer', { fromDeviceId: state.deviceId, fromName: state.name, toDeviceId: target, kind: payload.kind, combo: current.combo })
    const rows = [...board.entries()]
        .map(([deviceId, c]) => ({ deviceId, name: profiles.get(deviceId)?.name ?? '修行者', likes: c.likes, flowers: c.flowers, combo: c.combo }))
        .sort((a, b) => b.likes + b.flowers - (a.likes + a.flowers))
    broadcast(code, 'cheer-board', { rows })
}

function buildRoomReport(code) {
    const peers = store.getPeerStates(code).map((r) => ({
        deviceId: r.device_id,
        name: r.name,
        titleM: r.title_m,
        titleF: r.title_f,
        deltaM: r.delta_m,
        deltaF: r.delta_f,
        status: r.status
    }))
    const team = roomTeam.get(code) ?? { minutes: 0, target: 0 }
    let cheerTop = null
    const cheers = roomCheers.get(code)
    if (cheers) {
        for (const [deviceId, c] of cheers) {
            const total = c.likes + c.flowers
            if (!cheerTop || total > cheerTop.total) cheerTop = { name: profiles.get(deviceId)?.name ?? '修行者', total }
        }
    }
    const wall = roomVerdicts.get(code)
    return {
        members: peers,
        totalM: Math.round(peers.reduce((sum, p) => sum + p.deltaM, 0) * 10) / 10,
        totalF: Math.round(peers.reduce((sum, p) => sum + p.deltaF, 0) * 10) / 10,
        teamMinutes: team.minutes,
        teamTarget: team.target,
        cheerTop,
        verdictCount: wall ? wall.size : 0
    }
}

function onRoomReportRequest(ws, state) {
    if (!state.deviceId || !state.roomCode) return sendErr(ws, 'NOT_IN_ROOM', '你不在任何房间')
    broadcast(state.roomCode, 'room-report', buildRoomReport(state.roomCode))
}

function broadcastVerdictBoard(code) {
    const wall = roomVerdicts.get(code)
    const cards = wall ? [...wall.values()].sort((a, b) => b.likes - a.likes) : []
    broadcast(code, 'verdict-board', { cards })
}

function onVerdictLike(ws, state, payload) {
    if (!state.deviceId || !state.roomCode) return sendErr(ws, 'NOT_IN_ROOM', '你不在任何房间')
    const err = verdictCardError(payload)
    if (err) return sendErr(ws, err, '参数不正确')
    const wall = roomVerdicts.get(state.roomCode)
    const card = wall ? wall.get(payload.cardId) : null
    if (!card) return sendErr(ws, 'VERDICT_NOT_FOUND', '判词不存在')
    card.likes += 1
    broadcastVerdictBoard(state.roomCode)
}

function onVerdictConsensus(ws, state, payload) {
    if (!state.deviceId || !state.roomCode) return sendErr(ws, 'NOT_IN_ROOM', '你不在任何房间')
    const room = store.getRoom(state.roomCode)
    if (!room || room.host_device_id !== state.deviceId) return sendErr(ws, 'NOT_HOST', '只有房主可以定共识判词')
    const err = verdictCardError(payload)
    if (err) return sendErr(ws, err, '参数不正确')
    const wall = roomVerdicts.get(state.roomCode)
    const card = wall ? wall.get(payload.cardId) : null
    if (!card) return sendErr(ws, 'VERDICT_NOT_FOUND', '判词不存在')
    roomConsensus.set(state.roomCode, { cardId: card.cardId, verdictText: card.verdictText, byName: state.name })
    broadcast(state.roomCode, 'verdict-consensus', { cardId: card.cardId, verdictText: card.verdictText, byName: state.name })
}

function onShareCard(ws, state, payload) {
    if (!state.deviceId || !state.roomCode) return sendErr(ws, 'NOT_IN_ROOM', '你不在任何房间')
    const verdictText = typeof payload.verdictText === 'string' ? payload.verdictText.slice(0, 500) : ''
    if (!verdictText) return sendErr(ws, 'SHARE_INVALID', '判词内容为空')
    const card = {
        roomCode: state.roomCode,
        deviceId: state.deviceId,
        name: typeof payload.name === 'string' ? payload.name.slice(0, 64) : state.name,
        seal: typeof payload.seal === 'string' ? payload.seal.slice(0, 32) : null,
        titleM: typeof payload.titleM === 'string' ? payload.titleM.slice(0, 32) : null,
        titleF: typeof payload.titleF === 'string' ? payload.titleF.slice(0, 32) : null,
        verdictText
    }
    const cardId = crypto.randomUUID()
    store.setShareCard(card)
    store.touchRoom(state.roomCode)
    const wall = roomVerdicts.get(state.roomCode) ?? new Map()
    wall.set(cardId, { cardId, deviceId: card.deviceId, name: card.name, titleM: card.titleM, titleF: card.titleF, verdictText: card.verdictText, createdAt: Date.now(), likes: 0 })
    roomVerdicts.set(state.roomCode, wall)
    broadcast(state.roomCode, 'share-card', {
        cardId,
        deviceId: card.deviceId,
        name: card.name,
        seal: card.seal,
        titleM: card.titleM,
        titleF: card.titleF,
        verdictText: card.verdictText,
        createdAt: Date.now()
    })
    broadcastVerdictBoard(state.roomCode)
    log({ event: 'share_card', device: maskId(state.deviceId) })
}

function onShareOffer(ws, state, payload) {
    if (!state.deviceId || !state.roomCode) return sendErr(ws, 'NOT_IN_ROOM', '你不在任何房间')
    const target = typeof payload.toDeviceId === 'string' ? payload.toDeviceId : ''
    for (const [targetWs, other] of conns) {
        if (other.deviceId === target && other.roomCode === state.roomCode && targetWs.readyState === 1) {
            send(targetWs, 'share-offer', { fromDeviceId: state.deviceId, name: state.name })
        }
    }
}

function onMessage(ws, state, data) {
    const now = Date.now()
    state.msgTimes = state.msgTimes.filter((t) => now - t < 1000)
    if (state.msgTimes.length >= config.limits.msgPerSec) {
        sendErr(ws, 'RATE_LIMIT', '消息过于频繁')
        ws.close()
        return
    }
    state.msgTimes.push(now)

    const raw = data.toString()
    const err = envelopeError(raw, config.limits.maxMessageBytes)
    if (err) return illegal(ws, state, err)
    const msg = JSON.parse(raw)
    switch (msg.type) {
        case 'hello':
            return onHello(ws, state, msg.payload)
        case 'room-create':
            return onCreate(ws, state, msg.payload)
        case 'room-join':
            return onJoin(ws, state, msg.payload)
        case 'room-leave':
            return onLeave(ws, state, msg.payload)
        case 'peer-state':
            return onPeerState(ws, state, msg.payload)
        case 'share-card':
            return onShareCard(ws, state, msg.payload)
        case 'share-offer':
            return onShareOffer(ws, state, msg.payload)
        case 'friend-add':
        case 'friend-request':
            return onFriendRequest(ws, state, msg.payload)
        case 'friend-request-list':
            return onFriendRequestList(ws, state)
        case 'friend-request-accept':
            return onFriendRequestAccept(ws, state, msg.payload)
        case 'friend-request-reject':
            return onFriendRequestReject(ws, state, msg.payload)
        case 'friend-list':
            return onFriendList(ws, state)
        case 'friend-remove':
            return onFriendRemove(ws, state, msg.payload)
        case 'friend-invite':
            return onFriendInvite(ws, state, msg.payload)
        case 'chat':
            return onChat(ws, state, msg.payload)
        case 'announce':
            return onAnnounce(ws, state, msg.payload)
        case 'kick':
            return onKick(ws, state, msg.payload)
        case 'transfer-host':
            return onTransferHost(ws, state, msg.payload)
        case 'focus-start':
            return onFocusStart(ws, state, msg.payload)
        case 'focus-stop':
            return onFocusStop(ws, state)
        case 'team-goal':
            return onTeamGoal(ws, state, msg.payload)
        case 'cheer':
            return onCheer(ws, state, msg.payload)
        case 'verdict-like':
            return onVerdictLike(ws, state, msg.payload)
        case 'verdict-consensus':
            return onVerdictConsensus(ws, state, msg.payload)
        case 'room-report-request':
            return onRoomReportRequest(ws, state)
        case 'ping':
            return send(ws, 'pong', {})
        default:
            return illegal(ws, state, 'MESSAGE_UNKNOWN_TYPE')
    }
}

function onClose(ws, state) {
    const count = ipConnections.get(state.ip) ?? 1
    if (count <= 1) ipConnections.delete(state.ip)
    else ipConnections.set(state.ip, count - 1)
    conns.delete(ws)
    if (state.deviceId) {
        let stillOnline = false
        for (const [socket, other] of conns) {
            if (other.deviceId === state.deviceId && socket.readyState === 1) {
                stillOnline = true
                break
            }
        }
        if (!stillOnline) {
            for (const [code, owner] of friendCodes) if (owner === state.deviceId) friendCodes.delete(code)
        }
    }
    if (!state.deviceId || !state.roomCode) return
    const code = state.roomCode
    const last = store.getPeerStates(code).find((r) => r.device_id === state.deviceId)
    broadcast(code, 'peer-state', {
        deviceId: state.deviceId,
        name: last?.name ?? state.name,
        seal: last?.seal ?? null,
        titleM: last?.title_m ?? null,
        titleF: last?.title_f ?? null,
        status: 'offline',
        deltaM: last?.delta_m ?? 0,
        deltaF: last?.delta_f ?? 0
    })
    const timer = setTimeout(() => {
        graceTimers.delete(state.deviceId)
        leaveRoom(state.deviceId, code, 'timeout')
    }, config.limits.disconnectGraceMs)
    if (typeof timer.unref === 'function') timer.unref()
    graceTimers.set(state.deviceId, timer)
}

function requestHandler(req, res) {
    if (req.url === '/healthz') {
        let dbOk = true
        let rooms = 0
        try {
            rooms = store.countRooms()
        } catch {
            dbOk = false
        }
        res.writeHead(dbOk ? 200 : 503, { 'content-type': 'application/json' })
        res.end(JSON.stringify({
            status: dbOk ? 'ok' : 'degraded',
            rooms: dbOk ? rooms : null,
            connections: conns.size,
            uptimeSec: Math.round((Date.now() - startedAt) / 1000),
            db: dbOk ? 'ok' : 'error'
        }))
        return
    }
    res.writeHead(404, { 'content-type': 'text/plain' })
    res.end('not found')
}

const server = config.tlsCert && config.tlsKey
    ? https.createServer({ cert: fs.readFileSync(config.tlsCert), key: fs.readFileSync(config.tlsKey) }, requestHandler)
    : http.createServer(requestHandler)

const wss = new WebSocketServer({ server, path: config.wsPath, maxPayload: config.limits.maxMessageBytes })

wss.on('connection', (ws, req) => {
    const forwarded = config.trustProxy && typeof req.headers['x-forwarded-for'] === 'string'
        ? req.headers['x-forwarded-for'].split(',')[0].trim()
        : ''
    const ip = forwarded || req.socket.remoteAddress || 'unknown'
    if ((ipConnections.get(ip) ?? 0) >= config.limits.maxConnPerIp) {
        sendErr(ws, 'TOO_MANY_CONNECTIONS', '连接数过多，请稍后再试')
        ws.close()
        return
    }
    ipConnections.set(ip, (ipConnections.get(ip) ?? 0) + 1)
    const state = { ip, deviceId: null, name: null, roomCode: null, msgTimes: [], lastStateAt: 0, invalidCount: 0 }
    conns.set(ws, state)
    ws.on('message', (data) => {
        try {
            onMessage(ws, state, data)
        } catch (error) {
            log({ event: 'handler_error', message: String(error?.message ?? error) })
            ws.close()
        }
    })
    ws.on('close', () => onClose(ws, state))
    ws.on('error', () => undefined)
})

function startIdleSweeper() {
    const timer = setInterval(() => {
        const now = Date.now()
        for (const room of store.listRooms()) {
            const online = roomConns(room.code).length > 0
            if (!online && now - room.idle_at > config.limits.idleRoomMinutes * 60000) {
                broadcast(room.code, 'room-dissolved', { roomCode: room.code, reason: 'idle' })
                store.dissolveRoom(room.code)
                log({ event: 'room_dissolved', code: room.code, reason: 'idle' })
            }
        }
    }, 60_000)
    if (typeof timer.unref === 'function') timer.unref()
}

function shutdown(signal) {
    if (closing) return
    closing = true
    log({ event: 'shutdown', signal })
    try {
        wss.close()
    } catch {
        /* ignore */
    }
    try {
        server.close(() => {
            try {
                store.close()
            } catch {
                /* ignore */
            }
            process.exit(0)
        })
    } catch {
        process.exit(0)
    }
    const force = setTimeout(() => process.exit(0), 3000)
    if (typeof force.unref === 'function') force.unref()
}

process.on('SIGTERM', () => shutdown('SIGTERM'))
process.on('SIGINT', () => shutdown('SIGINT'))

if (process.env.NODE_ENV === 'production' && (!config.tokenSecret || config.tokenSecret === 'dev-secret-change-me')) {
    console.error('生产环境必须设置 TOKEN_SECRET')
    process.exit(1)
}

if (process.env.NODE_ENV === 'production' && !config.trustProxy) {
    log({ level: 'warn', event: 'trust_proxy_disabled', message: '若经 Caddy/Nginx 反代，应设置 TRUST_PROXY=1 以正确识别客户端 IP' })
}

server.listen(config.port, config.host, () => {
    log({ event: 'listen', host: config.host, port: config.port, tls: Boolean(config.tlsCert && config.tlsKey), wsPath: config.wsPath })
})
startIdleSweeper()