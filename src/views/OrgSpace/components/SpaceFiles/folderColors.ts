// Teintes des dossiers (Folder.color), partagées par FolderCard, FolderRefCard et la ligne de création.
export const FOLDER_COLOR_TEXT: Record<string, string> = {
    yellow: 'text-yellow-500',
    blue:   'text-blue-500',
    red:    'text-red-500',
    green:  'text-green-500',
    purple: 'text-purple-500',
    pink:   'text-pink-500',
};

export const FOLDER_COLOR_BG: Record<string, string> = {
    yellow: 'bg-yellow-500/10',
    blue:   'bg-blue-500/10',
    red:    'bg-red-500/10',
    green:  'bg-green-500/10',
    purple: 'bg-purple-500/10',
    pink:   'bg-pink-500/10',
};

/** Classes texte + fond d'une vignette de dossier ; jaune par défaut. */
export const folderTint = (color?: string | null) => {
    const c = color && FOLDER_COLOR_TEXT[color] ? color : 'yellow';
    return [FOLDER_COLOR_TEXT[c], FOLDER_COLOR_BG[c]];
};
