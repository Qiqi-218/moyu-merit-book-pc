export function isWebPlatform(): boolean {
    return document.documentElement.dataset.platform === 'web'
}