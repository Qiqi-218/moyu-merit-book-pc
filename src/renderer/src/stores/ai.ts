import { ref } from 'vue'
import { defineStore } from 'pinia'
import { postAi, getAi } from '@/web/aiClient'
import type { AiSource } from '@/web/aiClient'
import type { PersonaKey, PersonaTraits } from '@shared/types/models'

type LoadingKind = '' | 'verdict' | 'weekly' | 'ask' | 'daily' | 'persona'

export const useAiStore = defineStore('ai', () => {
    const verdictText = ref('')
    const verdictSource = ref<AiSource>('')
    const weeklyText = ref('')
    const askText = ref('')
    const askHistory = ref<Array<{ question: string; answer: string }>>([])
    const persona = ref<PersonaKey>('empathy')
    const traits = ref<PersonaTraits | null>(null)
    const dailyText = ref('')
    const dailySource = ref<AiSource>('')
    const dailyDate = ref('')
    const loading = ref<LoadingKind>('')
    const error = ref('')

    async function loadPersona(): Promise<void> {
        const result = await getAi('/api/ai/persona')
        if (result.ok && result.data) {
            if (result.data.persona) persona.value = result.data.persona
            if (result.data.traits) traits.value = result.data.traits
        }
    }

    async function setPersona(next: PersonaKey): Promise<boolean> {
        loading.value = 'persona'
        error.value = ''
        const result = await postAi('/api/ai/persona', { persona: next })
        loading.value = ''
        if (result.ok && result.data) {
            persona.value = result.data.persona ?? next
            if (result.data.traits) traits.value = result.data.traits
            return true
        }
        error.value = result.error?.message ?? '口吻切换未完成，请稍后再试'
        return false
    }

    async function daily(): Promise<void> {
        loading.value = 'daily'
        error.value = ''
        const result = await postAi('/api/ai/daily')
        loading.value = ''
        if (result.ok && result.data) {
            dailyText.value = result.data.text ?? ''
            dailySource.value = result.data.source ?? 'ai'
            dailyDate.value = result.data.date ?? ''
            if (result.data.persona) persona.value = result.data.persona
            if (result.data.traits) traits.value = result.data.traits
        } else {
            error.value = result.error?.message ?? 'AI 暂时没有回应，稍后再试'
        }
    }

    async function runVerdict(): Promise<void> {
        loading.value = 'verdict'
        error.value = ''
        const result = await postAi('/api/ai/verdict')
        loading.value = ''
        if (result.ok && result.data) {
            verdictText.value = result.data.text ?? ''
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
        if (result.ok && result.data) weeklyText.value = result.data.text ?? ''
        else error.value = result.error?.message ?? 'AI 暂时没有回应，稍后再试'
    }

    async function ask(question: string): Promise<void> {
        loading.value = 'ask'
        error.value = ''
        const result = await postAi('/api/ai/ask', { question })
        loading.value = ''
        if (result.ok && result.data) {
            askText.value = result.data.text ?? ''
            askHistory.value = [{ question, answer: result.data.text ?? '' }, ...askHistory.value].slice(0, 3)
        } else {
            error.value = result.error?.message ?? 'AI 暂时没有回应，稍后再试'
        }
    }

    return {
        verdictText,
        verdictSource,
        weeklyText,
        askText,
        askHistory,
        persona,
        traits,
        dailyText,
        dailySource,
        dailyDate,
        loading,
        error,
        loadPersona,
        setPersona,
        daily,
        runVerdict,
        runWeekly,
        ask
    }
})