import type { Component } from 'vue'
import MoodHappy from '@/components/icons/MoodHappy.vue'
import MoodCalm from '@/components/icons/MoodCalm.vue'
import MoodAnxious from '@/components/icons/MoodAnxious.vue'
import MoodTired from '@/components/icons/MoodTired.vue'
import MoodLonely from '@/components/icons/MoodLonely.vue'
import MoodExpect from '@/components/icons/MoodExpect.vue'
import MoodWarm from '@/components/icons/MoodWarm.vue'

const EMOTION_ICONS: Record<string, Component> = {
    'emotion-happy': MoodHappy,
    'emotion-calm': MoodCalm,
    'emotion-anxious': MoodAnxious,
    'emotion-tired': MoodTired,
    'emotion-lonely': MoodLonely,
    'emotion-expect': MoodExpect,
    'emotion-warm': MoodWarm
}

const NAME_ICONS: Record<string, Component> = {
    开心: MoodHappy,
    平静: MoodCalm,
    焦虑: MoodAnxious,
    疲惫: MoodTired,
    孤独: MoodLonely,
    期待: MoodExpect,
    温暖: MoodWarm
}

export function emotionIcon(id?: string): Component {
    if (!id) return MoodCalm
    if (EMOTION_ICONS[id]) return EMOTION_ICONS[id]
    if (NAME_ICONS[id]) return NAME_ICONS[id]
    return MoodCalm
}