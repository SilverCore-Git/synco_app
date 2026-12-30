import type { AgentMark } from '@/assets/utils/messageAuth';
export type ThreadType = 'text' | 'vocal';
export type NotificationType =
  | 'MESSAGE' | 'CALL' | 'MENTION' | 'INVITATION' | 'CUSTOM' | 'TASK_ASSIGNED'
  | 'EVENT_INVITE' | 'EVENT_RSVP' | 'EVENT_REMINDER'
  | 'CALENDAR_ACCESS_REQUEST' | 'CALENDAR_ACCESS_INVITE'
  | 'CALENDAR_ACCESS_GRANTED' | 'CALENDAR_ACCESS_DECLINED' | 'CALENDAR_ACCESS_REVOKED'
  | 'MISSED_CALL' | 'MISSED_MEET' | 'WORKSPACE_ADDED'
  | 'SUPPORT_TICKET_NEW' | 'SUPPORT_TICKET_ASSIGNED' | 'SUPPORT_TICKET_REPLY'
  | 'SUPPORT_TICKET_MENTION' | 'SUPPORT_TICKET_STATUS' | 'SUPPORT_TICKET_PRIORITY'
  | 'AI_TURN_DONE' | 'AI_AWAITING_CONFIRMATION' | 'AI_AWAITING_KEY' | 'AI_AWAITING_USER'
  | 'AI_FAILED' | 'AI_AUTONOMY_WITHDRAWN';
// export type UserStatus = 'online' | 'dnd' | 'idle' | 'offline';

export interface StoredFile {
  id: string;
  originalName: string;
  mimeType: string;
  /** Taille stockée (chiffrée). */
  size: number;
  hash?: string;
  // Tout fichier est chiffré de bout en bout (format v2), servi par
  // synco_cdn : blobId désigne son contenu, la DEK est emballée par la clé
  // d'espace, de DM ou de salon.
  blobId?: string;
  encryptedFileKey?: string;
  keyVersion?: number;
  iv?: string;
  
  ownerId: string;
  orgId: string;
  workspaceId?: string;
  messageId?: string;
  dmMessageId?: string;
  folderId?: string;

  createdAt: string | Date;
  updatedAt: string | Date;

  _count?: {
    filePermissions: number;
  };
}


export interface Thread {
  id: string;
  categoryId: string;
  index: number;
  name: string;
  ownerId: string;
  membersId: string[];
  type: ThreadType;
  isReadOnly: boolean;
  isPrivate: boolean;
  writersId: string[];
  messages?: Message[];
  hasUnread: boolean;
}

export interface Category {
  id: string;
  index: number;
  name: string;
  ownerId: string;
  membersId: string[];
  threads?: Thread[];
}

export interface Org {
  id: string;
  name: string;
  logo: string | null;
  ownerId: string;
  stats: {
    memberCount: number;
    onlineCount: number;
    /** Invitations nominatives en attente (GET /api/orgs/:orgId seulement, pour le propriétaire ou ORG_MEMBERS ; null sinon). */
    pendingInviteCount?: number | null;
  };
  /** Limites exposées par le serveur (GET /api/orgs/:orgId). */
  config?: {
    memberLimit?: number;
  };
  maxUsers: number;
  maxStorage: number | string | bigint;
  features: string[];
  activeModules?: Record<string, any>;
  home: {
    categories: Category[];
    threads: Thread[];
  };
  members?: OrgMember[];
  spaces?: WorkSpace[];
  files?: StoredFile[];
  createdAt: string | Date;
}

export interface WorkSpace {
  id: string;
  orgId: string;
  name: string;
  logo: string | null;
  ownerId: string;
  membersId: string[];
  categories: Category[];
  threads: Thread[];
  files?: StoredFile[];
}

export interface ReactionUser {
  id: string;
  name: string;
  avatarUrl?: string;
}

// Profil professionnel en blocs — cf. synco_api src/utils/userProfile.ts.
// `orgIds: null` = visible dans toutes les organisations de l'utilisateur.
export type ProfileBlockType = 'positions' | 'skills' | 'projects' | 'languages' | 'links' | 'custom';

export interface ProfilePositionItem { id: string; title: string; team?: string; since?: string; primary?: boolean }
export interface ProfileSkillItem { id: string; label: string; level?: 'notions' | 'confirme' | 'expert' }
export interface ProfileProjectItem { id: string; name: string; role?: string; description?: string; url?: string }
export interface ProfileLanguageItem { id: string; label: string; level?: 'notions' | 'professionnel' | 'courant' | 'natif' }
export interface ProfileLinkItem { id: string; label: string; url: string; icon?: string } // icon : nom Bootstrap Icons sans « bi- »
export interface ProfileCustomItem { id: string; label: string; value: string }

interface ProfileBlockBase { id: string; title?: string; orgIds: string[] | null }

export type ProfileBlock =
  | ProfileBlockBase & { type: 'positions'; items: ProfilePositionItem[] }
  | ProfileBlockBase & { type: 'skills'; items: ProfileSkillItem[] }
  | ProfileBlockBase & { type: 'projects'; items: ProfileProjectItem[] }
  | ProfileBlockBase & { type: 'languages'; items: ProfileLanguageItem[] }
  | ProfileBlockBase & { type: 'links'; items: ProfileLinkItem[] }
  | ProfileBlockBase & { type: 'custom'; items: ProfileCustomItem[] };

export interface UserProfile {
  version: 1;
  blocks: ProfileBlock[];
}

export interface User {
  id: string;
  email: string;
  name: string;
  firstName?: string;
  lastName?: string;
  pseudo?: string;
  avatarUrl?: string;
  job?: string; // Poste principal (dénormalisé depuis `profile`)
  profile?: UserProfile;
  description?: string;

  publicKey?: string; // Format JWK (string JSON)
  publicSignKey?: string; // Format JWK (string JSON) — clé d'identité ECDSA P-256, FC4 §2
  signIdentity?: { publicSignKey: string; since?: string | null }; // même clé, servie avec l'organisation, et date depuis laquelle elle peut exister
  encryptedPrivateKey?: string; // Base64
  keyIv?: string;           // Base64
  pinSalt?: string;           // String aléatoire
  encryptedSignPrivateKey?: string; // Base64, FC4 §2
  signKeyIv?: string;                // Base64, FC4 §2

  data: {
    status: string;
    [key: string]: any;
  };
  files?: StoredFile[];
  
  maxOrgs?: number;
  orgMaxUsers?: number;
  orgMaxStorage?: number | string | bigint;

  notificationPreferences?: any;

  createdAt: string | Date;
  updatedAt: string | Date;
}

/** Une ligne du relevé technique d'une erreur (mode développeur). Jamais de clé ni de contenu. */
export interface CryptoErrorDetail { label: string; value: string }

/** Erreur de chiffrement à montrer (cryptoErrors.ts). */
export interface CryptoErrorInfo {
    title: string;
    text: string;
    helpUrl: string;
    details: CryptoErrorDetail[];
}

export interface MessageReaction {
    id: string;
    messageId: string;
    userId: string;
    emoji: string;
    createdAt: string | Date;
    user?: User;
}

export interface Message {
    id: string;
    threadId: string;
    senderId: string | null;
    replyToId: string | null;
    // Provenance d'un transfert (salon -> salon) : transferId, ou (DM ->
    // salon), loose, pas d'entité à joindre (voir schema.prisma) : ce
    // pointeur ne sert qu'à "Voir l'original", jamais au contenu affiché.
    transferId: string | null;
    transferOriginDmMessageId?: string | null;
    content: string;
    nonce: string;
    iv: string | null;
    /** Version de la clé du salon sous laquelle le message est chiffré (docs/plan/14 §4.2) ; absente ou null = 1. */
    keyVersion?: number | null;
    /** Authenticité d'un message de salon (FC7), posée au déchiffrement. */
    authState?: 'legacy' | 'unsigned' | 'verified' | 'invalid';
    /** Contenu non affiché, et pourquoi. Posé UNIQUEMENT par le déchiffrement local. */
    cryptoError?: CryptoErrorInfo;
    /** Message écrit par l'agent (m3, 12 §4.3) : mention « avec Synco AI », déclaration du texte (§10.7). */
    agentMark?: AgentMark;
    edited: boolean | null;
    createdAt: string | Date;
    updatedAt: string | Date;
    reactions?: Record<string, { count: number; users: ReactionUser[] }> | MessageReaction[] | any[];

    sender?: User;
    files?: StoredFile[];

    replyMessage?: Message | null;
    replies?: Message[];
    transferMessage?: Message | null;
    transferredIn?: Message[];

    isWebhook?: boolean;
    webhookId?: string | null;
    webhookCreatorId?: string | null;
    webhookName?: string | null;
    webhookAvatar?: string | null;
    embeds?: any[];

    /** Message porteur d'un sondage : `content` en est la question (cf. composables/polls.ts). */
    isPoll?: boolean;

    /** Épinglé dans le salon (cf. usePinnedMessages.ts). */
    pinnedAt?: string | Date | null;
    pinnedById?: string | null;
}

export interface DMMessageReaction {
    id: string;
    dmMessageId: string;
    userId: string;
    emoji: string;
    createdAt: string | Date;
    user?: User;
}

export interface DMMessage {
    id: string;
    recipientId: string;
    senderId: string;
    replyToId: string | null;
    isE2EE: boolean;
  /** Posé côté client : reçu en clair, affiché avec un marqueur (audit FC7). */
  securityState?: 'plaintext';
  /** Authenticité d'un DM (FC7), posée au déchiffrement. */
  authState?: 'legacy' | 'unsigned' | 'verified' | 'invalid';
  /** Contenu non affiché, et pourquoi. Posé UNIQUEMENT par le déchiffrement local. */
  cryptoError?: CryptoErrorInfo;
  /** MP écrit par l'agent (d3, 12 §4.3) : mention « avec Synco AI ». */
  agentMark?: AgentMark;
    content: string;
    nonce: string;
    encryptedAesKey: string | null;
    selfEncryptedAesKey: string | null;
    createdAt: string | Date;
    updatedAt: string | Date;
    edited: boolean | null;
    reactions?: Record<string, { count: number; users: ReactionUser[] }> | DMMessageReaction[] | any[];

    sender?: User;
    recipient?: User;
    files?: StoredFile[];

    replyMessage?: DMMessage | null;
    replies?: DMMessage[];

    // Symétrique de Message.transferId/transferOriginDmMessageId : transferId
    // pour un transfert DM -> DM, transferOriginMessageId (loose) pour un
    // transfert salon -> DM.
    transferId?: string | null;
    transferOriginMessageId?: string | null;

    /** 'poll' : `content` est la question d'un sondage (cf. composables/polls.ts). */
    type?: 'text' | 'voice_invite' | 'poll';
    voiceInviteThreadId?: string | null;
    voiceInviteOrgId?: string | null;
    voiceInviteSpaceId?: string | null;
    voiceInviteThreadName?: string | null;

    /** Épinglé dans la conversation (cf. usePinnedMessages.ts). */
    pinnedAt?: string | Date | null;
    pinnedById?: string | null;

    // Côté client uniquement : contenu pas encore déchiffré (paliers de
    // chargement d'un historique, cf. ChatView.vue) — `content` contient
    // encore le chiffré et ne doit pas être affiché.
    decrypting?: boolean;
}

export interface OrgMember {
  id: string;
  organizationId: string;
  userId: string;
  user?: User;
  role: 'admin' | 'member' | string | null;
  memberRoles?: any[];
  createdAt: string | Date;
  updatedAt: string | Date;
}


export interface Folder {
  id: string;
  name: string;
  color?: string;
  
  orgId: string;
  workspaceId: string | null;
  
  parentId: string | null;
  
  ownerId: string;
  createdAt: Date;
  updatedAt: Date;

  organization?: Org;
  workspace?: WorkSpace | null;
  parent?: Folder | null;
  subFolders?: Folder[];
  files?: StoredFile[];

  _count?: {
    folderPermissions: number;
  };
}

export interface TodoList {
  id: string;
  title: string;
  description?: string | null;
  creatorId: string;
  creator?: User;
  assigneeId?: string | null;
  assignee?: User | null;
  spaceId?: string | null;
  space?: WorkSpace | null;
  organizationId: string;
  organization?: Org;
  tasks?: Task[];
  createdAt: string | Date;
  updatedAt: string | Date;
}

export interface Tag {
  id: string;
  name: string;
  color: string;
  creatorId: string;
}

// Métadonnées légères d'une image attachée à une tâche — les champs E2EE
// complets sont récupérés à la demande via GET /api/cdn/meta/:id (comme
// FileCard.vue le fait déjà) plutôt que dupliqués dans la charge de la tâche.
export interface TaskAttachment {
  id: string;
  originalName: string;
  mimeType: string;
  size: number;
  createdAt: string | Date;
}

// Fichier du gestionnaire de fichiers référencé par une tâche — le lien ne
// possède pas le fichier, le retirer ne le supprime jamais (voir TaskAttachment
// ci-dessus pour les images possédées par la tâche).
export interface TaskLinkedFile {
  id: string; // id du lien (TaskFileLink), pas du fichier
  taskId: string;
  fileId: string;
  file: {
    id: string;
    originalName: string;
    mimeType: string;
    size: number;
    folderId?: string | null;
  };
}

export interface Task {
  id: string;
  title: string;
  description?: string | null;
  status: 'TODO' | 'IN_PROGRESS' | 'DONE';
  statusChangedAt?: string | Date;
  dueDate?: string | Date | null;
  archived?: boolean;
  archivedAt?: string | Date | null;
  assignees?: User[];
  creatorId: string;
  creator?: User;
  todoListId?: string | null;
  todoList?: TodoList | null;
  spaceId?: string | null;
  space?: WorkSpace | null;
  organizationId: string;
  organization?: Org;

  parentTaskId?: string | null;
  parentTask?: Task | null;
  subtasks?: Task[];

  /** Tâches partageant le même stackId = une pile (grosse carte) dans le Kanban. */
  stackId?: string | null;

  tags?: Tag[];
  attachments?: TaskAttachment[];
  linkedFiles?: TaskLinkedFile[];
  _count?: { attachments?: number };

  createdAt: string | Date;
  updatedAt: string | Date;
}