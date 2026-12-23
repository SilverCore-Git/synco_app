// L'écran est-il réellement regardé en ce moment ? Calculé par useAppPresence (onglet visible, fenêtre active,
// activité récente sur web/bureau ; appli au premier plan sur mobile), lu par useWSocket qui le renvoie au serveur
// à chaque (re)connexion. Le serveur s'en sert pour ne pas envoyer de push sur les autres appareils d'un message
// arrivé dans le salon ou le MP ouvert ici (synco_api presence.isWatchingRoom). N'a aucun effet sur le statut.
// Module sans dépendance : useWSocket et useAppPresence l'importent tous deux sans import circulaire.

let attentive = false;

export const isAttentive = (): boolean => attentive;

/** Retourne true si la valeur a changé. */
export const setAttentive = (value: boolean): boolean => {
    if (value === attentive) return false;
    attentive = value;
    return true;
};
