import { PERSONA_KEYS, PERSONA_LABELS } from '@shared/constants'
import type { PersonaKey, PersonaTraits } from '@shared/types/models'

export interface PersonaOption {
    value: PersonaKey
    label: string
}

export const PERSONA_OPTIONS: PersonaOption[] = PERSONA_KEYS.map((value) => ({ value, label: PERSONA_LABELS[value] }))

export function personaLabel(key: PersonaKey | undefined): string {
    if (!key) return PERSONA_LABELS.empathy
    return PERSONA_LABELS[key] ?? PERSONA_LABELS.empathy
}

export interface TraitBar {
    key: PersonaKey
    label: string
    percent: number
}

export function traitBars(traits: PersonaTraits | null): TraitBar[] {
    return PERSONA_KEYS.map((key) => ({
        key,
        label: PERSONA_LABELS[key],
        percent: Math.max(0, Math.min(100, Math.round((traits?.[key] ?? 0) * 100)))
    }))
}