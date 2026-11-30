export function loadConfig(env = process.env) {
    return {
        port: Number(env.PORT ?? 8080),
        host: env.HOST ?? '0.0.0.0',
        wsPath: env.WS_PATH ?? '/ws',
        dbPath: env.DB_PATH ?? './data/relay.db',
        tokenSecret: (env.TOKEN_SECRET ?? '').trim() || 'dev-secret-change-me',
        trustProxy: env.TRUST_PROXY === '1',
        protocolVersion: 1,
        tlsCert: env.TLS_CERT ?? '',
        tlsKey: env.TLS_KEY ?? '',
        limits: {
            maxRooms: Number(env.MAX_ROOMS ?? 100),
            maxMembers: Number(env.MAX_MEMBERS ?? 8),
            maxConnPerIp: Number(env.MAX_CONN_PER_IP ?? 5),
            msgPerSec: Number(env.MSG_PER_SEC ?? 10),
            stateMinIntervalMs: Number(env.STATE_MIN_INTERVAL_MS ?? 2000),
            createPerHour: Number(env.CREATE_PER_HOUR ?? 3),
            registerPerHour: Number(env.REGISTER_PER_HOUR ?? 5),
            maxMessageBytes: Number(env.MAX_MESSAGE_BYTES ?? 4096),
            idleRoomMinutes: Number(env.IDLE_ROOM_MINUTES ?? 30),
            disconnectGraceMs: Number(env.DISCONNECT_GRACE_MS ?? 60000)
        }
    }
}