import { onUnmounted, ref } from 'vue'

export type AmbientKind = 'off' | 'rain' | 'stream' | 'white'

export const AMBIENT_KINDS: AmbientKind[] = ['off', 'rain', 'stream', 'white']

export const AMBIENT_LABELS: Record<AmbientKind, string> = {
    off: '静音',
    rain: '雨声',
    stream: '溪流',
    white: '白噪'
}

export function useAmbientSound() {
    const kind = ref<AmbientKind>('off')
    const volume = ref(0.45)

    let audio: AudioContext | null = null
    let source: AudioBufferSourceNode | null = null
    let filter: BiquadFilterNode | null = null
    let gain: GainNode | null = null
    let lfo: OscillatorNode | null = null
    let lfoGain: GainNode | null = null

    function ensureContext(): AudioContext {
        if (!audio) {
            const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
            if (!Ctor) throw new Error('当前环境不支持 AudioContext')
            audio = new Ctor()
        }
        return audio
    }

    function makeNoise(context: AudioContext): AudioBuffer {
        const length = context.sampleRate * 2
        const buffer = context.createBuffer(1, length, context.sampleRate)
        const data = buffer.getChannelData(0)
        for (let index = 0; index < length; index += 1) {
            data[index] = Math.random() * 2 - 1
        }
        return buffer
    }

    function stopSource(): void {
        if (source) {
            try {
                source.stop()
            } catch {
                /* 已停止时忽略 */
            }
            source.disconnect()
            source = null
        }
        if (lfo) {
            try {
                lfo.stop()
            } catch {
                /* 已停止时忽略 */
            }
            lfo.disconnect()
            lfo = null
        }
        if (lfoGain) {
            lfoGain.disconnect()
            lfoGain = null
        }
        if (filter) {
            filter.disconnect()
            filter = null
        }
        if (gain) {
            gain.disconnect()
            gain = null
        }
    }

    async function start(next: Exclude<AmbientKind, 'off'>): Promise<void> {
        const context = ensureContext()
        try {
            if (context.state !== 'running') await context.resume()
        } catch (error) {
            console.error('[ambient] resume', error)
        }
        stopSource()

        source = context.createBufferSource()
        source.buffer = makeNoise(context)
        source.loop = true

        gain = context.createGain()
        gain.gain.value = volume.value

        filter = context.createBiquadFilter()
        if (next === 'rain') {
            filter.type = 'lowpass'
            filter.frequency.value = 4500
            filter.Q.value = 0.5
        } else if (next === 'stream') {
            filter.type = 'bandpass'
            filter.frequency.value = 900
            filter.Q.value = 0.7
        } else {
            filter.type = 'lowpass'
            filter.frequency.value = 9000
        }

        source.connect(filter)
        filter.connect(gain)
        gain.connect(context.destination)
        source.start()

        if (next === 'rain' || next === 'stream') {
            lfo = context.createOscillator()
            lfo.frequency.value = next === 'rain' ? 0.15 : 0.55
            lfoGain = context.createGain()
            lfoGain.gain.value = next === 'rain' ? 0.04 : 0.08
            lfo.connect(lfoGain)
            lfoGain.connect(gain.gain)
            lfo.start()
        }
    }

    async function setKind(next: AmbientKind): Promise<void> {
        kind.value = next
        if (next === 'off') {
            stopSource()
            return
        }
        try {
            await start(next)
        } catch (error) {
            console.error('[ambient] start', error)
        }
    }

    function setVolume(value: number): void {
        volume.value = Math.min(1, Math.max(0, value))
        if (gain) gain.gain.value = volume.value
    }

    onUnmounted(() => {
        stopSource()
        if (audio) {
            void audio.close()
            audio = null
        }
    })

    return { kind, volume, setKind, setVolume }
}