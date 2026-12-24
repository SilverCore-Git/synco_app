<template>

    <!-- Mini fenêtre Synco (rail des orgs, liste des salons, discussion) peinte avec
         les couleurs réelles d'une palette : style.css les pose sur [data-palette-preview]. -->
    <span class="mini-window" :data-palette-preview="palette" aria-hidden="true">
        <span class="mini-rail">
            <span class="mini-org active" />
            <span class="mini-org" />
            <span class="mini-org" />
        </span>
        <span class="mini-side">
            <span class="mini-line w-3/4" />
            <span class="mini-line mini-line-active w-2/3" />
            <span class="mini-line w-1/2" />
            <span class="mini-line w-2/3" />
        </span>
        <span class="mini-chat">
            <span class="mini-msg">
                <span class="mini-avatar" />
                <span class="flex-1 space-y-1">
                    <span class="mini-line w-1/3 strong" />
                    <span class="mini-line w-5/6" />
                </span>
            </span>
            <span class="mini-msg">
                <span class="mini-avatar accent" />
                <span class="flex-1 space-y-1">
                    <span class="mini-line w-1/4 strong" />
                    <span class="mini-line w-2/3" />
                </span>
            </span>
            <span class="mini-input"><span class="mini-send" /></span>
        </span>
    </span>

</template>

<script setup lang="ts">

defineProps<{
    /** `<thème>-<palette>`, ex. `dark-graphite`, `light-pierre`. */
    palette: string;
}>();

</script>

<style scoped>

.mini-window {
    position: absolute;
    inset: 0;
    display: flex;
    background: var(--bg);
    color: var(--text);
}

.mini-rail {
    width: 13%;
    background: var(--bg);
    border-right: 1px solid var(--border-color);
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 6%;
    padding-top: 8%;
}
.mini-org {
    width: 58%;
    aspect-ratio: 1;
    border-radius: 30%;
    background: color-mix(in srgb, var(--text) 16%, transparent);
}
.mini-org.active { background: var(--primary); }

.mini-side {
    width: 27%;
    background: var(--bg);
    border-right: 1px solid var(--border-color);
    display: flex;
    flex-direction: column;
    gap: 9%;
    padding: 10% 8%;
}
.mini-chat {
    flex: 1;
    display: flex;
    flex-direction: column;
    gap: 10%;
    padding: 9% 7% 7%;
    background: var(--bg3);
}
.mini-msg {
    display: flex;
    gap: 8%;
    align-items: flex-start;
}
.mini-avatar {
    flex: none;
    width: 14%;
    aspect-ratio: 1;
    border-radius: 999px;
    background: color-mix(in srgb, var(--text) 16%, transparent);
}
.mini-avatar.accent { background: var(--primary); opacity: .85; }
.mini-line {
    display: block;
    height: 4px;
    border-radius: 2px;
    background: color-mix(in srgb, var(--text) 16%, transparent);
}
.mini-line.strong { background: var(--text2); }
.mini-line-active { background: var(--primary); opacity: .9; }
.mini-input {
    margin-top: auto;
    height: 14%;
    border-radius: 999px;
    background: var(--bg2);
    border: 1px solid var(--border-color);
    display: flex;
    justify-content: flex-end;
    align-items: center;
    padding-right: 3%;
}
.mini-send {
    height: 60%;
    aspect-ratio: 1;
    border-radius: 999px;
    background: var(--primary);
}

</style>
