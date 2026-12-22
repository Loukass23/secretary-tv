import type { Lang } from "./api.ts";

const en = {
  accounts: "Accounts", family: "Family", activity: "Activity", me: "My login",
  "sign-in": "Sign in", "sign-out": "Sign out", username: "Username", password: "Password", name: "Name", language: "Language",
  save: "Save", cancel: "Cancel", close: "Close", saved: "Saved", retry: "Try again", loading: "Loading…", copy: "Copy link", copied: "Copied",
  "username-hint": "Small letters, digits, dot, dash. At least 2.", "password-hint": "At least 10 characters.",
  "welcome": "Welcome, {name}", "welcome-text": "Choose how you will sign in.", "create-login": "Create my login",
  "reset-title": "New password", "reset-text": "For {name}. Your other devices will be signed out.", "set-password": "Set password",
  "link-account": "Link an account", "link-title": "Link a Nuvio account", "link-text": "Name it so the family recognises it, for example “Home” or “Grandma”.",
  "account-name": "Account name", continue: "Continue",
  "approve-title": "Approve on Nuvio", "approve-text": "The account's owner scans this code, or opens the link, signs in to Nuvio and approves. No password comes here.",
  "open-link": "Open the link", waiting: "Waiting for approval…",
  "pending-linked": "Linked.", "pending-expired": "The code ran out. Start again for a new one.", "pending-refused": "The sign-in was cancelled on Nuvio.",
  "pending-other-account": "That was a different Nuvio account, so nothing was changed. Sign in to the right one and try again.", "pending-failed": "Nuvio did not finish the sign-in. Try again.",
  "no-accounts": "No account linked yet", "no-accounts-admin": "Link the first one to see its profiles, addons and collections here.", "no-accounts-member": "Ask the person who invited you to assign your profile.",
  "state-ok": "Linked", "state-signed-out": "Needs linking again", "state-unreachable": "Nuvio did not answer",
  "signed-out-text": "Nuvio ended this session, or the account was unlinked.", "unreachable-text": "The account is still linked. Try again in a moment.",
  "link-again": "Link again", refresh: "Refresh", "read-at": "Read at {time}",
  addons: "Addons", plugins: "Plugins", collections: "Collections", keys: "Service keys", library: "Saved", "in-progress": "In progress", watched: "Watched",
  "shared-with-1": "Uses profile 1's", none: "None", unknown: "Could not be read", off: "off", pin: "PIN", folders: "{n} folders", folder: "1 folder", profile: "Profile {n}",
  backups: "Backups", "back-up-now": "Back up now", "backing-up": "Backing up…", "no-backups": "No backup yet. One is made every night while the account is linked.",
  "backups-text": "Made every night and kept 14 days. The ones you make stay until you delete them.", nightly: "Nightly", manual: "By hand", download: "Download",
  "download-warning": "The file holds addon addresses, which often contain personal keys. Keep it private.", delete: "Delete", "delete-backup": "Delete this backup? It cannot be brought back.",
  manage: "Manage", rename: "Rename", unlink: "Unlink", "unlink-confirm": "Unlink “{name}”? The manager signs out of it. Its backups stay here, and nothing changes on Nuvio.",
  "remove-account": "Remove", "remove-confirm": "Remove “{name}” and all its backups from the manager? This cannot be undone. Nothing changes on Nuvio.",
  members: "Members", invite: "Invite someone", "invite-title": "Invite someone", role: "Role", admin: "Admin", member: "Member",
  "role-admin-text": "Sees and manages every account", "role-member-text": "Sees only their own profiles",
  "create-invite": "Create the link", "invite-ready": "Send this link to {name}", "invite-ready-text": "It works once, for 7 days. Anyone who has it can use it.",
  invites: "Waiting for", "invite-until": "Link works until {date}", "cancel-invite": "Cancel", "reset-pending": "New password for {name}",
  you: "you", assign: "Choose profiles", "assign-title": "Profiles of {name}", "assign-text": "{name} sees these and nothing else.", "assigned-count": "{n} profiles", "assigned-one": "1 profile", "assigned-none": "No profile yet", "all-profiles": "Every account",
  "assign-empty": "Link an account first.",
  "reset-password": "New password link", "remove-member": "Remove", "remove-member-confirm": "Remove {name}? They can no longer sign in. Their Nuvio profiles stay as they are.",
  "current-password": "Current password", "new-password": "New password", "change-password": "Change password", "password-changed": "Password changed. Your other devices are signed out.",
  "no-activity": "Nothing yet",
  "event-joined": "joined", "event-linked": "linked {detail}", "event-unlinked": "unlinked {detail}", "event-removed-account": "removed {detail}", "event-backed-up": "backed up {detail}",
  "event-downloaded-backup": "downloaded a backup of {detail}", "event-deleted-backup": "deleted a backup of {detail}", "event-backup-failed": "could not back up {detail}",
  "event-invited": "invited {detail}", "event-reset-password": "made a new password link for {detail}", "event-assigned": "changed the profiles of {detail}", "event-removed-member": "removed {detail}",
  "error-offline": "The manager cannot be reached. Check your connection.", "error-server": "Something went wrong on the manager. Try again.", "error-nuvio": "Nuvio did not answer. Try again in a moment.",
  "error-wrong-login": "Wrong username or password.", "error-too-many": "Too many tries. Wait 15 minutes.", "error-signed-out": "You are signed out.", "error-bad-origin": "Open the manager at its own address.",
  "error-invite-gone": "This link was already used or has run out. Ask for a new one.", "error-bad-name": "Enter a name of up to 40 characters.", "error-bad-username": "Use 2 to 30 small letters, digits, dots or dashes.",
  "error-username-taken": "That username is taken.", "error-bad-password": "Use at least 10 characters.", "error-wrong-password": "The current password is not right.",
  "error-last-admin": "The last admin cannot be removed.", "error-still-linked": "Unlink the account first.", "error-not-found": "It no longer exists. Refresh the page.",
  "error-admins-only": "Only an admin can do that.", "error-bad-request": "That was not understood. Refresh the page and try again.", "error-bad-role": "Choose a role.",
};
export type Key = keyof typeof en;

const fr: Record<Key, string> = {
  accounts: "Comptes", family: "Famille", activity: "Activité", me: "Mon accès",
  "sign-in": "Se connecter", "sign-out": "Se déconnecter", username: "Identifiant", password: "Mot de passe", name: "Nom", language: "Langue",
  save: "Enregistrer", cancel: "Annuler", close: "Fermer", saved: "Enregistré", retry: "Réessayer", loading: "Chargement…", copy: "Copier le lien", copied: "Copié",
  "username-hint": "Minuscules, chiffres, point, tiret. Au moins 2.", "password-hint": "Au moins 10 caractères.",
  "welcome": "Bienvenue, {name}", "welcome-text": "Choisissez comment vous connecter.", "create-login": "Créer mon accès",
  "reset-title": "Nouveau mot de passe", "reset-text": "Pour {name}. Vos autres appareils seront déconnectés.", "set-password": "Valider le mot de passe",
  "link-account": "Lier un compte", "link-title": "Lier un compte Nuvio", "link-text": "Donnez-lui un nom que la famille reconnaît, par exemple « Maison » ou « Mamie ».",
  "account-name": "Nom du compte", continue: "Continuer",
  "approve-title": "Approuver sur Nuvio", "approve-text": "Le titulaire du compte scanne ce code ou ouvre le lien, se connecte à Nuvio et approuve. Aucun mot de passe n'arrive ici.",
  "open-link": "Ouvrir le lien", waiting: "En attente d'approbation…",
  "pending-linked": "Compte lié.", "pending-expired": "Le code a expiré. Recommencez pour en obtenir un nouveau.", "pending-refused": "La connexion a été annulée sur Nuvio.",
  "pending-other-account": "C'était un autre compte Nuvio, rien n'a donc été modifié. Connectez-vous au bon compte et réessayez.", "pending-failed": "Nuvio n'a pas terminé la connexion. Réessayez.",
  "no-accounts": "Aucun compte lié", "no-accounts-admin": "Liez le premier pour voir ici ses profils, addons et collections.", "no-accounts-member": "Demandez à la personne qui vous a invité de vous attribuer votre profil.",
  "state-ok": "Lié", "state-signed-out": "À lier de nouveau", "state-unreachable": "Nuvio n'a pas répondu",
  "signed-out-text": "Nuvio a mis fin à cette session, ou le compte a été délié.", "unreachable-text": "Le compte est toujours lié. Réessayez dans un instant.",
  "link-again": "Lier de nouveau", refresh: "Actualiser", "read-at": "Lu à {time}",
  addons: "Addons", plugins: "Plugins", collections: "Collections", keys: "Clés de services", library: "Enregistrés", "in-progress": "En cours", watched: "Vus",
  "shared-with-1": "Ceux du profil 1", none: "Aucun", unknown: "Lecture impossible", off: "désactivé", pin: "Code PIN", folders: "{n} dossiers", folder: "1 dossier", profile: "Profil {n}",
  backups: "Sauvegardes", "back-up-now": "Sauvegarder", "backing-up": "Sauvegarde…", "no-backups": "Aucune sauvegarde. Il y en a une chaque nuit tant que le compte est lié.",
  "backups-text": "Faites chaque nuit et gardées 14 jours. Celles que vous faites restent jusqu'à ce que vous les supprimiez.", nightly: "Nocturne", manual: "Manuelle", download: "Télécharger",
  "download-warning": "Le fichier contient les adresses des addons, qui incluent souvent des clés personnelles. Gardez-le privé.", delete: "Supprimer", "delete-backup": "Supprimer cette sauvegarde ? Elle ne pourra pas être récupérée.",
  manage: "Gérer", rename: "Renommer", unlink: "Délier", "unlink-confirm": "Délier « {name} » ? Le gestionnaire s'en déconnecte. Ses sauvegardes restent ici et rien ne change sur Nuvio.",
  "remove-account": "Retirer", "remove-confirm": "Retirer « {name} » et toutes ses sauvegardes du gestionnaire ? C'est définitif. Rien ne change sur Nuvio.",
  members: "Membres", invite: "Inviter quelqu'un", "invite-title": "Inviter quelqu'un", role: "Rôle", admin: "Admin", member: "Membre",
  "role-admin-text": "Voit et gère tous les comptes", "role-member-text": "Ne voit que ses propres profils",
  "create-invite": "Créer le lien", "invite-ready": "Envoyez ce lien à {name}", "invite-ready-text": "Il fonctionne une fois, pendant 7 jours. Toute personne qui l'a peut l'utiliser.",
  invites: "En attente", "invite-until": "Lien valable jusqu'au {date}", "cancel-invite": "Annuler", "reset-pending": "Nouveau mot de passe pour {name}",
  you: "vous", assign: "Choisir les profils", "assign-title": "Profils de {name}", "assign-text": "{name} voit ceux-ci et rien d'autre.", "assigned-count": "{n} profils", "assigned-one": "1 profil", "assigned-none": "Aucun profil", "all-profiles": "Tous les comptes",
  "assign-empty": "Liez d'abord un compte.",
  "reset-password": "Lien de nouveau mot de passe", "remove-member": "Retirer", "remove-member-confirm": "Retirer {name} ? Cette personne ne pourra plus se connecter. Ses profils Nuvio restent tels quels.",
  "current-password": "Mot de passe actuel", "new-password": "Nouveau mot de passe", "change-password": "Changer le mot de passe", "password-changed": "Mot de passe changé. Vos autres appareils sont déconnectés.",
  "no-activity": "Rien pour l'instant",
  "event-joined": "a rejoint la famille", "event-linked": "a lié {detail}", "event-unlinked": "a délié {detail}", "event-removed-account": "a retiré {detail}", "event-backed-up": "a sauvegardé {detail}",
  "event-downloaded-backup": "a téléchargé une sauvegarde de {detail}", "event-deleted-backup": "a supprimé une sauvegarde de {detail}", "event-backup-failed": "n'a pas pu sauvegarder {detail}",
  "event-invited": "a invité {detail}", "event-reset-password": "a créé un lien de nouveau mot de passe pour {detail}", "event-assigned": "a modifié les profils de {detail}", "event-removed-member": "a retiré {detail}",
  "error-offline": "Le gestionnaire est injoignable. Vérifiez votre connexion.", "error-server": "Un problème est survenu sur le gestionnaire. Réessayez.", "error-nuvio": "Nuvio n'a pas répondu. Réessayez dans un instant.",
  "error-wrong-login": "Identifiant ou mot de passe incorrect.", "error-too-many": "Trop d'essais. Attendez 15 minutes.", "error-signed-out": "Vous êtes déconnecté.", "error-bad-origin": "Ouvrez le gestionnaire à sa propre adresse.",
  "error-invite-gone": "Ce lien a déjà servi ou a expiré. Demandez-en un nouveau.", "error-bad-name": "Entrez un nom de 40 caractères au plus.", "error-bad-username": "Utilisez 2 à 30 minuscules, chiffres, points ou tirets.",
  "error-username-taken": "Cet identifiant est déjà pris.", "error-bad-password": "Utilisez au moins 10 caractères.", "error-wrong-password": "Le mot de passe actuel est incorrect.",
  "error-last-admin": "Le dernier admin ne peut pas être retiré.", "error-still-linked": "Déliez d'abord le compte.", "error-not-found": "Cet élément n'existe plus. Actualisez la page.",
  "error-admins-only": "Seul un admin peut faire cela.", "error-bad-request": "Demande non comprise. Actualisez la page et réessayez.", "error-bad-role": "Choisissez un rôle.",
};

export const TEXTS: Record<Lang, Record<Key, string>> = { en, fr };

export function translator(lang: Lang) {
  const t = (key: Key, values: Record<string, string | number> = {}) => TEXTS[lang][key].replace(/\{(\w+)\}/g, (_, k: string) => String(values[k] ?? ""));
  const locale = lang === "fr" ? "fr-FR" : "en-GB";
  const known = (key: string): key is Key => key in en;
  return {
    t,
    lang,
    /** An API error code in words. */
    error: (code: string) => t(known(`error-${code}`) ? (`error-${code}` as Key) : "error-server"),
    event: (action: string, detail: string) => (known(`event-${action}`) ? t(`event-${action}` as Key, { detail }) : action),
    date: (ms: number) => new Date(ms).toLocaleString(locale, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }),
    day: (ms: number) => new Date(ms).toLocaleDateString(locale, { day: "numeric", month: "long" }),
    time: (ms: number) => new Date(ms).toLocaleTimeString(locale, { hour: "2-digit", minute: "2-digit" }),
    number: (n: number) => n.toLocaleString(locale),
  };
}
export type I18n = ReturnType<typeof translator>;

export const browserLang = (): Lang => (typeof navigator !== "undefined" && navigator.language?.toLowerCase().startsWith("fr") ? "fr" : "en");
