import { ref } from 'vue'
import { defineStore } from 'pinia'
import { postAi } from '@/web/aiClient'
import type { AiSource } from '@/web/aiClient'

export const useAiStore = defineStore('ai', () => {
    const verdictText = ref('')
    const verdictSource = ref<AiSource>('')
    const weeklyText = ref('')
    const askText = ref('')
    const askHistory = ref<Array<{ question: string; answer: string }>>([])
    const loading = ref<'' | 'verdict' | 'weekly' | 'ask'>('')
    const error = ref('')

    async function runVerdict(): Promise<void> {
        loading.value = 'verdict'
        error.value = ''
        const result = await postAi('/api/ai/verdict')
        loading.value = ''
        if (result.ok && result.data) {
            verdictText.value = result.data.text
            verdictSource.value = result.data.source ?? 'ai'
        } else {
            error.value = result.error?.message ?? 'AI 暂时没有回应，稍后再试'
        }
    }

    async function runWeekly(): Promise<void> {
        loading.value = 'weekly'
        error.value = ''
        const result = await postAi('/api/ai/weekly')
        loading.value = ''
        if (result.ok && result.data) weeklyText.value = result.data.text
        else error.value = result.error?.message ?? 'AI 暂时没有回应，稍后再试'
    }

    async function ask(question: string): Promise<void> {
        loading.value = 'ask'
        error.value = ''
        const result = await postAi('/api/ai/ask', { question })
        loading.value = ''
        if (result.ok && result.data) {
            askText.value = result.data.text
            askHistory.value = [{ question, answer: result.data.text }, ...askHistory.value].slice(0, 3)
        } else {
            error.value = result.error?.message ?? 'AI 暂时没有回应，稍后再试'
        }
    }

    return { verdictText, verdictSource, weeklyText, askText, askHistory, loading, error, runVerdict, runWeekly, ask }
})