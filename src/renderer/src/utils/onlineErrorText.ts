export function onlineErrorText(code: string, message?: string): string {
    switch (code) {
        case 'ALREADY_FRIEND':
            return '已经是道友'
        case 'FRIEND_NOT_FOUND':
            return '没有找到这个修行号'
        case 'FRIEND_SELF':
            return '不能添加自己'
        case 'FRIEND_CODE_INVALID':
            return '修行号格式不对'
        case 'FRIEND_OFFLINE':
            return '对方当前不在线'
        case 'NOT_FRIEND':
            return '对方还不是你的道友'
        case 'FRIEND_REQUEST_NOT_FOUND':
            return '这条申请已经处理过了'
        default:
            return message || '操作没有完成，请稍后重试'
    }
}