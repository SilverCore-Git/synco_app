import useSettingsItem from '@/composables/useSettingsItem';
import { maskFileName } from '@/assets/utils/privacyMask';

/** Version script de `$pf` (main.ts), pour les toasts et messages construits en code. */
export default function usePrivacyMask() {
    const { Item: privacyMode } = useSettingsItem('privacyMode', false);
    const pf = (name: string): string => (privacyMode.value ? maskFileName(name) : name);
    return { pf };
}
