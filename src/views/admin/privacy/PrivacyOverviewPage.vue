<template>
    <div class="space-y-6">
        <AlertBanner :alerts="alerts" />
        <OverviewTable />
        <MonitoringPanel :alerts="alerts.data.value ?? []" />
    </div>
</template>

<script setup lang="ts">
import { onBeforeUnmount, onMounted } from 'vue';
import { useAlerts } from './alerts';
import AlertBanner from './AlertBanner.vue';
import MonitoringPanel from './MonitoringPanel.vue';
import OverviewTable from './OverviewTable.vue';

const alerts = useAlerts();
let timer: ReturnType<typeof setInterval> | undefined;
onMounted(() => { void alerts.load(); timer = setInterval(() => void alerts.load(), 60_000); });
onBeforeUnmount(() => clearInterval(timer));
</script>
