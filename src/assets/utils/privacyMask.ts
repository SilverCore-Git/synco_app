// Mode confidentialité (Réglages > Apparence) : ce qui s'affiche à l'écran est réduit
// pour pouvoir le partager sans tout dévoiler. Exposé dans les gabarits par main.ts
// ($p pour les personnes, $pf pour les fichiers).

/** Nom de fichier masqué : première lettre puis « … » (« Rapport-2026.pdf » → « R… »). */
export function maskFileName(name: string): string {
    const first = name.trim().charAt(0);
    return first ? `${first.toUpperCase()}…` : name;
}
