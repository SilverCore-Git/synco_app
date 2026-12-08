import { useResource } from '@/services/adminPrivacy';
import type { PrivacyAlert } from '@/services/adminPrivacy';
import { usePrivacy } from './usePrivacy';

export function useAlerts() {
    const { call } = usePrivacy();
    return useResource(async () => (await call<{ alerts: PrivacyAlert[] }>('/alerts')).alerts);
}
