'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  Compass,
  Database,
  ExternalLink,
  Eye,
  FileText,
  FolderOpen,
  HardDriveUpload,
  LayoutDashboard,
  LayoutTemplate,
  LogOut,
  Megaphone,
  Menu,
  MessageSquare,
  Plus,
  RotateCcw,
  Save,
  Search,
  Settings,
  Tag,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import ConfirmDialog from '@/components/admin/ConfirmDialog';
import DraftStatusBadge from '@/components/admin/DraftStatusBadge';
import TocToggleControl from '@/components/admin/TocToggleControl';
import AffiliateLinksEditor from '@/components/admin/AffiliateLinksEditor';
import { useFirebase } from '@/lib/firebaseProvider';
import { ResponsiveTextAlignment } from '@/lib/editorUtils';
import {
  applyDraftSnapshotToPost,
  buildPostDraftId,
  clearActiveEditorSession,
  computeDraftFingerprint,
  createInitialDraftSaveState,
  createNewPostDraftId,
  DraftAutosaveController,
  DraftSaveState,
  extractDraftSnapshot,
  formatDraftSavedTime,
  getPostDraftTimestampMs,
  hasMeaningfulDraftContent,
  isDefinitiveAuthSessionError,
  isPermissionDeniedError,
  listLocalDrafts,
  LocalPostDraftRecord,
  PostDraftSnapshot,
  readActiveEditorSession,
  readLegacyLocalDraft,
  readLocalDraft,
  reconcileDraftRecovery,
  removeLegacyLocalDraft,
  removeLocalDraft,
  writeActiveEditorSession,
  writeLocalDraft,
} from '@/lib/draftAutosave';
import { getFriendlyFirestoreErrorMessage } from '@/lib/firestoreErrors';
import { NAV_BROADCAST_CHANNEL, NAV_UPDATED_EVENT } from '@/lib/navUtils';
import {
  clearVerifiedAdminCache,
  CLIENT_DEFAULT_LAYOUT,
  collectKnownMediaUrls,
  deleteBannerAdFromFirestore,
  deleteCategoryFromFirestore,
  deleteContactMessageFromFirestore,
  deleteNewsletterSubscriberFromFirestore,
  deletePageFromFirestore,
  deletePostCommentFromFirestore,
  deletePostDraftFromFirestore,
  deletePostFromFirestore,
  deleteTagFromFirestore,
  fetchAdminDatabaseFromFirestore,
  fetchAdminPostDraftsFromFirestore,
  fetchPostByIdFromFirestore,
  migrateJsonToFirestore,
  migratePublicImagesToCloudinary,
  patchSettingsInFirestore,
  renameTagInFirestore,
  saveBannerAdToFirestore,
  saveCategoryToFirestore,
  savePageToFirestore,
  savePostDraftToFirestore,
  savePostToFirestore,
  SubscriberRecord,
  toggleBannerAdInFirestore,
  togglePageAdsEnabledInFirestore,
  togglePostAdsEnabledInFirestore,
  togglePostStatusInFirestore,
  uploadImageToCloudinary,
} from '@/lib/firestoreAdminClient';
import {
  BannerAdItem,
  BlogDatabase,
  CategoryItem,
  LayoutSettings,
  NavLinkItem,
  PageItem,
  PostDraft,
  PostItem,
  PostStatus,
  SiteSettings,
} from '@/types/blog';

const PanelLoadingFallback = () => (
  <div className="bg-white rounded-xl border border-[#2B2B2B]/10 p-8 text-center text-xs text-[#6B6266]">
    Loading panel...
  </div>
);

const RichTextEditor = dynamic(() => import('@/components/RichTextEditor'), {
  ssr: false,
  loading: () => (
    <div className="rounded-xl border border-[#2B2B2B]/15 bg-[#FAF6F8]/60 p-8 text-center text-xs text-[#6B6266]">
      Loading editor...
    </div>
  ),
});
const BannerAdsPanel = dynamic(() => import('@/components/admin/BannerAdsPanel'), {
  loading: PanelLoadingFallback,
});
const LayoutManagerPanel = dynamic(() => import('@/components/admin/LayoutManagerPanel'), {
  loading: PanelLoadingFallback,
});
const MenusManagerPanel = dynamic(() => import('@/components/admin/MenusManagerPanel'), {
  loading: PanelLoadingFallback,
});
const PostPreviewModal = dynamic(() => import('@/components/admin/PostPreviewModal'), {
  ssr: false,
});

type AdminTab =
  | 'overview'
  | 'posts'
  | 'categories'
  | 'ads'
  | 'layout'
  | 'menus'
  | 'pages'
  | 'settings'
  | 'media';

interface ToastNotice {
  type: 'success' | 'error';
  message: string;
}

interface PendingConfirm {
  title: string;
  description: string;
  confirmLabel: string;
  destructive?: boolean;
  action: () => Promise<void> | void;
}

interface DraftRecoveryBannerState {
  kind: 'auto_restored' | 'local_unsynced' | 'available';
  source: 'database' | 'local';
  savedAt: number;
  version: number;
  snapshot: PostDraftSnapshot;
  remoteFallback?: {
    snapshot: PostDraftSnapshot;
    version: number;
    savedAt: number;
  } | null;
}

interface AdminDashboardClientProps {
  seedData: BlogDatabase;
  initialAdsTxt: string;
  localMediaFiles: string[];
  adminMeta: {
    email: string;
  };
  authToken: string | null;
  sessionLocked?: boolean;
  onSessionExpired?: (reason?: string) => void;
  onServerLogout: () => Promise<void>;
}

export default function AdminDashboardClient({
  seedData,
  initialAdsTxt,
  localMediaFiles,
  adminMeta,
  authToken,
  sessionLocked = false,
  onSessionExpired,
  onServerLogout,
}: AdminDashboardClientProps) {
  const {
    user,
    authReady,
    isAdminUser,
    confirmSessionValidity,
    sendPasswordReset,
    updateUserPassword,
  } = useFirebase();

  // Account password update state
  const [currentPasswordInput, setCurrentPasswordInput] = useState('');
  const [newPasswordInput, setNewPasswordInput] = useState('');
  const [confirmNewPasswordInput, setConfirmNewPasswordInput] = useState('');
  const [savingPassword, setSavingPassword] = useState(false);

  const [tab, setTab] = useState<AdminTab>('overview');
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [db, setDb] = useState<BlogDatabase | null>(null);
  const [subscribers, setSubscribers] = useState<SubscriberRecord[]>([]);
  const [firestoreSeeded, setFirestoreSeeded] = useState(true);
  const [migratingFirestore, setMigratingFirestore] = useState(false);
  const [migratingImages, setMigratingImages] = useState(false);
  const [adsTxt, setAdsTxt] = useState(initialAdsTxt);
  const [mediaFiles, setMediaFiles] = useState<string[]>(localMediaFiles);
  const [toast, setToast] = useState<ToastNotice | null>(null);
  const [loadingDb, setLoadingDb] = useState(false);
  const [confirmState, setConfirmState] = useState<PendingConfirm | null>(null);
  const [confirmBusy, setConfirmBusy] = useState(false);

  // Posts filtering & editor state
  const [postSearch, setPostSearch] = useState('');
  const [postStatusFilter, setPostStatusFilter] = useState<'all' | 'published' | 'draft'>('all');
  const [postCategoryFilter, setPostCategoryFilter] = useState('all');
  const [editingPost, setEditingPost] = useState<Partial<PostItem> | null>(null);
  const [loadingEditPostId, setLoadingEditPostId] = useState<string | null>(null);
  const [uploadingPostImage, setUploadingPostImage] = useState(false);
  const [postTagsInput, setPostTagsInput] = useState('');
  const [postDirty, setPostDirty] = useState(false);
  const [savingPost, setSavingPost] = useState(false);
  const [notifySubscribersOnPublish, setNotifySubscribersOnPublish] = useState(false);
  const [togglingPostId, setTogglingPostId] = useState<string | null>(null);
  const [previewPost, setPreviewPost] = useState<Partial<PostItem> | null>(null);
  const [showMediaPickerForPost, setShowMediaPickerForPost] = useState(false);
  const [adminDrafts, setAdminDrafts] = useState<PostDraft[]>([]);
  const [adminDraftsLoaded, setAdminDraftsLoaded] = useState(false);
  const [editingDraftId, setEditingDraftId] = useState<string | null>(null);
  const [draftSaveState, setDraftSaveState] = useState<DraftSaveState>(() =>
    createInitialDraftSaveState()
  );
  const [draftRecoveryBanner, setDraftRecoveryBanner] =
    useState<DraftRecoveryBannerState | null>(null);
  const [localDraftsRevision, setLocalDraftsRevision] = useState(0);

  // Category & Tag editor state
  const [editingCategory, setEditingCategory] = useState<Partial<CategoryItem> | null>(null);
  const [customGroupMode, setCustomGroupMode] = useState(false);
  const [savingCategory, setSavingCategory] = useState(false);
  const [uploadingCategoryImage, setUploadingCategoryImage] = useState(false);
  const [renamingTag, setRenamingTag] = useState<{ oldTag: string; newTag: string } | null>(null);
  const [savingTag, setSavingTag] = useState(false);

  // Page & Inbox editor state
  const [editingPage, setEditingPage] = useState<Partial<PageItem> | null>(null);
  const [savingPage, setSavingPage] = useState(false);
  const [deletingMessageId, setDeletingMessageId] = useState<string | null>(null);
  const [deletingSubscriberId, setDeletingSubscriberId] = useState<string | null>(null);

  // Settings state
  const [settingsDraft, setSettingsDraft] = useState<SiteSettings | null>(null);
  const [savingSettings, setSavingSettings] = useState(false);
  const [showLogoPicker, setShowLogoPicker] = useState(false);
  const [uploadingLogo, setUploadingLogo] = useState(false);

  // Media filter
  const [mediaSearch, setMediaSearch] = useState('');
  const [uploadingMedia, setUploadingMedia] = useState(false);

  const router = useRouter();
  const saveSettingsLockRef = useRef(false);
  const savePostLockRef = useRef(false);
  const draftControllerRef = useRef<DraftAutosaveController | null>(null);
  const editingPostRef = useRef<Partial<PostItem> | null>(null);
  const editingDraftIdRef = useRef<string | null>(null);
  const baselineFingerprintRef = useRef<string | null>(null);
  const dbRef = useRef<BlogDatabase | null>(null);
  const settingsDraftRef = useRef<SiteSettings | null>(null);
  const adminDraftsRef = useRef<PostDraft[]>([]);
  const sessionLockedRef = useRef<boolean>(sessionLocked);
  const onSessionExpiredRef = useRef(onSessionExpired);
  const confirmSessionValidityRef = useRef(confirmSessionValidity);
  const formBlurTimerRef = useRef<number | null>(null);
  const lastFormPointerDownRef = useRef<number>(0);
  const didCheckActiveSessionRef = useRef(false);
  const prevSessionLockedRef = useRef<boolean>(sessionLocked);

  editingPostRef.current = editingPost;
  editingDraftIdRef.current = editingDraftId;
  dbRef.current = db;
  settingsDraftRef.current = settingsDraft;
  adminDraftsRef.current = adminDrafts;
  sessionLockedRef.current = sessionLocked;
  onSessionExpiredRef.current = onSessionExpired;
  confirmSessionValidityRef.current = confirmSessionValidity;

  const cancelFormBlurFlush = useCallback(() => {
    if (formBlurTimerRef.current !== null) {
      window.clearTimeout(formBlurTimerRef.current);
      formBlurTimerRef.current = null;
    }
  }, []);

  const notifyIfSessionExpired = useCallback(
    async (err: unknown, message: string): Promise<boolean> => {
      if (!isDefinitiveAuthSessionError(err) && !isPermissionDeniedError(err)) {
        return false;
      }
      const verdict = await confirmSessionValidityRef.current(err).catch(() => 'transient' as const);
      if (verdict === 'expired') {
        onSessionExpiredRef.current?.(message);
        return true;
      }
      return false;
    },
    []
  );

  const showNotice = useCallback((message: string, type: 'success' | 'error' = 'success') => {
    setToast({ message, type });
  }, []);

  const broadcastNavUpdate = useCallback((navLinks?: NavLinkItem[]) => {
    if (!Array.isArray(navLinks) || typeof window === 'undefined') return;
    try {
      window.dispatchEvent(new CustomEvent(NAV_UPDATED_EVENT, { detail: { navLinks } }));
      if (typeof BroadcastChannel !== 'undefined') {
        const channel = new BroadcastChannel(NAV_BROADCAST_CHANNEL);
        channel.postMessage({ navLinks });
        channel.close();
      }
    } catch {
      // Ignore broadcast errors in restricted contexts
    }
  }, []);

  const triggerSiteRevalidate = useCallback(async () => {
    try {
      const freshToken = (await user?.getIdToken().catch(() => null)) || authToken;
      const headers: HeadersInit = { 'X-Requested-With': 'XMLHttpRequest' };
      if (freshToken) headers.Authorization = `Bearer ${freshToken}`;
      await fetch('/api/admin/revalidate', {
        method: 'POST',
        headers,
        credentials: 'include',
      });
    } catch {
      // Non-fatal: cache also expires automatically within 30s
    } finally {
      router.refresh();
    }
  }, [authToken, router, user]);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 5000);
    return () => clearTimeout(t);
  }, [toast]);

  const loadAdminData = useCallback(
    async (options?: { silent?: boolean }) => {
      if (!authReady || !isAdminUser || !user?.emailVerified) {
        if (!dbRef.current) {
          setDb((prev) => prev || seedData);
          setSettingsDraft((prev) => prev || seedData.settings);
          setAdsTxt((prev) => prev || initialAdsTxt);
        }
        setLoadingDb(false);
        return;
      }

      const silent = Boolean(options?.silent && dbRef.current);
      if (!silent && !dbRef.current) {
        setLoadingDb(true);
      }

      try {
        const [remote, remoteDrafts] = await Promise.all([
          fetchAdminDatabaseFromFirestore(seedData),
          fetchAdminPostDraftsFromFirestore().catch((draftErr) => {
            console.warn('[AdminDashboard] Could not load autosaved drafts:', draftErr);
            return null;
          }),
        ]);
        setFirestoreSeeded(remote.seeded);
        setDb(remote.db);
        if (!silent || !settingsDraftRef.current) {
          setSettingsDraft(remote.db.settings);
          setAdsTxt(remote.adsTxt || initialAdsTxt);
        }
        setSubscribers(remote.subscribers);
        if (remoteDrafts !== null) {
          setAdminDrafts(remoteDrafts);
        }
        setAdminDraftsLoaded(true);
        setMediaFiles((prev) =>
          collectKnownMediaUrls(
            remote.db.posts,
            remote.db.settings,
            remote.db.categories,
            [...prev, ...localMediaFiles]
          )
        );
      } catch (err) {
        console.error('[AdminDashboard] Failed to load Firestore database:', err);
        if (
          dbRef.current &&
          (await notifyIfSessionExpired(
            err,
            'Your administrator session expired. Please sign in again to continue.'
          ))
        ) {
          return;
        }
        setDb((prev) => prev || seedData);
        setSettingsDraft((prev) => prev || seedData.settings);
        setAdsTxt((prev) => prev || initialAdsTxt);
        setAdminDraftsLoaded(true);
        showNotice(
          getFriendlyFirestoreErrorMessage(err, 'Could not load dashboard data from Firestore.'),
          'error'
        );
      } finally {
        setLoadingDb(false);
      }
    },
    [
      authReady,
      initialAdsTxt,
      isAdminUser,
      localMediaFiles,
      notifyIfSessionExpired,
      seedData,
      showNotice,
      user?.emailVerified,
    ]
  );

  useEffect(() => {
    if (!authReady) return;
    if (isAdminUser && user?.emailVerified) {
      void loadAdminData({ silent: Boolean(dbRef.current) });
    } else if (!dbRef.current) {
      setDb((prev) => prev || seedData);
      setSettingsDraft((prev) => prev || seedData.settings);
      setAdsTxt((prev) => prev || initialAdsTxt);
    }
  }, [authReady, isAdminUser, initialAdsTxt, loadAdminData, seedData, user?.emailVerified]);

  const handleLogout = async () => {
    const ctrl = draftControllerRef.current;
    if (ctrl) {
      ctrl.flushLocalNow();
      await Promise.race([
        ctrl.flushNow('logout').catch(() => false),
        new Promise((resolve) => window.setTimeout(resolve, 1500)),
      ]);
      ctrl.dispose();
      draftControllerRef.current = null;
    }
    clearVerifiedAdminCache();
    setDb(null);
    setSettingsDraft(null);
    await onServerLogout();
  };

  const handleChangeAdminPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (savingPassword) return;
    if (!currentPasswordInput || !newPasswordInput) {
      showNotice('Please enter your current and new passwords.', 'error');
      return;
    }
    if (newPasswordInput.length < 8) {
      showNotice('New password must be at least 8 characters long.', 'error');
      return;
    }
    if (newPasswordInput !== confirmNewPasswordInput) {
      showNotice('New passwords do not match.', 'error');
      return;
    }

    setSavingPassword(true);
    try {
      await updateUserPassword(currentPasswordInput, newPasswordInput);
      setCurrentPasswordInput('');
      setNewPasswordInput('');
      setConfirmNewPasswordInput('');
      showNotice('Firebase Auth administrator password updated.');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not update Firebase Auth password.';
      showNotice(
        msg.includes('wrong-password') || msg.includes('invalid-credential')
          ? 'Current password is incorrect.'
          : msg.includes('requires-recent-login')
            ? 'For security, please sign out and sign back in before changing your password.'
            : msg,
        'error'
      );
    } finally {
      setSavingPassword(false);
    }
  };

  const handleSendAdminPasswordReset = async () => {
    const targetEmail = user?.email || adminMeta.email;
    try {
      await sendPasswordReset(targetEmail);
      showNotice(`Password reset email sent to ${targetEmail}.`);
    } catch (err) {
      showNotice(
        err instanceof Error ? err.message : 'Could not send password reset email.',
        'error'
      );
    }
  };

  const handleMigrateToFirestore = async () => {
    if (migratingFirestore) return;
    if (!isAdminUser || !user?.emailVerified) {
      showNotice(
        'Please sign in with verified administrator account zsham433@gmail.com before syncing seed documents.',
        'error'
      );
      return;
    }
    setMigratingFirestore(true);
    try {
      const res = await migrateJsonToFirestore(seedData, initialAdsTxt);
      await loadAdminData();
      const totalAdded = Object.values(res.counts).reduce((a, b) => a + b, 0);
      showNotice(
        totalAdded > 0
          ? `Added ${res.counts.posts} missing posts, ${res.counts.categories} categories, and ${res.counts.pages} pages to Firestore (existing edits preserved).`
          : 'All Firestore collections are already up to date (existing edits preserved).'
      );
    } catch (err) {
      console.error('[AdminDashboard] Firestore sync error:', err);
      showNotice(
        getFriendlyFirestoreErrorMessage(err, 'Failed to sync missing seed data to Firestore.'),
        'error'
      );
    } finally {
      setMigratingFirestore(false);
    }
  };

  const handleMigrateImagesToCloudinary = async () => {
    if (!db || migratingImages) return;
    if (!isAdminUser || !user?.emailVerified) {
      showNotice(
        'Please sign in with verified administrator account zsham433@gmail.com before migrating media URLs.',
        'error'
      );
      return;
    }
    const localImages = localMediaFiles.filter(
      (p) => p.startsWith('/images/') || p.startsWith('/assets/aistudio/')
    );
    if (localImages.length === 0) {
      showNotice('No local public images found to migrate.', 'error');
      return;
    }
    setMigratingImages(true);
    try {
      const res = await migratePublicImagesToCloudinary(localImages, db);
      if (res.error) {
        showNotice(res.error, 'error');
        return;
      }
      const nextDb: BlogDatabase = {
        ...db,
        posts: res.updatedPosts,
        settings: res.updatedSettings,
      };
      setDb(nextDb);
      setSettingsDraft(res.updatedSettings);
      const uploadedUrls = Object.values(res.uploadedMap);
      setMediaFiles((prev) => Array.from(new Set([...uploadedUrls, ...prev])));
      showNotice(
        `Uploaded ${uploadedUrls.length} images to Cloudinary and updated URLs in Firestore.`
      );
    } catch (err) {
      console.error('[AdminDashboard] Cloudinary migration error:', err);
      showNotice(
        getFriendlyFirestoreErrorMessage(err, 'Failed to migrate images to Cloudinary.'),
        'error'
      );
    } finally {
      setMigratingImages(false);
    }
  };

  const uploadFile = async (file: File): Promise<string | null> => {
    try {
      const result = await uploadImageToCloudinary(file);
      if (!result.ok) {
        showNotice(result.error, 'error');
        return null;
      }
      setMediaFiles((prev) => Array.from(new Set([result.url, ...prev])));
      showNotice(
        result.reused
          ? 'Reused existing image from Cloudinary (already uploaded).'
          : 'Image uploaded to Cloudinary!'
      );
      return result.url;
    } catch (err) {
      console.error('[AdminDashboard] Upload error:', err);
      showNotice(
        err instanceof Error ? err.message : 'Network error while uploading image to Cloudinary.',
        'error'
      );
      return null;
    }
  };

  const runConfirmed = async () => {
    if (!confirmState || confirmBusy) return;
    setConfirmBusy(true);
    try {
      await confirmState.action();
      setConfirmState(null);
    } finally {
      setConfirmBusy(false);
    }
  };

  // --- POSTS & AUTOMATIC DRAFT HANDLERS ---
  const localDraftNotice = useMemo(() => {
    if (draftSaveState.status === 'session_expired') {
      return 'Session expired — saved locally in this browser';
    }
    if (draftSaveState.status === 'permission_denied') {
      return 'Draft sync blocked — saved locally in this browser';
    }
    if (draftSaveState.status === 'retrying') {
      return 'Save failed — retrying automatically (backed up locally)';
    }
    if (draftSaveState.status === 'saving') {
      return 'Saving draft...';
    }
    if (draftSaveState.hasPendingChanges) {
      return 'Unsaved changes — autosaving shortly...';
    }
    if (draftSaveState.status === 'saved' && draftSaveState.lastSavedAt) {
      return `All changes saved at ${formatDraftSavedTime(draftSaveState.lastSavedAt)}`;
    }
    return null;
  }, [draftSaveState]);

  const upsertAdminDraft = useCallback((draft: PostDraft) => {
    setAdminDrafts((prev) => {
      const next = [draft, ...prev.filter((d) => d.id !== draft.id)];
      return next.sort((a, b) => (b.clientUpdatedAt || 0) - (a.clientUpdatedAt || 0));
    });
  }, []);

  const buildBlankNewPost = useCallback(
    (database: BlogDatabase, settings: SiteSettings): Partial<PostItem> => ({
      title: '',
      slug: '',
      status: 'published',
      category: database.categories[0]?.name || 'Home Decor',
      categorySlug: database.categories[0]?.slug || 'home-decor',
      tags: [],
      excerpt: '',
      content: '<h2>Introduction</h2><p>Start writing your article here...</p>',
      imageUrl: '/images/bloom_home_category_1797197931695.jpg',
      author: settings.authorName,
      publishedAt: new Date().toISOString().slice(0, 10),
      readTime: '5 min read',
      featuredInSlider: false,
      trending: true,
      seoTitle: '',
      seoDescription: '',
      adsEnabled: true,
    }),
    []
  );

  const disposeDraftController = useCallback(() => {
    if (draftControllerRef.current) {
      draftControllerRef.current.dispose();
      draftControllerRef.current = null;
    }
    setDraftSaveState(createInitialDraftSaveState());
  }, []);

  const initDraftController = useCallback(
    (params: {
      draftId: string;
      blogId: string | null;
      displayedSnapshot: PostDraftSnapshot;
      initialVersion?: number;
      initialSyncedVersion?: number;
      initialSyncedAt?: number | null;
      initialSyncedFingerprint?: string | null;
    }) => {
      const prev = draftControllerRef.current;
      if (prev) {
        const pending = prev.getInFlightPromise();
        if (pending) {
          void pending.finally(() => prev.dispose());
        } else {
          prev.dispose();
        }
      }
      const controller = new DraftAutosaveController({
        draftId: params.draftId,
        blogId: params.blogId,
        baselineSnapshot: params.displayedSnapshot,
        initialVersion: params.initialVersion,
        initialSyncedVersion: params.initialSyncedVersion,
        initialSyncedAt: params.initialSyncedAt,
        initialSyncedFingerprint: params.initialSyncedFingerprint,
        saveLocal: (record) => {
          writeLocalDraft(record);
          if (draftControllerRef.current === controller) {
            writeActiveEditorSession({
              draftId: record.draftId,
              blogId: record.blogId,
              updatedAt: record.clientUpdatedAt,
            });
          }
          setLocalDraftsRevision((r) => r + 1);
        },
        saveRemote: async ({ draftId, blogId, version, clientUpdatedAt, snapshot }) => {
          const res = await savePostDraftToFirestore({
            draftId,
            blogId,
            version,
            clientUpdatedAt,
            snapshot,
            draftStatus: 'editing',
          });
          if (res.status === 'saved') {
            upsertAdminDraft(res.draft);
            return {
              status: 'saved',
              version: res.draft.version,
              savedAt: res.draft.clientUpdatedAt,
            };
          }
          upsertAdminDraft(res.draft);
          return {
            status: 'stale',
            remoteVersion: res.remoteVersion,
          };
        },
        onStateChange: (nextState) => {
          if (draftControllerRef.current === controller) {
            setDraftSaveState(nextState);
          }
        },
        verifySession: (err) => confirmSessionValidityRef.current(err),
        onAuthExpired: (msg) => {
          if (draftControllerRef.current === controller) {
            onSessionExpiredRef.current?.(msg);
          }
        },
      });
      if (sessionLockedRef.current) {
        controller.pauseForAuth(
          'Your administrator session expired. Please sign in again to sync your edits.'
        );
      }
      draftControllerRef.current = controller;
      setDraftSaveState(controller.getState());
      return controller;
    },
    [upsertAdminDraft]
  );

  // Flush local backup on unmount
  useEffect(() => {
    return () => {
      cancelFormBlurFlush();
      if (draftControllerRef.current) {
        draftControllerRef.current.flushLocalNow();
        draftControllerRef.current.dispose();
        draftControllerRef.current = null;
      }
    };
  }, [cancelFormBlurFlush]);

  // Pause autosave when session expires; immediately resume & sync after re-login
  useEffect(() => {
    const locked = Boolean(sessionLocked);
    const wasLocked = prevSessionLockedRef.current;
    prevSessionLockedRef.current = locked;
    const ctrl = draftControllerRef.current;

    if (locked && !wasLocked) {
      ctrl?.pauseForAuth(
        'Your administrator session has expired. Sign in again to continue editing.'
      );
      ctrl?.flushLocalNow();
    } else if (!locked && wasLocked) {
      if (ctrl) {
        const hadPending = ctrl.hasPendingChanges();
        void ctrl.resumeAfterAuth().then((synced) => {
          if (synced && hadPending) {
            showNotice('Session restored and your draft changes were saved.');
          } else if (hadPending && !synced) {
            showNotice('Session restored. Your draft is safely backed up locally.');
          } else {
            showNotice('Session restored. You can continue editing.');
          }
        });
      }
      if (dbRef.current) {
        void loadAdminData({ silent: true });
      }
    }
  }, [loadAdminData, sessionLocked, showNotice]);

  // Notify autosave controller whenever any post field changes
  useEffect(() => {
    if (!editingPost || !postDirty || !draftControllerRef.current) return;
    const snapshot = extractDraftSnapshot(editingPost, postTagsInput, editingPost.updatedAt);
    const isExisting = Boolean(editingPost.id);
    if (!hasMeaningfulDraftContent(snapshot, isExisting, baselineFingerprintRef.current)) return;
    draftControllerRef.current.notifyChange(snapshot);
  }, [editingPost, postDirty, postTagsInput]);

  const hasEditingPost = Boolean(editingPost);

  // Flush edits on tab hide, pagehide, beforeunload, and retry immediately when back online
  useEffect(() => {
    if (!hasEditingPost) {
      cancelFormBlurFlush();
      return;
    }

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        void draftControllerRef.current?.flushNow('visibility');
      }
    };
    const handlePageHide = () => {
      draftControllerRef.current?.flushLocalNow();
      void draftControllerRef.current?.flushNow('pagehide');
    };
    const handleOnline = () => {
      const ctrl = draftControllerRef.current;
      if (ctrl && (ctrl.getState().status === 'retrying' || ctrl.hasPendingChanges())) {
        void ctrl.flushNow('online');
      }
    };
    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      const ctrl = draftControllerRef.current;
      if (!ctrl) return;
      ctrl.flushLocalNow();
      const st = ctrl.getState();
      if (
        st.hasPendingChanges ||
        st.status === 'saving' ||
        st.status === 'retrying' ||
        st.status === 'permission_denied' ||
        st.status === 'session_expired'
      ) {
        e.preventDefault();
        e.returnValue = '';
        void ctrl.flushNow('unload');
      }
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('pagehide', handlePageHide);
    window.addEventListener('online', handleOnline);
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('pagehide', handlePageHide);
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('beforeunload', handleBeforeUnload);
    };
  }, [cancelFormBlurFlush, hasEditingPost]);

  const openPostForEditing = useCallback(
    (
      postDraft: Partial<PostItem>,
      tagsString: string,
      options?: {
        mode?: 'normal' | 'auto_restore' | 'resume_draft';
        explicitDraftId?: string;
        skipDirtyCheck?: boolean;
        remoteDraftOverride?: PostDraft | null;
        localDraftOverride?: LocalPostDraftRecord | null;
      }
    ) => {
      const mode = options?.mode ?? 'normal';
      const proceed = () => {
        const draftId =
          options?.explicitDraftId ||
          (postDraft.id ? buildPostDraftId(postDraft.id) : createNewPostDraftId());
        const blogId = postDraft.id || null;
        const baselineSnapshot = extractDraftSnapshot(postDraft, tagsString, postDraft.updatedAt);
        const baselineFp = computeDraftFingerprint(baselineSnapshot);
        baselineFingerprintRef.current = baselineFp;

        const remoteDraft =
          options?.remoteDraftOverride !== undefined
            ? options.remoteDraftOverride
            : adminDraftsRef.current.find(
                (d) => d.id === draftId || (blogId !== null && d.blogId === blogId)
              ) || null;
        const localDraft =
          options?.localDraftOverride !== undefined
            ? options.localDraftOverride
            : readLocalDraft(draftId) ||
              (postDraft.id || mode === 'normal'
                ? readLegacyLocalDraft(postDraft.id, postDraft, draftId)
                : null);

        const resolution = reconcileDraftRecovery({
          baseline: baselineSnapshot,
          remoteDraft,
          localDraft,
        });

        setEditingDraftId(draftId);
        setNotifySubscribersOnPublish(!blogId);
        setShowMediaPickerForPost(false);

        if (resolution.kind === 'none') {
          removeLegacyLocalDraft(postDraft.id);
          removeLocalDraft(draftId);
          setEditingPost(postDraft);
          setPostTagsInput(tagsString);
          setPostDirty(false);
          setDraftRecoveryBanner(null);
          initDraftController({
            draftId,
            blogId,
            displayedSnapshot: baselineSnapshot,
          });
          setLocalDraftsRevision((r) => r + 1);
          return;
        }

        if (resolution.kind === 'local_newer_conflict') {
          const appliedRemote = applyDraftSnapshotToPost(resolution.remoteSnapshot, postDraft);
          const remoteFp = computeDraftFingerprint(resolution.remoteSnapshot);
          setEditingPost(appliedRemote.post);
          setPostTagsInput(appliedRemote.tagsInput);
          setPostDirty(false);
          // Do not overwrite localStorage until the admin picks local vs database edits
          initDraftController({
            draftId,
            blogId,
            displayedSnapshot: resolution.remoteSnapshot,
            initialVersion: Math.max(resolution.remoteVersion, resolution.localVersion),
            initialSyncedVersion: resolution.remoteVersion,
            initialSyncedAt: resolution.remoteSavedAt,
            initialSyncedFingerprint: remoteFp,
          });
          writeActiveEditorSession({ draftId, blogId, updatedAt: Date.now() });
          setDraftRecoveryBanner({
            kind: 'local_unsynced',
            source: 'local',
            savedAt: resolution.localSavedAt,
            version: resolution.localVersion,
            snapshot: resolution.localSnapshot,
            remoteFallback: {
              snapshot: resolution.remoteSnapshot,
              version: resolution.remoteVersion,
              savedAt: resolution.remoteSavedAt,
            },
          });
          return;
        }

        if (mode === 'auto_restore' || mode === 'resume_draft') {
          const applied = applyDraftSnapshotToPost(resolution.snapshot, postDraft);
          setEditingPost(applied.post);
          setPostTagsInput(applied.tagsInput);
          writeActiveEditorSession({ draftId, blogId, updatedAt: Date.now() });

          if (resolution.kind === 'database') {
            setPostDirty(false);
            initDraftController({
              draftId,
              blogId,
              displayedSnapshot: resolution.snapshot,
              initialVersion: resolution.version,
              initialSyncedVersion: resolution.version,
              initialSyncedAt: resolution.savedAt,
              initialSyncedFingerprint: resolution.fingerprint,
            });
            setDraftRecoveryBanner({
              kind: 'auto_restored',
              source: 'database',
              savedAt: resolution.savedAt,
              version: resolution.version,
              snapshot: resolution.snapshot,
            });
          } else {
            removeLegacyLocalDraft(postDraft.id);
            setPostDirty(true);
            const ctrl = initDraftController({
              draftId,
              blogId,
              displayedSnapshot: baselineSnapshot,
              initialVersion: resolution.version,
            });
            ctrl.notifyChange(resolution.snapshot);
            setDraftRecoveryBanner({
              kind: 'auto_restored',
              source: 'local',
              savedAt: resolution.savedAt,
              version: resolution.version,
              snapshot: resolution.snapshot,
            });
          }
          return;
        }

        // Normal open of an article that already has an autosaved draft: let admin restore or discard
        setEditingPost(postDraft);
        setPostTagsInput(tagsString);
        setPostDirty(false);
        initDraftController({
          draftId,
          blogId,
          displayedSnapshot: baselineSnapshot,
          initialVersion: resolution.version,
        });
        setDraftRecoveryBanner({
          kind: 'available',
          source: resolution.kind === 'database' ? 'database' : 'local',
          savedAt: resolution.savedAt,
          version: resolution.version,
          snapshot: resolution.snapshot,
        });
      };

      const prevCtrl = draftControllerRef.current;
      if (!options?.skipDirtyCheck && editingPostRef.current && prevCtrl) {
        if (prevCtrl.hasPendingChanges()) {
          if (sessionLockedRef.current) {
            setConfirmState({
              title: 'Switch Articles While Signed Out?',
              description:
                'Your current edits are backed up locally and will stay safe in this browser until you sign in again.',
              confirmLabel: 'Keep Backup & Switch',
              action: () => {
                prevCtrl.flushLocalNow();
                proceed();
              },
            });
            return;
          }
          draftControllerRef.current = null;
          prevCtrl.flushLocalNow();
          void prevCtrl.flushNow('switch-post').finally(() => prevCtrl.dispose());
          showNotice('Your previous draft was saved automatically.');
        }
      }
      proceed();
    },
    [initDraftController, showNotice]
  );

  // Auto-restore the active editor session after a page reload or browser reopen
  useEffect(() => {
    if (!db || !settingsDraft || !adminDraftsLoaded || !authReady || !isAdminUser) return;
    if (didCheckActiveSessionRef.current || editingPostRef.current) return;
    didCheckActiveSessionRef.current = true;

    const active = readActiveEditorSession();
    if (!active) return;

    const remote =
      adminDrafts.find(
        (d) => d.id === active.draftId || (active.blogId !== null && d.blogId === active.blogId)
      ) || null;
    const local = readLocalDraft(active.draftId);
    if (!remote && !local) {
      clearActiveEditorSession();
      return;
    }

    if (active.blogId) {
      const targetPost = db.posts.find((p) => p.id === active.blogId);
      if (!targetPost) {
        clearActiveEditorSession();
        removeLocalDraft(active.draftId);
        return;
      }
      setTab('posts');
      openPostForEditing(
        { ...targetPost, status: targetPost.status || 'published' },
        (targetPost.tags || []).join(', '),
        {
          mode: 'auto_restore',
          explicitDraftId: active.draftId,
          skipDirtyCheck: true,
          remoteDraftOverride: remote,
          localDraftOverride: local,
        }
      );
      return;
    }

    setTab('posts');
    openPostForEditing(buildBlankNewPost(db, settingsDraft), '', {
      mode: 'auto_restore',
      explicitDraftId: active.draftId,
      skipDirtyCheck: true,
      remoteDraftOverride: remote,
      localDraftOverride: local,
    });
  }, [
    adminDrafts,
    adminDraftsLoaded,
    authReady,
    buildBlankNewPost,
    db,
    isAdminUser,
    openPostForEditing,
    settingsDraft,
  ]);

  const discardDraft = useCallback(
    async (
      draftId: string,
      blogId: string | null,
      options?: { closeEditor?: boolean; revertToLive?: boolean }
    ) => {
      const existsInRemote = adminDraftsRef.current.some((d) => d.id === draftId);
      if (existsInRemote) {
        try {
          await deletePostDraftFromFirestore(draftId);
        } catch (err) {
          if (
            await notifyIfSessionExpired(
              err,
              'Your administrator session expired. Sign in again to discard this draft.'
            )
          ) {
            return;
          }
          showNotice(
            getFriendlyFirestoreErrorMessage(err, 'Could not discard draft from Firestore.'),
            'error'
          );
          return;
        }
      }

      setAdminDrafts((prev) => prev.filter((d) => d.id !== draftId));
      removeLocalDraft(draftId);
      removeLegacyLocalDraft(blogId || undefined);
      setLocalDraftsRevision((r) => r + 1);

      if (editingDraftIdRef.current === draftId) {
        clearActiveEditorSession();
        setDraftRecoveryBanner(null);
        if (options?.closeEditor) {
          disposeDraftController();
          setEditingPost(null);
          setEditingDraftId(null);
          setPostDirty(false);
        } else if (options?.revertToLive && blogId && dbRef.current) {
          const live = dbRef.current.posts.find((p) => p.id === blogId);
          if (live) {
            openPostForEditing(
              { ...live, status: live.status || 'published' },
              (live.tags || []).join(', '),
              {
                mode: 'normal',
                explicitDraftId: draftId,
                skipDirtyCheck: true,
                remoteDraftOverride: null,
                localDraftOverride: null,
              }
            );
          }
        } else if (editingPostRef.current && draftControllerRef.current) {
          const currentSnap = extractDraftSnapshot(
            editingPostRef.current,
            postTagsInput,
            editingPostRef.current.updatedAt
          );
          draftControllerRef.current.markBaseline(currentSnap, { version: 0, synced: false });
          setPostDirty(false);
        }
      }

      showNotice('Draft discarded.');
    },
    [disposeDraftController, notifyIfSessionExpired, openPostForEditing, postTagsInput, showNotice]
  );

  const handleClosePostEditor = useCallback(() => {
    const ctrl = draftControllerRef.current;
    const hasDraft = Boolean(
      editingPostRef.current &&
        (postDirty ||
          ctrl?.hasPendingChanges() ||
          draftSaveState.status === 'saved' ||
          draftSaveState.status === 'saving' ||
          draftSaveState.status === 'retrying' ||
          draftSaveState.status === 'permission_denied' ||
          draftSaveState.status === 'session_expired')
    );

    const closeAndKeep = () => {
      if (ctrl) {
        draftControllerRef.current = null;
        ctrl.flushLocalNow();
        void ctrl.flushNow('tab-switch').finally(() => ctrl.dispose());
      }
      clearActiveEditorSession();
      setEditingPost(null);
      setEditingDraftId(null);
      setPostDirty(false);
      setDraftRecoveryBanner(null);
      setDraftSaveState(createInitialDraftSaveState());
    };

    if (!hasDraft) {
      closeAndKeep();
      return;
    }

    setConfirmState({
      title: 'Close Editor?',
      description:
        'Your autosaved draft will stay safe under Unsaved Drafts so you can resume editing anytime.',
      confirmLabel: 'Keep Draft & Close',
      action: closeAndKeep,
    });
  }, [draftSaveState.status, postDirty]);

  const handleEditExistingPost = async (post: PostItem) => {
    if (loadingEditPostId || editingPostRef.current?.id === post.id) return;
    const applyLoadedPost = (loaded: PostItem) => {
      openPostForEditing(
        {
          ...loaded,
          id: loaded.id || post.id,
          status: loaded.status || 'published',
        },
        (loaded.tags || []).join(', ')
      );
    };

    setLoadingEditPostId(post.id);
    try {
      const freshPost = await fetchPostByIdFromFirestore(post.id);
      applyLoadedPost(freshPost || post);
    } catch (err) {
      console.error('[AdminDashboard] Failed to fetch post by ID:', post.id, err);
      showNotice(
        getFriendlyFirestoreErrorMessage(
          err,
          'Loaded local post copy (could not refresh latest Firestore copy).'
        ),
        'error'
      );
      applyLoadedPost(post);
    } finally {
      setLoadingEditPostId(null);
    }
  };

  const savePost = async (e: React.FormEvent, overrideStatus?: PostStatus) => {
    e.preventDefault();
    if (!editingPost || !db || !settingsDraft || savingPost) return;

    const title = (editingPost.title || '').trim();
    const content = (editingPost.content || '').trim();
    const plain = content.replace(/<[^>]*>/g, '').trim();
    if (!title) {
      showNotice('Please enter an article title.', 'error');
      return;
    }
    if (!content || (!plain && !/<img\b/i.test(content))) {
      showNotice('Please add article body content before saving.', 'error');
      return;
    }

    const parsedTags = postTagsInput
      .split(',')
      .map((t) => t.trim())
      .filter(Boolean);

    const payload: Partial<PostItem> = {
      ...editingPost,
      tags: parsedTags,
      status: overrideStatus || editingPost.status || 'published',
      tocEnabled: editingPost.tocEnabled === true,
      affiliateProducts: editingPost.affiliateProducts || [],
    };

    if (savePostLockRef.current) return;
    savePostLockRef.current = true;
    const wasEdit = Boolean(editingPost.id);
    const activeDraftId = editingDraftIdRef.current;
    const ctrl = draftControllerRef.current;
    ctrl?.pauseForPublish();
    const inFlight = ctrl?.getInFlightPromise();
    if (inFlight) {
      await Promise.race([
        inFlight.catch(() => false),
        new Promise((resolve) => window.setTimeout(resolve, 2000)),
      ]);
    }

    setSavingPost(true);
    try {
      const result = await savePostToFirestore(payload, db.posts, db.categories, settingsDraft, {
        draftId: activeDraftId,
      });

      const removedIds = new Set<string>(result.deletedDraftIds);
      if (activeDraftId) removedIds.add(activeDraftId);
      if (editingPost.id) removedIds.add(buildPostDraftId(editingPost.id));
      removedIds.forEach((id) => removeLocalDraft(id));
      removeLegacyLocalDraft(editingPost.id);
      clearActiveEditorSession();
      disposeDraftController();
      setAdminDrafts((prev) =>
        prev.filter((d) => !removedIds.has(d.id) && d.blogId !== result.post.id)
      );
      setLocalDraftsRevision((r) => r + 1);
      setDb({ ...db, posts: result.posts });
      setEditingPost(null);
      setEditingDraftId(null);
      setPostDirty(false);
      setDraftRecoveryBanner(null);
      void triggerSiteRevalidate();

      if (result.post.status === 'published' && notifySubscribersOnPublish) {
        const freshToken = (await user?.getIdToken().catch(() => null)) || authToken;
        try {
          const notifyHeaders: HeadersInit = {
            'Content-Type': 'application/json',
            'X-Requested-With': 'XMLHttpRequest',
          };
          if (freshToken) {
            notifyHeaders.Authorization = `Bearer ${freshToken}`;
          }
          const notifyRes = await fetch('/api/newsletter/notify', {
            method: 'POST',
            headers: notifyHeaders,
            credentials: 'include',
            body: JSON.stringify({
              post: {
                title: result.post.title,
                slug: result.post.slug,
                excerpt: result.post.excerpt,
                category: result.post.category,
                imageUrl: result.post.imageUrl,
              },
            }),
          });
          const notifyJson = (await notifyRes.json().catch(() => ({}))) as { message?: string };
          showNotice(notifyJson.message || 'Post published & newsletter notification processed!');
        } catch {
          showNotice('Post published to Firestore!');
        }
      } else {
        showNotice(
          payload.status === 'draft'
            ? wasEdit
              ? 'Article changes saved as Draft in Firestore.'
              : 'Post saved as Draft in Firestore.'
            : wasEdit
              ? 'Article updated and published in Firestore!'
              : 'New post published to Firestore!'
        );
      }
    } catch (err) {
      console.error('[AdminDashboard] Save post error:', err);
      const publishExpiredMsg =
        'Your administrator session expired while publishing. Sign in again — your draft is safely preserved.';
      if (await notifyIfSessionExpired(err, publishExpiredMsg)) {
        ctrl?.pauseForAuth(publishExpiredMsg);
      } else {
        ctrl?.resumeAfterPublishFailure();
      }
      showNotice(
        `${getFriendlyFirestoreErrorMessage(err, 'Could not save post.')} Your draft has been preserved.`,
        'error'
      );
    } finally {
      savePostLockRef.current = false;
      setSavingPost(false);
    }
  };

  const togglePostStatus = async (post: PostItem) => {
    if (!db || togglingPostId) return;
    const nextStatus: PostStatus = post.status === 'draft' ? 'published' : 'draft';
    setTogglingPostId(post.id);
    try {
      const nextPosts = await togglePostStatusInFirestore(post, db.posts);
      setDb({ ...db, posts: nextPosts });
      void triggerSiteRevalidate();
      showNotice(
        nextStatus === 'published'
          ? `"${post.title}" is now Published.`
          : `"${post.title}" moved to Drafts.`
      );
    } catch (err) {
      console.error('[AdminDashboard] Toggle post status error:', err);
      showNotice(getFriendlyFirestoreErrorMessage(err, 'Could not update post status.'), 'error');
    } finally {
      setTogglingPostId(null);
    }
  };

  const requestDeletePost = (post: PostItem) => {
    if (!db) return;
    setConfirmState({
      title: 'Delete Article?',
      description: `Are you sure you want to permanently delete "${post.title}" from Firestore? This action cannot be undone.`,
      confirmLabel: 'Delete Article',
      destructive: true,
      action: async () => {
        try {
          const nextPosts = await deletePostFromFirestore(post.id, db.posts);
          const linkedDraftId = buildPostDraftId(post.id);
          removeLocalDraft(linkedDraftId);
          removeLegacyLocalDraft(post.id);
          setAdminDrafts((prev) =>
            prev.filter((d) => d.id !== linkedDraftId && d.blogId !== post.id)
          );
          setLocalDraftsRevision((r) => r + 1);
          setDb({ ...db, posts: nextPosts });
          void triggerSiteRevalidate();
          if (editingPost?.id === post.id) {
            clearActiveEditorSession();
            disposeDraftController();
            setEditingPost(null);
            setEditingDraftId(null);
            setPostDirty(false);
            setDraftRecoveryBanner(null);
          }
          showNotice('Article deleted from Firestore.');
        } catch (err) {
          console.error('[AdminDashboard] Delete post error:', err);
          showNotice(getFriendlyFirestoreErrorMessage(err, 'Failed to delete post.'), 'error');
        }
      },
    });
  };

  const requestDeleteComment = (postId: string, commentId: string) => {
    if (!db) return;
    const targetPost = db.posts.find((p) => p.id === postId);
    if (!targetPost) return;
    setConfirmState({
      title: 'Delete Reader Comment?',
      description: 'Remove this comment permanently from the article?',
      confirmLabel: 'Delete Comment',
      destructive: true,
      action: async () => {
        try {
          const res = await deletePostCommentFromFirestore(targetPost, commentId, db.posts);
          setDb({ ...db, posts: res.posts });
          if (editingPost?.id === postId) {
            setEditingPost(res.post);
          }
          void triggerSiteRevalidate();
          showNotice('Comment removed.');
        } catch (err) {
          console.error('[AdminDashboard] Delete comment error:', err);
          showNotice(getFriendlyFirestoreErrorMessage(err, 'Could not remove comment.'), 'error');
        }
      },
    });
  };

  // --- CATEGORIES & TAGS HANDLERS ---
  const saveCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingCategory || !db || savingCategory) return;
    if (!(editingCategory.name || '').trim()) {
      showNotice('Category name is required.', 'error');
      return;
    }
    if (!(editingCategory.group || '').trim()) {
      showNotice('Navigation group name is required.', 'error');
      return;
    }
    setSavingCategory(true);
    try {
      const res = await saveCategoryToFirestore(editingCategory, db.categories, db.posts);
      setDb({ ...db, categories: res.categories, posts: res.posts });
      void triggerSiteRevalidate();
      setEditingCategory(null);
      setCustomGroupMode(false);
      showNotice('Category saved to Firestore!');
    } catch (err) {
      console.error('[AdminDashboard] Save category error:', err);
      showNotice(getFriendlyFirestoreErrorMessage(err, 'Could not save category.'), 'error');
    } finally {
      setSavingCategory(false);
    }
  };

  const requestDeleteCategory = (cat: CategoryItem) => {
    if (!db) return;
    setConfirmState({
      title: 'Delete Category?',
      description: `Delete "${cat.name}"? Existing articles using this category will remain accessible until reassigned.`,
      confirmLabel: 'Delete Category',
      destructive: true,
      action: async () => {
        try {
          const nextCategories = await deleteCategoryFromFirestore(cat.id, db.categories);
          setDb({ ...db, categories: nextCategories });
          void triggerSiteRevalidate();
          showNotice('Category deleted from Firestore.');
        } catch (err) {
          console.error('[AdminDashboard] Delete category error:', err);
          showNotice(getFriendlyFirestoreErrorMessage(err, 'Failed to delete category.'), 'error');
        }
      },
    });
  };

  const handleRenameTag = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!renamingTag || !db || savingTag) return;
    if (!renamingTag.newTag.trim()) {
      showNotice('New tag name cannot be empty.', 'error');
      return;
    }
    setSavingTag(true);
    try {
      const nextPosts = await renameTagInFirestore(renamingTag.oldTag, renamingTag.newTag, db.posts);
      setDb({ ...db, posts: nextPosts });
      void triggerSiteRevalidate();
      setRenamingTag(null);
      showNotice('Tag renamed across all articles.');
    } catch (err) {
      console.error('[AdminDashboard] Rename tag error:', err);
      showNotice(getFriendlyFirestoreErrorMessage(err, 'Could not rename tag.'), 'error');
    } finally {
      setSavingTag(false);
    }
  };

  const requestDeleteTag = (tagName: string) => {
    if (!db) return;
    setConfirmState({
      title: 'Remove Tag?',
      description: `Remove the tag "${tagName}" from all articles?`,
      confirmLabel: 'Remove Tag',
      destructive: true,
      action: async () => {
        try {
          const nextPosts = await deleteTagFromFirestore(tagName, db.posts);
          setDb({ ...db, posts: nextPosts });
          void triggerSiteRevalidate();
          showNotice(`Removed tag "${tagName}".`);
        } catch (err) {
          console.error('[AdminDashboard] Delete tag error:', err);
          showNotice(getFriendlyFirestoreErrorMessage(err, 'Could not remove tag.'), 'error');
        }
      },
    });
  };

  // --- BANNER ADS HANDLERS ---
  const handleSaveAd = async (ad: Partial<BannerAdItem>): Promise<{ ok: boolean; error?: string }> => {
    if (!db || !settingsDraft) return { ok: false, error: 'Dashboard data not loaded.' };
    try {
      const res = await saveBannerAdToFirestore(ad, db.bannerAds || [], settingsDraft);
      setDb({ ...db, bannerAds: res.bannerAds, settings: res.settings });
      setSettingsDraft(res.settings);
      void triggerSiteRevalidate();
      showNotice('Banner advertisement saved to Firestore!');
      return { ok: true };
    } catch (err) {
      console.error('[AdminDashboard] Save banner ad error:', err);
      const msg = getFriendlyFirestoreErrorMessage(err, 'Could not save advertisement.');
      showNotice(msg, 'error');
      return { ok: false, error: msg };
    }
  };

  const handleToggleAd = async (id: string, enabled: boolean) => {
    if (!db || !settingsDraft) return;
    try {
      const res = await toggleBannerAdInFirestore(id, enabled, db.bannerAds || [], settingsDraft);
      setDb({ ...db, bannerAds: res.bannerAds, settings: res.settings });
      setSettingsDraft(res.settings);
      void triggerSiteRevalidate();
      showNotice(enabled ? 'Advertisement enabled on frontend.' : 'Advertisement disabled.');
    } catch (err) {
      console.error('[AdminDashboard] Toggle ad error:', err);
      showNotice(getFriendlyFirestoreErrorMessage(err, 'Could not toggle ad status.'), 'error');
    }
  };

  const handleTogglePostAds = async (post: PostItem, adsEnabled: boolean) => {
    if (!db) return;
    try {
      const nextPosts = await togglePostAdsEnabledInFirestore(post, adsEnabled, db.posts);
      setDb({ ...db, posts: nextPosts });
      if (editingPost?.id === post.id) {
        setEditingPost({ ...editingPost, adsEnabled });
      }
      void triggerSiteRevalidate();
      showNotice(
        adsEnabled
          ? `Ads enabled for "${post.title}".`
          : `Ads disabled for "${post.title}".`
      );
    } catch (err) {
      console.error('[AdminDashboard] Toggle post ads error:', err);
      showNotice(getFriendlyFirestoreErrorMessage(err, 'Could not update post ad settings.'), 'error');
    }
  };

  const handleTogglePageAds = async (page: PageItem, adsEnabled: boolean) => {
    if (!db) return;
    try {
      const nextPages = await togglePageAdsEnabledInFirestore(page, adsEnabled, db.pages);
      setDb({ ...db, pages: nextPages });
      if (editingPage?.id === page.id) {
        setEditingPage({ ...editingPage, adsEnabled });
      }
      void triggerSiteRevalidate();
      showNotice(
        adsEnabled
          ? `Ads enabled for "${page.title}".`
          : `Ads disabled for "${page.title}".`
      );
    } catch (err) {
      console.error('[AdminDashboard] Toggle page ads error:', err);
      showNotice(getFriendlyFirestoreErrorMessage(err, 'Could not update page ad settings.'), 'error');
    }
  };

  const requestDeleteAd = (id: string) => {
    if (!db || !settingsDraft) return;
    const target = db.bannerAds?.find((a) => a.id === id);
    setConfirmState({
      title: 'Delete Banner Advertisement?',
      description: `Permanently delete "${target?.name || 'this advertisement'}"? It will immediately stop appearing on the website.`,
      confirmLabel: 'Delete Advertisement',
      destructive: true,
      action: async () => {
        try {
          const res = await deleteBannerAdFromFirestore(id, db.bannerAds || [], settingsDraft);
          setDb({ ...db, bannerAds: res.bannerAds, settings: res.settings });
          setSettingsDraft(res.settings);
          void triggerSiteRevalidate();
          showNotice('Banner advertisement deleted.');
        } catch (err) {
          console.error('[AdminDashboard] Delete ad error:', err);
          showNotice(getFriendlyFirestoreErrorMessage(err, 'Failed to delete advertisement.'), 'error');
        }
      },
    });
  };

  const saveAdsTxt = async (content: string) => {
    if (!settingsDraft || !db) return;
    try {
      const { settings: saved, skipped } = await patchSettingsInFirestore({}, settingsDraft, {
        adsTxt: content,
        currentAdsTxt: adsTxt,
      });
      if (skipped) {
        showNotice('No changes to ads.txt.');
        return;
      }
      setSettingsDraft(saved);
      setDb({ ...db, settings: saved });
      setAdsTxt(content);
      void triggerSiteRevalidate();
      showNotice('ads.txt saved in Firestore!');
    } catch (err) {
      console.error('[AdminDashboard] Save ads.txt error:', err);
      showNotice(getFriendlyFirestoreErrorMessage(err, 'Failed to update ads.txt.'), 'error');
    }
  };

  // --- LAYOUT HANDLERS ---
  const saveLayoutAndColors = async (
    layout: LayoutSettings,
    colors: Pick<
      SiteSettings,
      'blushBg' | 'surfaceWhite' | 'charcoalInk' | 'sageAccent' | 'blushBadgeBg'
    >
  ) => {
    if (!settingsDraft || !db) return;
    const preservedLayout: LayoutSettings = {
      ...layout,
      ...(settingsDraft.layout?.navManaged ? { navManaged: true } : {}),
    };
    try {
      const { settings: saved, skipped } = await patchSettingsInFirestore(
        { ...colors, layout: preservedLayout },
        settingsDraft
      );
      if (skipped) {
        showNotice('No layout or color changes to save.');
        return;
      }
      setSettingsDraft(saved);
      setDb({ ...db, settings: saved });
      void triggerSiteRevalidate();
      showNotice('Website layout & design saved to Firestore!');
    } catch (err) {
      console.error('[AdminDashboard] Save layout error:', err);
      showNotice(
        getFriendlyFirestoreErrorMessage(err, 'Failed to save layout configuration.'),
        'error'
      );
    }
  };

  const requestResetLayout = () => {
    if (!settingsDraft || !db) return;
    setConfirmState({
      title: 'Reset Website Layout to Defaults?',
      description:
        'This will restore all website sections to visible and reset homepage ordering and headings to default values.',
      confirmLabel: 'Reset Layout',
      destructive: false,
      action: async () => {
        try {
          const resetLayout: LayoutSettings = {
            ...CLIENT_DEFAULT_LAYOUT,
            ...(settingsDraft.layout?.navManaged ? { navManaged: true } : {}),
          };
          const { settings: saved } = await patchSettingsInFirestore(
            { layout: resetLayout },
            settingsDraft
          );
          setDb({ ...db, settings: saved });
          setSettingsDraft(saved);
          void triggerSiteRevalidate();
          showNotice('Layout restored to defaults.');
        } catch (err) {
          console.error('[AdminDashboard] Reset layout error:', err);
          showNotice(getFriendlyFirestoreErrorMessage(err, 'Could not reset layout.'), 'error');
        }
      },
    });
  };

  const toggleGlobalAds = async (enabled: boolean) => {
    if (!settingsDraft || !db) return;
    const baseSections = settingsDraft.layout?.sections || CLIENT_DEFAULT_LAYOUT.sections;
    const nextLayout: LayoutSettings = {
      ...(settingsDraft.layout || CLIENT_DEFAULT_LAYOUT),
      sections: {
        ...baseSections,
        adsEnabled: enabled,
      },
    };
    try {
      const { settings: saved } = await patchSettingsInFirestore(
        { layout: nextLayout },
        settingsDraft
      );
      setDb({ ...db, settings: saved });
      setSettingsDraft(saved);
      void triggerSiteRevalidate();
      showNotice(enabled ? 'Global advertisements enabled.' : 'Global advertisements paused.');
    } catch (err) {
      console.error('[AdminDashboard] Toggle global ads error:', err);
      showNotice(getFriendlyFirestoreErrorMessage(err, 'Could not update ad visibility.'), 'error');
    }
  };

  // --- PAGES & INBOX HANDLERS ---
  const savePage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingPage || !db || !settingsDraft || savingPage) return;
    if (!(editingPage.title || '').trim()) {
      showNotice('Page title is required.', 'error');
      return;
    }
    setSavingPage(true);
    try {
      const nextPages = await savePageToFirestore(editingPage, db.pages, settingsDraft);
      setDb({ ...db, pages: nextPages });
      setEditingPage(null);
      void triggerSiteRevalidate();
      showNotice('Page saved to Firestore!');
    } catch (err) {
      console.error('[AdminDashboard] Save page error:', err);
      showNotice(getFriendlyFirestoreErrorMessage(err, 'Could not save page.'), 'error');
    } finally {
      setSavingPage(false);
    }
  };

  const requestDeletePage = (pg: PageItem) => {
    if (!db) return;
    setConfirmState({
      title: 'Delete Custom Page?',
      description: `Permanently delete "/p/${pg.slug}"?`,
      confirmLabel: 'Delete Page',
      destructive: true,
      action: async () => {
        try {
          const nextPages = await deletePageFromFirestore(pg, db.pages);
          setDb({ ...db, pages: nextPages });
          void triggerSiteRevalidate();
          showNotice('Page deleted.');
        } catch (err) {
          console.error('[AdminDashboard] Delete page error:', err);
          showNotice(getFriendlyFirestoreErrorMessage(err, 'Cannot delete core page.'), 'error');
        }
      },
    });
  };

  const requestDeleteMessage = (id: string) => {
    if (!db) return;
    setConfirmState({
      title: 'Delete Contact Message?',
      description: 'Remove this contact inquiry permanently from Firestore?',
      confirmLabel: 'Delete Message',
      destructive: true,
      action: async () => {
        setDeletingMessageId(id);
        try {
          const nextMessages = await deleteContactMessageFromFirestore(
            id,
            db.contactMessages || []
          );
          setDb({ ...db, contactMessages: nextMessages });
          showNotice('Contact message deleted from Firestore.');
        } catch (err) {
          console.error('[AdminDashboard] Delete contact message error:', err);
          showNotice(getFriendlyFirestoreErrorMessage(err, 'Failed to delete message.'), 'error');
        } finally {
          setDeletingMessageId(null);
        }
      },
    });
  };

  const requestRemoveSubscriber = (subscriber: SubscriberRecord) => {
    if (!db) return;
    setConfirmState({
      title: 'Remove Newsletter Subscriber?',
      description: `Remove ${subscriber.email} from the Firestore subscriber list?`,
      confirmLabel: 'Remove Subscriber',
      destructive: true,
      action: async () => {
        setDeletingSubscriberId(subscriber.id);
        try {
          const nextSubscribers = await deleteNewsletterSubscriberFromFirestore(
            subscriber.id,
            subscribers
          );
          setSubscribers(nextSubscribers);
          setDb({
            ...db,
            newsletterSubscribers: nextSubscribers.map((s) => s.email),
          });
          showNotice('Subscriber deleted from Firestore.');
        } catch (err) {
          console.error('[AdminDashboard] Delete subscriber error:', err);
          showNotice(getFriendlyFirestoreErrorMessage(err, 'Failed to remove subscriber.'), 'error');
        } finally {
          setDeletingSubscriberId(null);
        }
      },
    });
  };

  // --- SETTINGS & MENUS HANDLERS ---
  const savePartialSettings = async (
    updates: Partial<SiteSettings>,
    options?: { successMessage?: string }
  ): Promise<boolean> => {
    if (!settingsDraft || !db || saveSettingsLockRef.current) return false;
    saveSettingsLockRef.current = true;
    setSavingSettings(true);
    try {
      const { settings: saved, skipped } = await patchSettingsInFirestore(updates, settingsDraft);
      if (skipped) {
        showNotice('No changes to save.');
        return true;
      }
      setSettingsDraft(saved);
      setDb({ ...db, settings: saved });
      if (updates.navLinks) {
        broadcastNavUpdate(saved.navLinks);
      }
      void triggerSiteRevalidate();
      showNotice(options?.successMessage || 'Settings saved to Firestore!');
      return true;
    } catch (err) {
      console.error('[AdminDashboard] Save settings error:', err);
      showNotice(getFriendlyFirestoreErrorMessage(err, 'Failed to save settings.'), 'error');
      return false;
    } finally {
      saveSettingsLockRef.current = false;
      setSavingSettings(false);
    }
  };

  // --- COMPUTED METRICS & FILTERS ---
  const tagCounts = useMemo(() => {
    if (!db) return [];
    const map = new Map<string, { tag: string; count: number }>();
    for (const p of db.posts) {
      for (const raw of p.tags || []) {
        const clean = raw.trim();
        if (!clean) continue;
        const key = clean.toLowerCase();
        const hit = map.get(key);
        if (hit) hit.count += 1;
        else map.set(key, { tag: clean, count: 1 });
      }
    }
    return Array.from(map.values()).sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag));
  }, [db]);

  const filteredPosts = useMemo(() => {
    if (!db) return [];
    const q = postSearch.trim().toLowerCase();
    return db.posts.filter((p) => {
      const status = p.status === 'draft' ? 'draft' : 'published';
      if (postStatusFilter !== 'all' && status !== postStatusFilter) return false;
      if (postCategoryFilter !== 'all' && p.categorySlug !== postCategoryFilter) return false;
      if (
        q &&
        !p.title.toLowerCase().includes(q) &&
        !p.category.toLowerCase().includes(q) &&
        !(p.tags || []).some((t) => t.toLowerCase().includes(q))
      ) {
        return false;
      }
      return true;
    });
  }, [db, postSearch, postStatusFilter, postCategoryFilter]);

  const filteredMedia = useMemo(() => {
    const q = mediaSearch.trim().toLowerCase();
    if (!q) return mediaFiles;
    return mediaFiles.filter((m) => m.toLowerCase().includes(q));
  }, [mediaFiles, mediaSearch]);

  const handlePostContentChange = useCallback((html: string) => {
    setPostDirty(true);
    setEditingPost((prev) => (prev ? { ...prev, content: html } : prev));
  }, []);

  const handlePostTocChange = useCallback((enabled: boolean) => {
    setPostDirty(true);
    setEditingPost((prev) => (prev ? { ...prev, tocEnabled: enabled } : prev));
  }, []);

  const handlePostAffiliateProductsChange = useCallback(
    (nextProducts: NonNullable<PostItem['affiliateProducts']>) => {
      setPostDirty(true);
      setEditingPost((prev) =>
        prev
          ? {
              ...prev,
              affiliateProducts: nextProducts.length > 0 ? nextProducts : undefined,
            }
          : prev
      );
    },
    []
  );

  const handlePostAlignmentChange = useCallback((next: ResponsiveTextAlignment) => {
    setPostDirty(true);
    setEditingPost((prev) =>
      prev
        ? {
            ...prev,
            textAlignDesktop: next.desktop,
            textAlignMobile: next.mobile,
            textAlignHeadings: next.includeHeadings === false ? false : undefined,
            textAlignOverride: next.overrideInline === true ? true : undefined,
          }
        : prev
    );
  }, []);

  const postResponsiveAlignment = useMemo<ResponsiveTextAlignment>(
    () => ({
      desktop: editingPost?.textAlignDesktop,
      mobile: editingPost?.textAlignMobile,
      includeHeadings: editingPost?.textAlignHeadings,
      overrideInline: editingPost?.textAlignOverride,
    }),
    [
      editingPost?.textAlignDesktop,
      editingPost?.textAlignMobile,
      editingPost?.textAlignHeadings,
      editingPost?.textAlignOverride,
    ]
  );

  const handlePageContentChange = useCallback((html: string) => {
    setEditingPage((prev) => (prev ? { ...prev, content: html } : prev));
  }, []);

  const handleRichEditorBlur = useCallback(() => {
    void draftControllerRef.current?.flushNow('blur');
  }, []);

  const mergedDraftCards = useMemo(() => {
    void localDraftsRevision;
    const byId = new Map<
      string,
      {
        draftId: string;
        blogId: string | null;
        title: string;
        updatedAt: number;
        syncedToDb: boolean;
        hasUnsyncedLocal: boolean;
        remoteDraft: PostDraft | null;
        localDraft: LocalPostDraftRecord | null;
      }
    >();

    for (const remote of adminDrafts) {
      byId.set(remote.id, {
        draftId: remote.id,
        blogId: remote.blogId,
        title: remote.title,
        updatedAt: getPostDraftTimestampMs(remote),
        syncedToDb: true,
        hasUnsyncedLocal: false,
        remoteDraft: remote,
        localDraft: null,
      });
    }

    for (const local of listLocalDrafts()) {
      const existing = byId.get(local.draftId);
      const localUnsynced = local.version > local.lastSyncedVersion;
      if (existing) {
        existing.localDraft = local;
        if (localUnsynced) {
          existing.hasUnsyncedLocal = true;
          existing.title = local.snapshot.title || existing.title;
          existing.updatedAt = Math.max(existing.updatedAt, local.clientUpdatedAt);
        }
      } else {
        byId.set(local.draftId, {
          draftId: local.draftId,
          blogId: local.blogId,
          title: local.snapshot.title,
          updatedAt: local.clientUpdatedAt,
          syncedToDb: false,
          hasUnsyncedLocal: true,
          remoteDraft: null,
          localDraft: local,
        });
      }
    }

    return Array.from(byId.values()).sort((a, b) => b.updatedAt - a.updatedAt);
  }, [adminDrafts, localDraftsRevision]);

  const draftBlogIdSet = useMemo(() => {
    const ids = new Set<string>();
    for (const card of mergedDraftCards) {
      if (card.blogId) ids.add(card.blogId);
    }
    return ids;
  }, [mergedDraftCards]);



  const navItems: {
    id: AdminTab;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
    count?: number;
  }[] = [
    { id: 'overview', label: 'Overview', icon: LayoutDashboard },
    { id: 'posts', label: 'Posts & Drafts', icon: FileText, count: db?.posts.length },
    {
      id: 'categories',
      label: 'Categories & Tags',
      icon: FolderOpen,
      count: db?.categories.length,
    },
    { id: 'ads', label: 'Banner Ads', icon: Megaphone, count: db?.bannerAds?.length },
    { id: 'layout', label: 'Website Layout', icon: LayoutTemplate },
    { id: 'menus', label: 'Navigation & Footer', icon: Compass },
    {
      id: 'pages',
      label: 'Pages & Inbox',
      icon: MessageSquare,
      count: db?.contactMessages?.length,
    },
    { id: 'settings', label: 'Site, SEO & Account', icon: Settings },
    { id: 'media', label: 'Media Library', icon: Upload, count: mediaFiles.length },
  ];

  const activeNavLabel = navItems.find((n) => n.id === tab)?.label || 'Dashboard';
  const publishedCount = db ? db.posts.filter((p) => p.status !== 'draft').length : 0;
  const draftCount = db ? db.posts.filter((p) => p.status === 'draft').length : 0;
  const activeAdsCount = db ? (db.bannerAds || []).filter((a) => a.enabled).length : 0;
  const isEditingContent =
    (tab === 'posts' && Boolean(editingPost)) || (tab === 'pages' && Boolean(editingPage));

  return (
    <div className={`${isEditingContent ? 'w-full' : 'max-w-[1360px]'} mx-auto px-4 sm:px-6 py-6`}>
      {/* Global Toast Notification */}
      {toast && (
        <div
          role="status"
          className={`fixed bottom-5 right-5 z-50 max-w-sm rounded-xl px-4 py-3 shadow-[0_14px_40px_rgba(43,43,43,0.18)] border flex items-start gap-2.5 text-xs ${
            toast.type === 'error'
              ? 'bg-rose-50 border-rose-200 text-rose-900'
              : 'bg-white border-[#8A9A8B]/40 text-[#2B2B2B]'
          }`}
        >
          {toast.type === 'error' ? (
            <AlertCircle className="w-4 h-4 text-rose-700 shrink-0 mt-0.5" />
          ) : (
            <CheckCircle2 className="w-4 h-4 text-[#5E6E5F] shrink-0 mt-0.5" />
          )}
          <span className="flex-1 leading-relaxed font-medium">{toast.message}</span>
          <button
            type="button"
            onClick={() => setToast(null)}
            aria-label="Dismiss notification"
            className="p-0.5 rounded hover:bg-black/5 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Confirmation Dialog */}
      <ConfirmDialog
        open={Boolean(confirmState)}
        title={confirmState?.title || ''}
        description={confirmState?.description || ''}
        confirmLabel={confirmState?.confirmLabel || 'Confirm'}
        destructive={confirmState?.destructive}
        busy={confirmBusy}
        onConfirm={runConfirmed}
        onCancel={() => {
          if (!confirmBusy) setConfirmState(null);
        }}
      />

      {/* Post Preview Modal */}
      {settingsDraft && (
        <PostPreviewModal
          post={previewPost}
          settings={settingsDraft}
          onClose={() => setPreviewPost(null)}
        />
      )}

      {/* Dashboard Shell: Sidebar + Main Viewport */}
      <div className="grid grid-cols-1 lg:grid-cols-[248px_minmax(0,1fr)] gap-6 items-start">
        {/* Left Navigation Sidebar */}
        <aside className="bg-white rounded-xl border border-[#2B2B2B]/10 p-3.5 lg:sticky lg:top-24">
          <div className="flex items-center justify-between gap-2 pb-3 mb-2 border-b border-[#2B2B2B]/10 px-1.5">
            <div className="min-w-0">
              <div className="text-[11px] font-semibold text-[#5E6E5F]">Admin Studio</div>
              <div className="font-display text-base font-bold truncate">
                {db?.settings.siteTitle || 'Glow Living Decor'}
              </div>
            </div>
            <button
              type="button"
              onClick={() => setMobileNavOpen((v) => !v)}
              aria-label="Toggle Admin Navigation"
              className="lg:hidden p-2 rounded-lg bg-[#FFF0F5] cursor-pointer"
            >
              {mobileNavOpen ? <X className="w-4 h-4" /> : <Menu className="w-4 h-4" />}
            </button>
          </div>

          <nav
            aria-label="Admin Dashboard Sections"
            className={`${mobileNavOpen ? 'flex' : 'hidden'} lg:flex flex-col gap-1`}
          >
            {navItems.map((item) => {
              const Icon = item.icon;
              const active = tab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    if (tab === 'posts' && item.id !== 'posts') {
                      draftControllerRef.current?.flushLocalNow();
                      void draftControllerRef.current?.flushNow('tab-switch');
                    }
                    setTab(item.id);
                    setMobileNavOpen(false);
                  }}
                  aria-current={active ? 'page' : undefined}
                  className={`w-full px-3 py-2.5 rounded-xl text-xs font-medium flex items-center justify-between gap-2 cursor-pointer transition-colors ${
                    active
                      ? 'bg-[#2B2B2B] text-white'
                      : 'text-[#2B2B2B] hover:bg-[#FFF0F5]'
                  }`}
                >
                  <span className="flex items-center gap-2.5 min-w-0">
                    <Icon className="w-4 h-4 shrink-0" />
                    <span className="truncate">{item.label}</span>
                  </span>
                  {typeof item.count === 'number' && (
                    <span
                      className={`text-[11px] tabular-nums ${
                        active ? 'text-white/80' : 'text-[#6B6266]'
                      }`}
                    >
                      {item.count}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>
        </aside>

        {/* Main Content Viewport */}
        <div className="min-w-0 space-y-6">
          {/* Top Bar */}
          <div className="bg-white rounded-xl px-5 py-4 border border-[#2B2B2B]/10 flex flex-wrap items-center justify-between gap-4">
            <div>
              <div className="text-[11px] text-[#6B6266]">
                Admin Dashboard / <span className="text-[#2B2B2B] font-medium">{activeNavLabel}</span>
              </div>
              <h1 className="font-display text-xl sm:text-2xl font-bold">{activeNavLabel}</h1>
            </div>
            <div className="flex flex-wrap items-center gap-2.5">
              <Link
                href="/"
                target="_blank"
                rel="noopener noreferrer"
                className="px-3.5 py-2 rounded-xl border border-[#2B2B2B]/15 text-xs font-medium hover:bg-[#FFF0F5] inline-flex items-center gap-1.5 whitespace-nowrap"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                <span>View Live Site</span>
              </Link>
              <button
                type="button"
                onClick={handleLogout}
                className="px-3.5 py-2 rounded-xl bg-[#2B2B2B] text-white text-xs font-medium hover:bg-rose-700 transition-colors cursor-pointer inline-flex items-center gap-1.5 whitespace-nowrap"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span>Sign Out</span>
              </button>
            </div>
          </div>

          {(loadingDb && !db) || !db || !settingsDraft ? (
            <div className="bg-white rounded-xl p-10 border border-[#2B2B2B]/10 text-center text-sm text-[#6B6266]">
              Loading dashboard data...
            </div>
          ) : (
            <>
              {/* OVERVIEW TAB */}
              {tab === 'overview' && (
                <div className="space-y-6">
                  <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                    {[
                      {
                        label: 'Published Articles',
                        value: publishedCount,
                        hint: `${draftCount} Drafts`,
                        target: 'posts' as AdminTab,
                      },
                      {
                        label: 'Active Banner Ads',
                        value: activeAdsCount,
                        hint: `${db.bannerAds?.length || 0} Total Units`,
                        target: 'ads' as AdminTab,
                      },
                      {
                        label: 'Categories & Tags',
                        value: db.categories.length,
                        hint: `${tagCounts.length} Tags`,
                        target: 'categories' as AdminTab,
                      },
                      {
                        label: 'Inbox & Subscribers',
                        value: (db.contactMessages?.length || 0) + (db.newsletterSubscribers?.length || 0),
                        hint: `${db.contactMessages?.length || 0} Messages · ${db.newsletterSubscribers?.length || 0} Subscribers`,
                        target: 'pages' as AdminTab,
                      },
                    ].map((stat) => (
                      <button
                        key={stat.label}
                        type="button"
                        onClick={() => setTab(stat.target)}
                        className="bg-white rounded-xl p-5 border border-[#2B2B2B]/10 text-left hover:border-[#8A9A8B] transition-colors cursor-pointer"
                      >
                        <div className="text-xs text-[#6B6266] mb-1">{stat.label}</div>
                        <div className="font-display text-3xl font-bold tabular-nums mb-1">
                          {stat.value}
                        </div>
                        <div className="text-[11px] text-[#5E6E5F] font-medium">{stat.hint}</div>
                      </button>
                    ))}
                  </div>

                  {/* Firebase Firestore & Cloudinary Sync Panel */}
                  <div className="bg-white rounded-xl p-6 border border-[#2B2B2B]/10 space-y-4">
                    <div className="flex flex-wrap items-start justify-between gap-4">
                      <div>
                        <h2 className="font-display text-lg font-semibold flex items-center gap-2">
                          <Database className="w-4 h-4 text-[#5E6E5F]" />
                          <span>Firebase Firestore &amp; Cloudinary Sync</span>
                        </h2>
                        <p className="text-xs text-[#6B6266] mt-1">
                          {!isAdminUser
                            ? 'Connect your verified Firebase admin session (zsham433@gmail.com) to sync live Firestore data, subscribers, and inbox messages.'
                            : firestoreSeeded
                              ? 'Live editorial content is synced directly with Firestore and media uploads go to Cloudinary (preset: glow_uploads).'
                              : 'Firestore is connected — click "Fill Missing Seed Docs" to initialize missing default settings, categories, or pages (existing edits preserved).'}
                        </p>
                      </div>
                      <span
                        className={`text-[11px] font-semibold px-2.5 py-1 rounded-md ${
                          !isAdminUser
                            ? 'bg-amber-50 text-amber-800'
                            : firestoreSeeded
                              ? 'bg-emerald-50 text-emerald-800'
                              : 'bg-amber-50 text-amber-800'
                        }`}
                      >
                        {!isAdminUser
                          ? 'Firebase Auth Needed'
                          : firestoreSeeded
                            ? 'Firestore Connected'
                            : 'Ready to Sync'}
                      </span>
                    </div>

                    <div className="flex flex-wrap gap-3">
                      <button
                        type="button"
                        onClick={handleMigrateToFirestore}
                        disabled={migratingFirestore}
                        className="px-4 py-2 rounded-xl bg-[#2B2B2B] text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer hover:bg-[#8A9A8B] disabled:opacity-50"
                      >
                        <Database className="w-3.5 h-3.5" />
                        <span>
                          {migratingFirestore
                            ? 'Syncing Missing Docs...'
                            : 'Fill Missing Seed Docs'}
                        </span>
                      </button>
                      <button
                        type="button"
                        onClick={handleMigrateImagesToCloudinary}
                        disabled={migratingImages}
                        className="px-4 py-2 rounded-xl bg-[#FFF0F5] border border-[#2B2B2B]/15 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer hover:bg-[#FCE4EC] disabled:opacity-50"
                      >
                        <HardDriveUpload className="w-3.5 h-3.5" />
                        <span>
                          {migratingImages
                            ? 'Uploading to Cloudinary...'
                            : 'Migrate /images/ to Cloudinary'}
                        </span>
                      </button>
                    </div>
                  </div>

                  <div className="bg-white rounded-xl p-6 border border-[#2B2B2B]/10 space-y-4">
                    <h2 className="font-display text-lg font-semibold">Quick Actions</h2>
                    <div className="flex flex-wrap gap-3">
                      <button
                        type="button"
                        onClick={() => {
                          setTab('posts');
                          openPostForEditing(buildBlankNewPost(db, settingsDraft), '');
                        }}
                        className="px-4 py-2 rounded-xl bg-[#2B2B2B] text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer hover:bg-[#8A9A8B]"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        <span>Write New Article</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setTab('ads')}
                        className="px-4 py-2 rounded-xl bg-[#FFF0F5] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer hover:bg-[#FCE4EC]"
                      >
                        <Megaphone className="w-3.5 h-3.5" />
                        <span>Manage Banner Ads</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setTab('layout')}
                        className="px-4 py-2 rounded-xl bg-[#FFF0F5] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer hover:bg-[#FCE4EC]"
                      >
                        <LayoutTemplate className="w-3.5 h-3.5" />
                        <span>Configure Website Layout</span>
                      </button>
                    </div>
                  </div>
                </div>
              )}

              {/* POSTS & DRAFTS TAB */}
              {tab === 'posts' && (
                <div className="space-y-6">
                  <div className="bg-white rounded-xl p-5 border border-[#2B2B2B]/10 flex flex-wrap items-center justify-between gap-4">
                    <div className="flex flex-wrap items-center gap-2.5 flex-1 min-w-[260px]">
                      <div className="relative flex-1 min-w-[180px] max-w-xs">
                        <Search className="w-3.5 h-3.5 text-[#6B6266] absolute left-3 top-1/2 -translate-y-1/2" />
                        <input
                          type="search"
                          value={postSearch}
                          onChange={(e) => setPostSearch(e.target.value)}
                          placeholder="Search posts or tags..."
                          className="w-full pl-8 pr-3 py-2 rounded-xl border border-[#2B2B2B]/15 text-xs outline-none focus:border-[#8A9A8B]"
                        />
                      </div>
                      <select
                        value={postStatusFilter}
                        onChange={(e) =>
                          setPostStatusFilter(e.target.value as 'all' | 'published' | 'draft')
                        }
                        className="px-3 py-2 rounded-xl border border-[#2B2B2B]/15 text-xs bg-white"
                      >
                        <option value="all">All Statuses ({db.posts.length})</option>
                        <option value="published">Published ({publishedCount})</option>
                        <option value="draft">Drafts ({draftCount})</option>
                      </select>
                      <select
                        value={postCategoryFilter}
                        onChange={(e) => setPostCategoryFilter(e.target.value)}
                        className="px-3 py-2 rounded-xl border border-[#2B2B2B]/15 text-xs bg-white"
                      >
                        <option value="all">All Categories</option>
                        {db.categories.map((c) => (
                          <option key={c.id} value={c.slug}>
                            {c.name}
                          </option>
                        ))}
                      </select>
                    </div>

                    <button
                      type="button"
                      onClick={() =>
                        openPostForEditing(buildBlankNewPost(db, settingsDraft), '')
                      }
                      className="px-4 py-2 rounded-xl bg-[#8A9A8B] text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer hover:opacity-90"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>New Post</span>
                    </button>
                  </div>

                  {/* Autosaved / Unsaved Drafts Recovery Strip */}
                  {!editingPost && mergedDraftCards.length > 0 && (
                    <div
                      data-testid="unsaved-drafts-strip"
                      className="bg-white rounded-xl p-5 border border-[#2B2B2B]/10 space-y-3"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <Clock className="w-4 h-4 text-[#5E6E5F]" />
                          <h2 className="font-display text-base font-semibold">
                            Unsaved Drafts ({mergedDraftCards.length})
                          </h2>
                        </div>
                        <span className="text-[11px] text-[#6B6266]">
                          Automatically saved privately — never published until you click Publish
                        </span>
                      </div>
                      <div className="divide-y divide-[#2B2B2B]/10 border-t border-[#2B2B2B]/10">
                        {mergedDraftCards.map((card) => {
                          const linkedPost = card.blogId
                            ? db.posts.find((p) => p.id === card.blogId) || null
                            : null;
                          const displayTitle =
                            (card.title || '').trim() ||
                            linkedPost?.title ||
                            'Untitled article';
                          const savedLabel = card.updatedAt
                            ? new Date(card.updatedAt).toLocaleString()
                            : '';
                          return (
                            <div
                              key={card.draftId}
                              className="py-3 first:pt-3 last:pb-0 flex flex-wrap items-center justify-between gap-3"
                            >
                              <div className="min-w-0 flex-1">
                                <div className="flex flex-wrap items-center gap-2">
                                  <span className="text-sm font-semibold truncate">
                                    {displayTitle}
                                  </span>
                                  <span className="text-[11px] font-medium px-2 py-0.5 rounded-md bg-[#FFF0F5] text-[#2B2B2B]">
                                    {linkedPost
                                      ? linkedPost.status === 'draft'
                                        ? 'Edits to draft'
                                        : 'Edits to published post'
                                      : 'New article draft'}
                                  </span>
                                  {card.hasUnsyncedLocal && (
                                    <span className="text-[11px] font-medium px-2 py-0.5 rounded-md bg-amber-50 text-amber-800">
                                      Saved locally · pending sync
                                    </span>
                                  )}
                                </div>
                                <div className="text-[11px] text-[#6B6266] mt-0.5">
                                  {card.syncedToDb && !card.hasUnsyncedLocal
                                    ? 'Synced to database'
                                    : 'Local browser backup'}
                                  {savedLabel ? ` · Last saved ${savedLabel}` : ''}
                                </div>
                              </div>
                              <div className="flex items-center gap-2 shrink-0">
                                <button
                                  type="button"
                                  onClick={() => {
                                    if (linkedPost) {
                                      openPostForEditing(
                                        { ...linkedPost, status: linkedPost.status || 'published' },
                                        (linkedPost.tags || []).join(', '),
                                        {
                                          mode: 'resume_draft',
                                          explicitDraftId: card.draftId,
                                          remoteDraftOverride: card.remoteDraft,
                                          localDraftOverride: card.localDraft,
                                        }
                                      );
                                    } else {
                                      const base = buildBlankNewPost(db, settingsDraft);
                                      openPostForEditing(base, '', {
                                          mode: 'resume_draft',
                                          explicitDraftId: card.draftId,
                                          remoteDraftOverride: card.remoteDraft,
                                          localDraftOverride: card.localDraft,
                                        }
                                      );
                                    }
                                  }}
                                  className="px-3 py-1.5 rounded-lg bg-[#2B2B2B] text-white text-xs font-medium hover:bg-[#8A9A8B] transition-colors cursor-pointer"
                                >
                                  Resume Draft
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setConfirmState({
                                      title: 'Discard Saved Draft?',
                                      description: linkedPost
                                        ? `Delete the autosaved changes for "${displayTitle}"? Your live published article will stay untouched.`
                                        : `Permanently delete the unsaved draft "${displayTitle}"?`,
                                      confirmLabel: 'Discard Draft',
                                      destructive: true,
                                      action: () => discardDraft(card.draftId, card.blogId),
                                    });
                                  }}
                                  className="px-3 py-1.5 rounded-lg border border-[#2B2B2B]/15 text-xs font-medium text-rose-700 hover:bg-rose-50 cursor-pointer"
                                >
                                  Discard
                                </button>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {/* Create / Edit Post Form */}
                  {editingPost && (
                    <form
                      onSubmit={(e) => savePost(e)}
                      onPointerDownCapture={() => {
                        lastFormPointerDownRef.current = Date.now();
                      }}
                      onFocusCapture={cancelFormBlurFlush}
                      onBlurCapture={(e) => {
                        const formEl = e.currentTarget;
                        if (e.relatedTarget instanceof Node && formEl.contains(e.relatedTarget)) {
                          cancelFormBlurFlush();
                          return;
                        }
                        draftControllerRef.current?.flushLocalNow();
                        cancelFormBlurFlush();
                        formBlurTimerRef.current = window.setTimeout(() => {
                          formBlurTimerRef.current = null;
                          if (!formEl.isConnected) return;
                          const active = document.activeElement;
                          if (active instanceof Node && formEl.contains(active)) return;
                          if (
                            (active === null ||
                              active === document.body ||
                              active === document.documentElement) &&
                            Date.now() - lastFormPointerDownRef.current < 300
                          ) {
                            return;
                          }
                          void draftControllerRef.current?.flushNow('blur');
                        }, 140);
                      }}
                      className="bg-white rounded-xl p-6 border border-[#2B2B2B]/10 space-y-5"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-[#2B2B2B]/10">
                        <div className="space-y-0.5">
                          <h2 className="font-display text-lg font-semibold">
                            {editingPost.id ? 'Edit Article' : 'Create New Article'}
                          </h2>
                          <DraftStatusBadge
                            state={draftSaveState}
                            editingPublished={Boolean(
                              editingPost.id && editingPost.status !== 'draft'
                            )}
                            onRetry={() => {
                              void draftControllerRef.current?.flushNow('manual-retry');
                            }}
                          />
                        </div>
                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            onClick={() =>
                              setPreviewPost({
                                ...editingPost,
                                tags: postTagsInput
                                  .split(',')
                                  .map((t) => t.trim())
                                  .filter(Boolean),
                              })
                            }
                            className="px-3.5 py-1.5 rounded-xl bg-[#FFF0F5] text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer hover:bg-[#FCE4EC]"
                          >
                            <Eye className="w-3.5 h-3.5" />
                            <span>Preview Post</span>
                          </button>
                        </div>
                      </div>

                      {draftRecoveryBanner && (
                        <div
                          data-testid="draft-recovery-banner"
                          className={`px-3.5 py-2.5 rounded-xl border flex flex-wrap items-center justify-between gap-2 text-xs ${
                            draftRecoveryBanner.kind === 'auto_restored'
                              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                              : 'bg-amber-50 border-amber-200 text-amber-900'
                          }`}
                        >
                          <span className="inline-flex items-center gap-1.5">
                            <RotateCcw className="w-3.5 h-3.5 shrink-0" />
                            <span>
                              {draftRecoveryBanner.kind === 'auto_restored'
                                ? `Draft restored from ${
                                    draftRecoveryBanner.source === 'database'
                                      ? 'database'
                                      : 'local backup'
                                  } (${new Date(draftRecoveryBanner.savedAt).toLocaleString()}).`
                                : draftRecoveryBanner.kind === 'local_unsynced'
                                  ? `Newer unsynchronized local edits from ${new Date(
                                      draftRecoveryBanner.savedAt
                                    ).toLocaleString()} were found in this browser.`
                                  : `An autosaved ${
                                      draftRecoveryBanner.source === 'database'
                                        ? 'database'
                                        : 'local'
                                    } draft from ${new Date(
                                      draftRecoveryBanner.savedAt
                                    ).toLocaleString()} was found for this article.`}
                            </span>
                          </span>
                          <div className="flex flex-wrap items-center gap-2">
                            {draftRecoveryBanner.kind === 'local_unsynced' && (
                              <>
                                <button
                                  type="button"
                                  onClick={() => {
                                    const applied = applyDraftSnapshotToPost(
                                      draftRecoveryBanner.snapshot,
                                      editingPost
                                    );
                                    setEditingPost(applied.post);
                                    setPostTagsInput(applied.tagsInput);
                                    setPostDirty(true);
                                    setDraftRecoveryBanner(null);
                                    removeLegacyLocalDraft(editingPost.id);
                                    draftControllerRef.current?.notifyChange(
                                      draftRecoveryBanner.snapshot
                                    );
                                    void draftControllerRef.current?.flushNow('manual-retry');
                                    showNotice('Restored your newer local edits.');
                                  }}
                                  className="px-2.5 py-1 rounded-lg bg-[#2B2B2B] text-white text-[11px] font-medium cursor-pointer hover:bg-[#8A9A8B]"
                                >
                                  Restore Local Edits
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    if (editingDraftId) removeLocalDraft(editingDraftId);
                                    removeLegacyLocalDraft(editingPost.id);
                                    setLocalDraftsRevision((r) => r + 1);
                                    setDraftRecoveryBanner(null);
                                    showNotice('Kept the database draft.');
                                  }}
                                  className="px-2.5 py-1 rounded-lg bg-white border border-amber-300 text-amber-900 text-[11px] font-medium cursor-pointer hover:bg-amber-100"
                                >
                                  Keep Database Draft
                                </button>
                              </>
                            )}
                            {draftRecoveryBanner.kind === 'available' && (
                              <>
                                <button
                                  type="button"
                                  onClick={() => {
                                    const applied = applyDraftSnapshotToPost(
                                      draftRecoveryBanner.snapshot,
                                      editingPost
                                    );
                                    setEditingPost(applied.post);
                                    setPostTagsInput(applied.tagsInput);
                                    if (editingDraftId) {
                                      writeActiveEditorSession({
                                        draftId: editingDraftId,
                                        blogId: editingPost.id || null,
                                        updatedAt: Date.now(),
                                      });
                                    }
                                    if (draftRecoveryBanner.source === 'database') {
                                      setPostDirty(false);
                                      draftControllerRef.current?.markBaseline(
                                        draftRecoveryBanner.snapshot,
                                        {
                                          version: draftRecoveryBanner.version,
                                          savedAt: draftRecoveryBanner.savedAt,
                                          synced: true,
                                        }
                                      );
                                    } else {
                                      setPostDirty(true);
                                      removeLegacyLocalDraft(editingPost.id);
                                      draftControllerRef.current?.notifyChange(
                                        draftRecoveryBanner.snapshot
                                      );
                                    }
                                    setDraftRecoveryBanner(null);
                                    showNotice('Restored your autosaved draft.');
                                  }}
                                  className="px-2.5 py-1 rounded-lg bg-[#2B2B2B] text-white text-[11px] font-medium cursor-pointer hover:bg-[#8A9A8B]"
                                >
                                  Restore Draft
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    if (!editingDraftId) return;
                                    void discardDraft(editingDraftId, editingPost.id || null);
                                  }}
                                  className="px-2.5 py-1 rounded-lg bg-white border border-amber-300 text-amber-900 text-[11px] font-medium cursor-pointer hover:bg-amber-100"
                                >
                                  Discard Draft
                                </button>
                              </>
                            )}
                            {draftRecoveryBanner.kind === 'auto_restored' && (
                              <button
                                type="button"
                                onClick={() => setDraftRecoveryBanner(null)}
                                className="px-2.5 py-1 rounded-lg bg-white border border-emerald-300 text-emerald-900 text-[11px] font-medium cursor-pointer hover:bg-emerald-100"
                              >
                                Dismiss
                              </button>
                            )}
                          </div>
                        </div>
                      )}

                      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                        <div>
                          <label className="block text-xs font-medium mb-1">Post Title *</label>
                          <input
                            type="text"
                            required
                            value={editingPost.title || ''}
                            onChange={(e) => {
                              setPostDirty(true);
                              setEditingPost({ ...editingPost, title: e.target.value });
                            }}
                            placeholder="Enter article title..."
                            className="w-full px-3.5 py-2 rounded-xl border border-[#2B2B2B]/15 text-sm outline-none focus:border-[#8A9A8B]"
                          />
                        </div>
                        <div>
                          <label className="block text-xs font-medium mb-1">
                            URL Slug (auto-generated if blank)
                          </label>
                          <input
                            type="text"
                            value={editingPost.slug || ''}
                            onChange={(e) => {
                              setPostDirty(true);
                              setEditingPost({ ...editingPost, slug: e.target.value });
                            }}
                            placeholder="auto-generated-from-title"
                            className="w-full px-3.5 py-2 rounded-xl border border-[#2B2B2B]/15 text-sm font-mono outline-none focus:border-[#8A9A8B]"
                          />
                        </div>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                        <div>
                          <label className="block text-xs font-medium mb-1">Status</label>
                          <select
                            value={editingPost.status || 'published'}
                            onChange={(e) => {
                              setPostDirty(true);
                              setEditingPost({
                                ...editingPost,
                                status: e.target.value as PostStatus,
                              });
                            }}
                            className="w-full px-3.5 py-2 rounded-xl border border-[#2B2B2B]/15 text-sm bg-white"
                          >
                            <option value="published">Published (Live)</option>
                            <option value="draft">Draft (Private)</option>
                          </select>
                        </div>
                        <div>
                          <label className="block text-xs font-medium mb-1">Category</label>
                          <select
                            value={editingPost.category || ''}
                            onChange={(e) => {
                              setPostDirty(true);
                              const cat = db.categories.find((c) => c.name === e.target.value);
                              setEditingPost({
                                ...editingPost,
                                category: e.target.value,
                                categorySlug: cat?.slug || '',
                              });
                            }}
                            className="w-full px-3.5 py-2 rounded-xl border border-[#2B2B2B]/15 text-sm bg-white"
                          >
                            {db.categories.map((c) => (
                              <option key={c.id} value={c.name}>
                                {c.name} ({c.group})
                              </option>
                            ))}
                          </select>
                        </div>
                        <div>
                          <label className="block text-xs font-medium mb-1">Publish Date</label>
                          <input
                            type="date"
                            value={editingPost.publishedAt || ''}
                            onChange={(e) => {
                              setPostDirty(true);
                              setEditingPost({ ...editingPost, publishedAt: e.target.value });
                            }}
                            className="w-full px-3.5 py-2 rounded-xl border border-[#2B2B2B]/15 text-sm"
                          />
                        </div>
                        <div>
                          <label className="block text-xs font-medium mb-1">Read Time</label>
                          <input
                            type="text"
                            value={editingPost.readTime || '5 min read'}
                            onChange={(e) => {
                              setPostDirty(true);
                              setEditingPost({ ...editingPost, readTime: e.target.value });
                            }}
                            className="w-full px-3.5 py-2 rounded-xl border border-[#2B2B2B]/15 text-sm"
                          />
                        </div>
                      </div>

                      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                        <div>
                          <label className="block text-xs font-medium mb-1">
                            Tags (comma separated)
                          </label>
                          <input
                            type="text"
                            value={postTagsInput}
                            onChange={(e) => {
                              setPostDirty(true);
                              setPostTagsInput(e.target.value);
                            }}
                            placeholder="e.g. Travertine, Warm Minimalism, Linen"
                            className="w-full px-3.5 py-2 rounded-xl border border-[#2B2B2B]/15 text-sm outline-none focus:border-[#8A9A8B]"
                          />
                        </div>
                        <div>
                          <label className="block text-xs font-medium mb-1">Author Name</label>
                          <input
                            type="text"
                            value={editingPost.author || settingsDraft.authorName}
                            onChange={(e) => {
                              setPostDirty(true);
                              setEditingPost({ ...editingPost, author: e.target.value });
                            }}
                            className="w-full px-3.5 py-2 rounded-xl border border-[#2B2B2B]/15 text-sm"
                          />
                        </div>
                      </div>

                      {/* Featured Image + Media Picker */}
                      <div>
                        <label className="block text-xs font-medium mb-1">Featured Image URL</label>
                        <div className="flex flex-wrap gap-2 items-center">
                          {editingPost.imageUrl && (
                            <img
                              src={editingPost.imageUrl}
                              alt="Featured preview"
                              className="w-10 h-10 rounded-lg object-cover border border-[#2B2B2B]/10 shrink-0"
                            />
                          )}
                          <input
                            type="text"
                            value={editingPost.imageUrl || ''}
                            onChange={(e) => {
                              setPostDirty(true);
                              setEditingPost({ ...editingPost, imageUrl: e.target.value });
                            }}
                            className="flex-1 min-w-[220px] px-3.5 py-2 rounded-xl border border-[#2B2B2B]/15 text-sm"
                          />
                          <button
                            type="button"
                            onClick={() => setShowMediaPickerForPost((v) => !v)}
                            className="px-3.5 py-2 rounded-xl border border-[#2B2B2B]/15 text-xs font-medium hover:bg-[#FFF0F5] cursor-pointer"
                          >
                            {showMediaPickerForPost ? 'Hide Library' : 'Choose from Library'}
                          </button>
                          <label className="px-4 py-2 rounded-xl bg-[#FFF0F5] border border-[#2B2B2B]/15 text-xs font-medium cursor-pointer hover:bg-[#FCE4EC]">
                            {uploadingPostImage ? 'Uploading...' : 'Upload Image'}
                            <input
                              type="file"
                              accept="image/*"
                              disabled={uploadingPostImage}
                              className="hidden"
                              onChange={async (e) => {
                                const f = e.target.files?.[0];
                                if (!f) return;
                                setUploadingPostImage(true);
                                try {
                                  const url = await uploadFile(f);
                                  if (url) {
                                    setPostDirty(true);
                                    setEditingPost({ ...editingPost, imageUrl: url });
                                  }
                                } finally {
                                  setUploadingPostImage(false);
                                  e.target.value = '';
                                }
                              }}
                            />
                          </label>
                        </div>

                        {showMediaPickerForPost && (
                          <div className="mt-3 p-3 rounded-xl bg-[#FFF0F5] grid grid-cols-4 sm:grid-cols-6 gap-2 max-h-44 overflow-y-auto">
                            {mediaFiles.map((url) => (
                              <button
                                key={url}
                                type="button"
                                onClick={() => {
                                  setPostDirty(true);
                                  setEditingPost({ ...editingPost, imageUrl: url });
                                  setShowMediaPickerForPost(false);
                                }}
                                className="rounded-lg overflow-hidden border border-[#2B2B2B]/15 hover:border-[#2B2B2B] cursor-pointer bg-white"
                              >
                                <img
                                  src={url}
                                  alt={url}
                                  className="w-full h-16 object-cover"
                                />
                              </button>
                            ))}
                          </div>
                        )}
                      </div>

                      <div>
                        <label className="block text-xs font-medium mb-1">Short Excerpt</label>
                        <textarea
                          rows={2}
                          value={editingPost.excerpt || ''}
                          onChange={(e) => {
                            setPostDirty(true);
                            setEditingPost({ ...editingPost, excerpt: e.target.value });
                          }}
                          className="w-full px-3.5 py-2 rounded-xl border border-[#2B2B2B]/15 text-sm"
                        />
                      </div>

                      <div className="w-full min-w-0">
                        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 mb-1.5">
                          <label className="block text-xs font-medium">Article Body *</label>
                          <span
                            className="hidden sm:inline-block h-4 w-px bg-[#2B2B2B]/15"
                            aria-hidden="true"
                          />
                          <TocToggleControl
                            enabled={editingPost.tocEnabled === true}
                            onChange={handlePostTocChange}
                          />
                        </div>
                        <RichTextEditor
                          key={editingPost.id || editingDraftId || 'new-post'}
                          value={editingPost.content || ''}
                          onChange={handlePostContentChange}
                          onUploadImage={uploadFile}
                          draftNotice={localDraftNotice}
                          responsiveAlignment={postResponsiveAlignment}
                          onChangeResponsiveAlignment={handlePostAlignmentChange}
                          onEditorBlur={handleRichEditorBlur}
                          tocEnabled={editingPost.tocEnabled === true}
                        />
                      </div>

                      <AffiliateLinksEditor
                        products={editingPost.affiliateProducts || []}
                        onChange={handlePostAffiliateProductsChange}
                      />

                      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                        <div>
                          <label className="block text-xs font-medium mb-1">SEO Title</label>
                          <input
                            type="text"
                            value={editingPost.seoTitle || ''}
                            onChange={(e) => {
                              setPostDirty(true);
                              setEditingPost({ ...editingPost, seoTitle: e.target.value });
                            }}
                            className="w-full px-3.5 py-2 rounded-xl border border-[#2B2B2B]/15 text-sm"
                          />
                        </div>
                        <div>
                          <label className="block text-xs font-medium mb-1">
                            SEO Meta Description
                          </label>
                          <input
                            type="text"
                            value={editingPost.seoDescription || ''}
                            onChange={(e) => {
                              setPostDirty(true);
                              setEditingPost({ ...editingPost, seoDescription: e.target.value });
                            }}
                            className="w-full px-3.5 py-2 rounded-xl border border-[#2B2B2B]/15 text-sm"
                          />
                        </div>
                      </div>

                      <div className="flex flex-wrap gap-6 text-xs">
                        <label className="inline-flex items-center gap-2 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={Boolean(editingPost.featuredInSlider)}
                            onChange={(e) => {
                              setPostDirty(true);
                              setEditingPost({
                                ...editingPost,
                                featuredInSlider: e.target.checked,
                              });
                            }}
                          />
                          <span>Feature in Homepage Slider</span>
                        </label>
                        <label className="inline-flex items-center gap-2 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={Boolean(editingPost.trending)}
                            onChange={(e) => {
                              setPostDirty(true);
                              setEditingPost({ ...editingPost, trending: e.target.checked });
                            }}
                          />
                          <span>Show in Trending Grid</span>
                        </label>
                        <label className="inline-flex items-center gap-2 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={editingPost.adsEnabled !== false}
                            onChange={(e) => {
                              setPostDirty(true);
                              setEditingPost({ ...editingPost, adsEnabled: e.target.checked });
                            }}
                          />
                          <span>Show Advertisements on This Post</span>
                        </label>
                        {(editingPost.status || 'published') === 'published' && (
                          <label className="inline-flex items-center gap-2 cursor-pointer text-[#5E6E5F] font-medium">
                            <input
                              type="checkbox"
                              checked={notifySubscribersOnPublish}
                              onChange={(e) => setNotifySubscribersOnPublish(e.target.checked)}
                            />
                            <span>Email newsletter subscribers on publish</span>
                          </label>
                        )}
                      </div>

                      {/* Existing Post Comments Moderation */}
                      {editingPost.id && (editingPost.comments?.length || 0) > 0 && (
                        <div className="pt-4 border-t border-[#2B2B2B]/10 space-y-2">
                          <div className="text-xs font-semibold">
                            Reader Comments ({editingPost.comments?.length})
                          </div>
                          <div className="space-y-2">
                            {editingPost.comments!.map((c) => (
                              <div
                                key={c.id}
                                className="p-3 rounded-xl bg-[#FFF0F5] flex items-start justify-between gap-3 text-xs"
                              >
                                <div>
                                  <strong>{c.author}</strong> ·{' '}
                                  <span className="text-[#6B6266]">{c.date}</span>
                                  <p className="mt-1 text-[#2B2B2B]/85">{c.body}</p>
                                </div>
                                <button
                                  type="button"
                                  onClick={() => requestDeleteComment(editingPost.id!, c.id)}
                                  className="p-1.5 rounded-lg text-rose-700 hover:bg-rose-50 cursor-pointer shrink-0"
                                  title="Delete Comment"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}

                      <div className="flex flex-wrap items-center gap-3 pt-2">
                        <button
                          type="submit"
                          disabled={savingPost}
                          className="px-5 py-2 rounded-xl bg-[#2B2B2B] text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer hover:bg-[#8A9A8B] disabled:opacity-50"
                        >
                          <Save className="w-3.5 h-3.5" />
                          <span>
                            {savingPost
                              ? 'Saving...'
                              : editingPost.status === 'draft'
                                ? 'Save Draft'
                                : editingPost.id
                                  ? 'Update & Publish'
                                  : 'Publish Post'}
                          </span>
                        </button>
                        {editingPost.status === 'draft' && (
                          <button
                            type="button"
                            disabled={savingPost}
                            onClick={(e) => savePost(e, 'published')}
                            className="px-4 py-2 rounded-xl bg-[#8A9A8B] text-white text-xs font-semibold cursor-pointer hover:opacity-90 disabled:opacity-50"
                          >
                            Publish Now
                          </button>
                        )}
                        <button
                          type="button"
                          disabled={savingPost}
                          onClick={handleClosePostEditor}
                          className="px-4 py-2 rounded-xl border border-[#2B2B2B]/15 text-xs font-medium cursor-pointer hover:bg-[#FFF0F5]"
                        >
                          Cancel
                        </button>
                        {editingDraftId &&
                          (postDirty ||
                            draftSaveState.status === 'saved' ||
                            draftSaveState.status === 'retrying' ||
                            draftSaveState.status === 'permission_denied' ||
                            draftSaveState.status === 'session_expired' ||
                            draftSaveState.hasPendingChanges) && (
                            <button
                              type="button"
                              disabled={savingPost}
                              onClick={() => {
                                const targetId = editingDraftId;
                                const targetBlogId = editingPost.id || null;
                                setConfirmState({
                                  title: 'Discard Draft?',
                                  description: targetBlogId
                                    ? 'Permanently delete your autosaved changes and close the editor? Your published article will remain unchanged.'
                                    : 'Permanently delete this unsaved draft and close the editor?',
                                  confirmLabel: 'Discard Draft',
                                  destructive: true,
                                  action: () =>
                                    discardDraft(targetId, targetBlogId, { closeEditor: true }),
                                });
                              }}
                              className="px-4 py-2 rounded-xl border border-rose-200 text-rose-700 text-xs font-medium cursor-pointer hover:bg-rose-50 disabled:opacity-50"
                            >
                              Discard Draft
                            </button>
                          )}
                      </div>
                    </form>
                  )}

                  {/* Posts List */}
                  <div className="bg-white rounded-xl border border-[#2B2B2B]/10 overflow-hidden">
                    {filteredPosts.length === 0 ? (
                      <div className="p-8 text-center text-xs text-[#6B6266]">
                        No articles match your current filter.
                      </div>
                    ) : (
                      <div className="divide-y divide-[#2B2B2B]/10">
                        {filteredPosts.map((post) => {
                          const isDraft = post.status === 'draft';
                          return (
                            <div
                              key={post.id}
                              className="p-4 flex flex-wrap items-center justify-between gap-4 hover:bg-[#FFF0F5]/30 transition-colors"
                            >
                              <div className="flex items-center gap-3 min-w-0 flex-1">
                                <img
                                  src={post.imageUrl}
                                  alt={post.title}
                                  className="w-12 h-12 rounded-lg object-cover shrink-0"
                                />
                                <div className="min-w-0">
                                  <div className="flex flex-wrap items-center gap-2">
                                    <span className="text-sm font-semibold truncate">
                                      {post.title}
                                    </span>
                                    <span
                                      className={`text-[11px] font-medium px-2 py-0.5 rounded-md ${
                                        isDraft
                                          ? 'bg-amber-50 text-amber-800'
                                          : 'bg-emerald-50 text-emerald-800'
                                      }`}
                                    >
                                      {isDraft ? 'Draft' : 'Published'}
                                    </span>
                                    {draftBlogIdSet.has(post.id) && (
                                      <span className="text-[11px] font-medium px-2 py-0.5 rounded-md bg-[#FFF0F5] text-[#5E6E5F]">
                                        Autosaved edits
                                      </span>
                                    )}
                                  </div>
                                  <div className="text-xs text-[#6B6266]">
                                    {post.category} · {post.publishedAt}
                                    {post.featuredInSlider ? ' · Slider' : ''}
                                    {post.trending ? ' · Trending' : ''}
                                    {(post.tags?.length || 0) > 0
                                      ? ` · Tags: ${post.tags!.join(', ')}`
                                      : ''}
                                  </div>
                                </div>
                              </div>
                              <div className="flex flex-wrap items-center gap-2">
                                <Link
                                  href={`/post/${post.slug}${isDraft ? '?preview=1' : ''}`}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="px-3 py-1.5 rounded-lg border border-[#2B2B2B]/10 text-xs hover:bg-[#FFF0F5]"
                                >
                                  {isDraft ? 'Preview' : 'View'}
                                </Link>
                                <button
                                  type="button"
                                  disabled={togglingPostId === post.id}
                                  onClick={() => togglePostStatus(post)}
                                  className="px-3 py-1.5 rounded-lg border border-[#2B2B2B]/10 text-xs font-medium hover:bg-[#FFF0F5] cursor-pointer disabled:opacity-50"
                                >
                                  {togglingPostId === post.id
                                    ? 'Updating...'
                                    : isDraft
                                      ? 'Publish'
                                      : 'Unpublish'}
                                </button>
                                <button
                                  type="button"
                                  disabled={loadingEditPostId === post.id}
                                  onClick={() => handleEditExistingPost(post)}
                                  className="px-3 py-1.5 rounded-lg bg-[#FFF0F5] text-xs font-medium cursor-pointer hover:bg-[#FCE4EC] disabled:opacity-50"
                                >
                                  {loadingEditPostId === post.id ? 'Loading...' : 'Edit'}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => requestDeletePost(post)}
                                  aria-label={`Delete ${post.title}`}
                                  className="p-1.5 rounded-lg text-rose-700 hover:bg-rose-50 cursor-pointer"
                                >
                                  <Trash2 className="w-4 h-4" />
                                </button>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* CATEGORIES & TAGS TAB */}
              {tab === 'categories' && (
                <div className="space-y-6">
                  <div className="bg-white rounded-xl p-5 border border-[#2B2B2B]/10 flex flex-wrap items-center justify-between gap-4">
                    <div>
                      <h2 className="font-display text-xl font-semibold">Manage Categories</h2>
                      <p className="text-xs text-[#6B6266]">
                        Editing a category automatically updates all assigned articles.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setCustomGroupMode(false);
                        setEditingCategory({
                          name: '',
                          slug: '',
                          group: 'Beauty Care',
                          description: '',
                          imageUrl: '',
                        });
                      }}
                      className="px-4 py-2 rounded-xl bg-[#8A9A8B] text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>New Category</span>
                    </button>
                  </div>

                  {editingCategory && (
                    <form
                      onSubmit={saveCategory}
                      className="bg-white rounded-xl p-6 border border-[#2B2B2B]/10 space-y-4"
                    >
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                        <div>
                          <label className="block text-xs font-medium mb-1">Name *</label>
                          <input
                            type="text"
                            required
                            value={editingCategory.name || ''}
                            onChange={(e) =>
                              setEditingCategory({ ...editingCategory, name: e.target.value })
                            }
                            className="w-full px-3.5 py-2 rounded-xl border border-[#2B2B2B]/15 text-sm"
                          />
                        </div>
                        <div>
                          <label className="block text-xs font-medium mb-1">Slug</label>
                          <input
                            type="text"
                            value={editingCategory.slug || ''}
                            onChange={(e) =>
                              setEditingCategory({ ...editingCategory, slug: e.target.value })
                            }
                            className="w-full px-3.5 py-2 rounded-xl border border-[#2B2B2B]/15 text-sm font-mono"
                          />
                        </div>
                        <div>
                          <label className="block text-xs font-medium mb-1">
                            Navigation Group
                          </label>
                          {(() => {
                            const groupOptions = ['Beauty Care', 'Home Living'];
                            for (const c of db.categories) {
                              const g = (c.group || '').trim();
                              if (
                                g &&
                                !groupOptions.some((opt) => opt.toLowerCase() === g.toLowerCase())
                              ) {
                                groupOptions.push(g);
                              }
                            }
                            const currentGroup = (editingCategory.group || '').trim();
                            const isKnownOption = groupOptions.some(
                              (opt) => opt.toLowerCase() === currentGroup.toLowerCase()
                            );
                            const selectValue =
                              customGroupMode || (!isKnownOption && currentGroup.length > 0)
                                ? '__custom__'
                                : currentGroup || 'Beauty Care';

                            return (
                              <>
                                <select
                                  value={selectValue}
                                  onChange={(e) => {
                                    const val = e.target.value;
                                    if (val === '__custom__') {
                                      setCustomGroupMode(true);
                                      setEditingCategory({
                                        ...editingCategory,
                                        group: isKnownOption ? '' : currentGroup,
                                      });
                                    } else {
                                      setCustomGroupMode(false);
                                      setEditingCategory({ ...editingCategory, group: val });
                                    }
                                  }}
                                  className="w-full px-3.5 py-2 rounded-xl border border-[#2B2B2B]/15 text-sm bg-white"
                                >
                                  {groupOptions.map((grp) => (
                                    <option key={grp} value={grp}>
                                      {grp}
                                    </option>
                                  ))}
                                  <option value="__custom__">+ Custom Group...</option>
                                </select>
                                {(customGroupMode || (!isKnownOption && currentGroup.length > 0)) && (
                                  <input
                                    type="text"
                                    required
                                    value={editingCategory.group || ''}
                                    onChange={(e) =>
                                      setEditingCategory({
                                        ...editingCategory,
                                        group: e.target.value,
                                      })
                                    }
                                    placeholder="e.g. Wellness, Lifestyle, Seasonal"
                                    className="mt-2 w-full px-3.5 py-2 rounded-xl border border-[#2B2B2B]/15 text-sm"
                                  />
                                )}
                              </>
                            );
                          })()}
                        </div>
                      </div>
                      <div>
                        <label className="block text-xs font-medium mb-1">Description</label>
                        <input
                          type="text"
                          value={editingCategory.description || ''}
                          onChange={(e) =>
                            setEditingCategory({
                              ...editingCategory,
                              description: e.target.value,
                            })
                          }
                          className="w-full px-3.5 py-2 rounded-xl border border-[#2B2B2B]/15 text-sm"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium mb-1">
                          Category Cover Image (Cloudinary)
                        </label>
                        <div className="flex flex-wrap items-center gap-2">
                          {editingCategory.imageUrl && (
                            <img
                              src={editingCategory.imageUrl}
                              alt={editingCategory.name || 'Category'}
                              className="w-10 h-10 rounded-lg object-cover border border-[#2B2B2B]/10 shrink-0"
                            />
                          )}
                          <input
                            type="text"
                            value={editingCategory.imageUrl || ''}
                            onChange={(e) =>
                              setEditingCategory({
                                ...editingCategory,
                                imageUrl: e.target.value,
                              })
                            }
                            placeholder="Optional Cloudinary image URL..."
                            className="flex-1 min-w-[200px] px-3.5 py-2 rounded-xl border border-[#2B2B2B]/15 text-sm"
                          />
                          <label className="px-3.5 py-2 rounded-xl bg-[#FFF0F5] border border-[#2B2B2B]/15 text-xs font-medium cursor-pointer hover:bg-[#FCE4EC]">
                            {uploadingCategoryImage ? 'Uploading...' : 'Upload Image'}
                            <input
                              type="file"
                              accept="image/*"
                              disabled={uploadingCategoryImage}
                              className="hidden"
                              onChange={async (e) => {
                                const f = e.target.files?.[0];
                                if (!f) return;
                                setUploadingCategoryImage(true);
                                try {
                                  const url = await uploadFile(f);
                                  if (url) {
                                    setEditingCategory((prev) =>
                                      prev ? { ...prev, imageUrl: url } : prev
                                    );
                                  }
                                } finally {
                                  setUploadingCategoryImage(false);
                                  e.target.value = '';
                                }
                              }}
                            />
                          </label>
                        </div>
                      </div>
                      <div className="flex gap-3">
                        <button
                          type="submit"
                          disabled={savingCategory}
                          className="px-5 py-2 rounded-xl bg-[#2B2B2B] text-white text-xs font-medium cursor-pointer disabled:opacity-50"
                        >
                          {savingCategory ? 'Saving...' : 'Save Category'}
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditingCategory(null)}
                          className="px-4 py-2 rounded-xl border border-[#2B2B2B]/15 text-xs font-medium cursor-pointer"
                        >
                          Cancel
                        </button>
                      </div>
                    </form>
                  )}

                  <div className="bg-white rounded-xl divide-y divide-[#2B2B2B]/10 border border-[#2B2B2B]/10">
                    {db.categories.length === 0 ? (
                      <div className="p-6 text-center text-xs text-[#6B6266]">
                        No categories yet.
                      </div>
                    ) : (
                      db.categories.map((cat) => {
                        const count = db.posts.filter((p) => p.categorySlug === cat.slug).length;
                        return (
                          <div key={cat.id} className="p-4 flex items-center justify-between gap-4">
                            <div className="flex items-center gap-3 min-w-0">
                              {cat.imageUrl && (
                                <img
                                  src={cat.imageUrl}
                                  alt={cat.name}
                                  className="w-10 h-10 rounded-lg object-cover border border-[#2B2B2B]/10 shrink-0"
                                />
                              )}
                              <div className="min-w-0">
                                <div className="text-sm font-semibold">
                                  {cat.name}{' '}
                                  <span className="text-xs font-normal text-[#8A9A8B]">
                                    · {cat.group} ·{' '}
                                    <span className="tabular-nums">{count} posts</span>
                                  </span>
                                </div>
                                <div className="text-xs text-[#6B6266]">{cat.description}</div>
                              </div>
                            </div>
                            <div className="flex items-center gap-2">
                              <button
                                type="button"
                                onClick={() => {
                                  setCustomGroupMode(false);
                                  setEditingCategory(cat);
                                }}
                                className="px-3 py-1.5 rounded-lg bg-[#FFF0F5] text-xs font-medium cursor-pointer"
                              >
                                Edit
                              </button>
                              <button
                                type="button"
                                onClick={() => requestDeleteCategory(cat)}
                                aria-label={`Delete ${cat.name}`}
                                className="p-1.5 rounded-lg text-rose-700 hover:bg-rose-50 cursor-pointer"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            </div>
                          </div>
                        );
                      })
                    )}
                  </div>

                  {/* Tags Manager */}
                  <div className="bg-white rounded-xl p-6 border border-[#2B2B2B]/10 space-y-4">
                    <div className="flex items-center justify-between">
                      <div>
                        <h3 className="font-display text-lg font-semibold inline-flex items-center gap-2">
                          <Tag className="w-4 h-4 text-[#8A9A8B]" />
                          <span>Article Tags ({tagCounts.length})</span>
                        </h3>
                        <p className="text-xs text-[#6B6266]">
                          Rename or remove tags across all articles. Add new tags directly inside any article editor.
                        </p>
                      </div>
                    </div>

                    {renamingTag && (
                      <form
                        onSubmit={handleRenameTag}
                        className="p-4 rounded-xl bg-[#FFF0F5] flex flex-wrap items-center gap-3"
                      >
                        <span className="text-xs font-medium">
                          Rename &ldquo;{renamingTag.oldTag}&rdquo; to:
                        </span>
                        <input
                          type="text"
                          required
                          value={renamingTag.newTag}
                          onChange={(e) =>
                            setRenamingTag({ ...renamingTag, newTag: e.target.value })
                          }
                          className="px-3 py-1.5 rounded-lg border border-[#2B2B2B]/15 text-xs bg-white"
                        />
                        <button
                          type="submit"
                          disabled={savingTag}
                          className="px-3.5 py-1.5 rounded-lg bg-[#2B2B2B] text-white text-xs font-medium cursor-pointer disabled:opacity-50"
                        >
                          {savingTag ? 'Updating...' : 'Save Tag Name'}
                        </button>
                        <button
                          type="button"
                          onClick={() => setRenamingTag(null)}
                          className="px-3 py-1.5 rounded-lg border border-[#2B2B2B]/15 text-xs bg-white cursor-pointer"
                        >
                          Cancel
                        </button>
                      </form>
                    )}

                    {tagCounts.length === 0 ? (
                      <p className="text-xs text-[#6B6266]">
                        No tags assigned to articles yet.
                      </p>
                    ) : (
                      <div className="divide-y divide-[#2B2B2B]/10 border border-[#2B2B2B]/10 rounded-xl">
                        {tagCounts.map((item) => (
                          <div
                            key={item.tag}
                            className="px-4 py-2.5 flex items-center justify-between gap-3 text-xs"
                          >
                            <div>
                              <span className="font-semibold">{item.tag}</span>
                              <span className="text-[#6B6266] ml-2 tabular-nums">
                                ({item.count} {item.count === 1 ? 'article' : 'articles'})
                              </span>
                            </div>
                            <div className="flex items-center gap-2">
                              <button
                                type="button"
                                onClick={() =>
                                  setRenamingTag({ oldTag: item.tag, newTag: item.tag })
                                }
                                className="px-2.5 py-1 rounded-lg bg-[#FFF0F5] font-medium cursor-pointer"
                              >
                                Rename
                              </button>
                              <button
                                type="button"
                                onClick={() => requestDeleteTag(item.tag)}
                                aria-label={`Delete tag ${item.tag}`}
                                className="p-1 rounded-lg text-rose-700 hover:bg-rose-50 cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* BANNER ADS TAB */}
              {tab === 'ads' && (
                <BannerAdsPanel
                  bannerAds={db.bannerAds || []}
                  adsTxt={adsTxt}
                  adsEnabledGlobally={settingsDraft.layout?.sections.adsEnabled ?? true}
                  posts={db.posts}
                  pages={db.pages}
                  onSaveAd={handleSaveAd}
                  onToggleAd={handleToggleAd}
                  onDeleteAd={requestDeleteAd}
                  onSaveAdsTxt={saveAdsTxt}
                  onToggleGlobalAds={toggleGlobalAds}
                  onTogglePostAds={handleTogglePostAds}
                  onTogglePageAds={handleTogglePageAds}
                />
              )}

              {/* WEBSITE LAYOUT & DESIGN TAB */}
              {tab === 'layout' && (
                <LayoutManagerPanel
                  settings={settingsDraft}
                  onSaveLayoutAndColors={saveLayoutAndColors}
                  onRequestReset={requestResetLayout}
                />
              )}

              {/* NAVIGATION & FOOTER TAB */}
              {tab === 'menus' && (
                <MenusManagerPanel
                  settings={settingsDraft}
                  categories={db.categories}
                  pages={db.pages}
                  onSaveMenus={savePartialSettings}
                  onNotice={showNotice}
                />
              )}

              {/* PAGES & INBOX TAB */}
              {tab === 'pages' && (
                <div className="space-y-6">
                  <div className="bg-white rounded-xl p-5 border border-[#2B2B2B]/10 flex flex-wrap items-center justify-between gap-4">
                    <div>
                      <h2 className="font-display text-xl font-semibold">Manage Pages</h2>
                      <p className="text-xs text-[#6B6266]">
                        Edit About, Contact, Privacy Policy, Disclaimer, or create custom pages.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        setEditingPage({
                          title: '',
                          slug: '',
                          subtitle: '',
                          content: '<h2>Section Heading</h2><p>Page copy...</p>',
                          seoTitle: '',
                          seoDescription: '',
                          showInNav: false,
                          showInFooter: true,
                        })
                      }
                      className="px-4 py-2 rounded-xl bg-[#8A9A8B] text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>New Custom Page</span>
                    </button>
                  </div>

                  {editingPage && (
                    <form
                      onSubmit={savePage}
                      className="bg-white rounded-xl p-6 border border-[#2B2B2B]/10 space-y-4"
                    >
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                        <div>
                          <label className="block text-xs font-medium mb-1">Page Title *</label>
                          <input
                            type="text"
                            required
                            value={editingPage.title || ''}
                            onChange={(e) =>
                              setEditingPage({ ...editingPage, title: e.target.value })
                            }
                            className="w-full px-3.5 py-2 rounded-xl border border-[#2B2B2B]/15 text-sm"
                          />
                        </div>
                        <div>
                          <label className="block text-xs font-medium mb-1">Slug</label>
                          <input
                            type="text"
                            value={editingPage.slug || ''}
                            onChange={(e) =>
                              setEditingPage({ ...editingPage, slug: e.target.value })
                            }
                            className="w-full px-3.5 py-2 rounded-xl border border-[#2B2B2B]/15 text-sm font-mono"
                          />
                        </div>
                      </div>
                      <div>
                        <label className="block text-xs font-medium mb-1">Subtitle</label>
                        <input
                          type="text"
                          value={editingPage.subtitle || ''}
                          onChange={(e) =>
                            setEditingPage({ ...editingPage, subtitle: e.target.value })
                          }
                          className="w-full px-3.5 py-2 rounded-xl border border-[#2B2B2B]/15 text-sm"
                        />
                      </div>
                      <div className="w-full min-w-0">
                        <label className="block text-xs font-medium mb-1">Page Content</label>
                        <RichTextEditor
                          key={editingPage.id || 'new-page'}
                          value={editingPage.content || ''}
                          onChange={handlePageContentChange}
                          onUploadImage={uploadFile}
                        />
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                        <div>
                          <label className="block text-xs font-medium mb-1">SEO Title</label>
                          <input
                            type="text"
                            value={editingPage.seoTitle || ''}
                            onChange={(e) =>
                              setEditingPage({ ...editingPage, seoTitle: e.target.value })
                            }
                            className="w-full px-3.5 py-2 rounded-xl border border-[#2B2B2B]/15 text-sm"
                          />
                        </div>
                        <div>
                          <label className="block text-xs font-medium mb-1">
                            SEO Meta Description
                          </label>
                          <input
                            type="text"
                            value={editingPage.seoDescription || ''}
                            onChange={(e) =>
                              setEditingPage({
                                ...editingPage,
                                seoDescription: e.target.value,
                              })
                            }
                            className="w-full px-3.5 py-2 rounded-xl border border-[#2B2B2B]/15 text-sm"
                          />
                        </div>
                      </div>
                      <div className="flex flex-wrap gap-6 text-xs">
                        <label className="inline-flex items-center gap-2 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={Boolean(editingPage.showInNav)}
                            onChange={(e) =>
                              setEditingPage({ ...editingPage, showInNav: e.target.checked })
                            }
                          />
                          <span>Show in Top Navigation</span>
                        </label>
                        <label className="inline-flex items-center gap-2 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={Boolean(editingPage.showInFooter)}
                            onChange={(e) =>
                              setEditingPage({ ...editingPage, showInFooter: e.target.checked })
                            }
                          />
                          <span>Show in Footer Quick Links</span>
                        </label>
                        <label className="inline-flex items-center gap-2 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={editingPage.adsEnabled !== false}
                            onChange={(e) =>
                              setEditingPage({ ...editingPage, adsEnabled: e.target.checked })
                            }
                          />
                          <span>Show Advertisements on This Page</span>
                        </label>
                      </div>
                      <div className="flex gap-3">
                        <button
                          type="submit"
                          disabled={savingPage}
                          className="px-5 py-2 rounded-xl bg-[#2B2B2B] text-white text-xs font-medium cursor-pointer disabled:opacity-50"
                        >
                          {savingPage ? 'Saving...' : 'Save Page'}
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditingPage(null)}
                          className="px-4 py-2 rounded-xl border border-[#2B2B2B]/15 text-xs font-medium cursor-pointer"
                        >
                          Cancel
                        </button>
                      </div>
                    </form>
                  )}

                  <div className="bg-white rounded-xl divide-y divide-[#2B2B2B]/10 border border-[#2B2B2B]/10">
                    {db.pages.map((pg) => (
                      <div key={pg.id} className="p-4 flex items-center justify-between gap-4">
                        <div>
                          <div className="text-sm font-semibold">{pg.title}</div>
                          <div className="text-xs text-[#6B6266]">
                            /{pg.slug} · Updated {pg.updatedAt}
                          </div>
                        </div>
                        <div className="flex items-center gap-2">
                          <Link
                            href={
                              ['about', 'contact', 'privacy-policy', 'disclaimer'].includes(pg.slug)
                                ? `/${pg.slug}`
                                : `/p/${pg.slug}`
                            }
                            target="_blank"
                            rel="noopener noreferrer"
                            className="px-3 py-1.5 rounded-lg border border-[#2B2B2B]/10 text-xs hover:bg-[#FFF0F5]"
                          >
                            View
                          </Link>
                          <button
                            type="button"
                            onClick={() => setEditingPage(pg)}
                            className="px-3 py-1.5 rounded-lg bg-[#FFF0F5] text-xs font-medium cursor-pointer"
                          >
                            Edit
                          </button>
                          {!['about', 'contact', 'privacy-policy', 'disclaimer'].includes(
                            pg.slug
                          ) && (
                            <button
                              type="button"
                              onClick={() => requestDeletePage(pg)}
                              aria-label={`Delete ${pg.title}`}
                              className="p-1.5 rounded-lg text-rose-700 hover:bg-rose-50 cursor-pointer"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>

                  {/* Contact Form Inbox */}
                  <div className="bg-white rounded-xl p-6 border border-[#2B2B2B]/10 space-y-3">
                    <h3 className="font-display text-lg font-semibold">
                      Contact Form Messages ({db.contactMessages?.length || 0})
                    </h3>
                    {!db.contactMessages || db.contactMessages.length === 0 ? (
                      <p className="text-xs text-[#6B6266]">No contact messages received yet.</p>
                    ) : (
                      <div className="space-y-3">
                        {db.contactMessages.map((m) => (
                          <div
                            key={m.id}
                            className="p-4 rounded-xl bg-[#FFF0F5] text-xs flex items-start justify-between gap-3"
                          >
                            <div className="min-w-0 flex-1">
                              <div className="flex flex-wrap justify-between gap-2 font-semibold mb-1">
                                <span>
                                  {m.name} ({m.email}) — {m.subject}
                                </span>
                                <span className="text-[#6B6266] tabular-nums">
                                  {new Date(m.createdAt).toLocaleDateString()}
                                </span>
                              </div>
                              <p className="text-[#2B2B2B]/85 leading-relaxed">{m.message}</p>
                            </div>
                            <button
                              type="button"
                              disabled={deletingMessageId === m.id}
                              onClick={() => requestDeleteMessage(m.id)}
                              aria-label={`Delete message from ${m.name}`}
                              className="p-1.5 rounded-lg text-rose-700 hover:bg-rose-50 cursor-pointer shrink-0 disabled:opacity-40"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* Newsletter Subscribers */}
                  <div className="bg-white rounded-xl p-6 border border-[#2B2B2B]/10 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <h3 className="font-display text-lg font-semibold">
                        Newsletter Subscribers ({subscribers.length})
                      </h3>
                      {subscribers.length > 0 && (
                        <button
                          type="button"
                          onClick={() => {
                            navigator.clipboard?.writeText(
                              subscribers.map((s) => s.email).join(', ')
                            );
                            showNotice('Copied subscriber emails to clipboard.');
                          }}
                          className="px-3 py-1.5 rounded-lg bg-[#FFF0F5] text-xs font-medium cursor-pointer hover:bg-[#FCE4EC]"
                        >
                          Copy All Emails
                        </button>
                      )}
                    </div>
                    {subscribers.length === 0 ? (
                      <p className="text-xs text-[#6B6266]">No newsletter subscribers yet.</p>
                    ) : (
                      <div className="divide-y divide-[#2B2B2B]/10 border border-[#2B2B2B]/10 rounded-xl">
                        {subscribers.map((sub) => (
                          <div
                            key={sub.id}
                            className="px-4 py-2.5 flex items-center justify-between gap-3 text-xs"
                          >
                            <span>{sub.email}</span>
                            <button
                              type="button"
                              disabled={deletingSubscriberId === sub.id}
                              onClick={() => requestRemoveSubscriber(sub)}
                              aria-label={`Remove ${sub.email}`}
                              className="p-1 rounded-lg text-rose-700 hover:bg-rose-50 cursor-pointer disabled:opacity-40"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* SITE, BANNERS, SEO & ACCOUNT TAB */}
              {tab === 'settings' && (
                <div className="space-y-6">
                  <form
                    onSubmit={async (e) => {
                      e.preventDefault();
                      await savePartialSettings(settingsDraft);
                    }}
                    className="bg-white rounded-xl p-6 border border-[#2B2B2B]/10 space-y-6"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-4">
                      <h2 className="font-display text-xl font-semibold">
                        Site Branding, Banners, Social &amp; Global SEO
                      </h2>
                      <button
                        type="submit"
                        disabled={savingSettings}
                        className="px-5 py-2 rounded-xl bg-[#2B2B2B] text-white text-xs font-semibold cursor-pointer hover:bg-[#8A9A8B] disabled:opacity-50"
                      >
                        {savingSettings ? 'Saving...' : 'Save Site Settings'}
                      </button>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      <div>
                        <label className="block text-xs font-medium mb-1">Site Title</label>
                        <input
                          type="text"
                          value={settingsDraft.siteTitle}
                          onChange={(e) =>
                            setSettingsDraft({ ...settingsDraft, siteTitle: e.target.value })
                          }
                          className="w-full px-3.5 py-2 rounded-xl border border-[#2B2B2B]/15 text-sm"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium mb-1">Tagline</label>
                        <input
                          type="text"
                          value={settingsDraft.tagline}
                          onChange={(e) =>
                            setSettingsDraft({ ...settingsDraft, tagline: e.target.value })
                          }
                          className="w-full px-3.5 py-2 rounded-xl border border-[#2B2B2B]/15 text-sm"
                        />
                      </div>

                      <div className="md:col-span-2 rounded-xl bg-[#FFF0F5]/80 border border-[#2B2B2B]/10 p-4 sm:p-5 space-y-4">
                        <div className="flex flex-wrap items-center justify-between gap-3">
                          <div>
                            <h3 className="font-display text-base font-semibold">
                              Website Logo &amp; Size
                            </h3>
                            <p className="text-xs text-[#6B6266]">
                              Change your header &amp; footer logo image and adjust its exact display height in pixels.
                            </p>
                          </div>
                          <button
                            type="button"
                            disabled={savingSettings}
                            onClick={() =>
                              savePartialSettings({
                                logoUrl: settingsDraft.logoUrl,
                                logoSize: settingsDraft.logoSize ?? 56,
                                showTitleWithLogo: settingsDraft.showTitleWithLogo ?? true,
                              })
                            }
                            className="px-4 py-2 rounded-xl bg-[#2B2B2B] text-white text-xs font-semibold cursor-pointer hover:bg-[#8A9A8B] disabled:opacity-50"
                          >
                            {savingSettings ? 'Saving...' : 'Save Logo & Size'}
                          </button>
                        </div>

                        {/* Live Header Logo Preview */}
                        <div className="rounded-xl bg-white border border-[#2B2B2B]/10 px-4 py-3 flex flex-wrap items-center justify-between gap-4">
                          <div className="flex items-center gap-3 min-w-0">
                            {settingsDraft.logoUrl ? (
                              <img
                                src={settingsDraft.logoUrl}
                                alt={settingsDraft.siteTitle}
                                style={{
                                  height: `${settingsDraft.logoSize ?? 56}px`,
                                  width: 'auto',
                                }}
                                className="max-w-[180px] object-contain shrink-0"
                              />
                            ) : (
                              <span className="text-xs text-[#6B6266] italic">
                                No image logo selected (showing text title only)
                              </span>
                            )}
                            {(settingsDraft.showTitleWithLogo !== false || !settingsDraft.logoUrl) && (
                              <span className="font-display text-xl font-bold truncate">
                                {settingsDraft.siteTitle}
                              </span>
                            )}
                          </div>
                          <span className="text-[11px] text-[#6B6266] tabular-nums">
                            Live Preview · Height: {settingsDraft.logoSize ?? 56}px
                          </span>
                        </div>

                        {/* Logo URL + Upload + Media Library + Clear */}
                        <div>
                          <label className="block text-xs font-medium mb-1">Logo Image URL</label>
                          <div className="flex flex-wrap gap-2">
                            <input
                              type="text"
                              value={settingsDraft.logoUrl}
                              onChange={(e) =>
                                setSettingsDraft({ ...settingsDraft, logoUrl: e.target.value })
                              }
                              placeholder="Paste logo URL or upload an image..."
                              className="flex-1 min-w-[200px] px-3.5 py-2 rounded-xl border border-[#2B2B2B]/15 text-sm bg-white"
                            />
                            <label className="px-3.5 py-2 rounded-xl bg-white border border-[#2B2B2B]/15 text-xs font-medium cursor-pointer hover:bg-[#FCE4EC]">
                              {uploadingLogo ? 'Uploading...' : 'Upload Logo'}
                              <input
                                type="file"
                                accept="image/*"
                                disabled={uploadingLogo}
                                className="hidden"
                                onChange={async (e) => {
                                  const f = e.target.files?.[0];
                                  if (!f) return;
                                  setUploadingLogo(true);
                                  try {
                                    const url = await uploadFile(f);
                                    if (url) {
                                      setSettingsDraft({ ...settingsDraft, logoUrl: url });
                                    }
                                  } finally {
                                    setUploadingLogo(false);
                                    e.target.value = '';
                                  }
                                }}
                              />
                            </label>
                            <button
                              type="button"
                              onClick={() => setShowLogoPicker((v) => !v)}
                              className="px-3.5 py-2 rounded-xl bg-white border border-[#2B2B2B]/15 text-xs font-medium cursor-pointer hover:bg-[#FCE4EC]"
                            >
                              {showLogoPicker ? 'Hide Library' : 'Choose from Library'}
                            </button>
                            {settingsDraft.logoUrl && (
                              <button
                                type="button"
                                onClick={() => setSettingsDraft({ ...settingsDraft, logoUrl: '' })}
                                className="px-3 py-2 rounded-xl bg-white border border-rose-200 text-xs font-medium text-rose-700 cursor-pointer hover:bg-rose-50"
                              >
                                Remove
                              </button>
                            )}
                          </div>

                          {showLogoPicker && (
                            <div className="mt-3 p-3 rounded-xl bg-white border border-[#2B2B2B]/10 grid grid-cols-4 sm:grid-cols-6 gap-2 max-h-44 overflow-y-auto">
                              {mediaFiles.map((url) => (
                                <button
                                  key={url}
                                  type="button"
                                  onClick={() => {
                                    setSettingsDraft({ ...settingsDraft, logoUrl: url });
                                    setShowLogoPicker(false);
                                  }}
                                  className={`rounded-lg overflow-hidden border cursor-pointer bg-[#FFF0F5] p-1 ${
                                    settingsDraft.logoUrl === url
                                      ? 'border-[#2B2B2B] ring-2 ring-[#8A9A8B]'
                                      : 'border-[#2B2B2B]/15 hover:border-[#2B2B2B]'
                                  }`}
                                >
                                  <img
                                    src={url}
                                    alt={url}
                                    className="w-full h-14 object-contain"
                                  />
                                </button>
                              ))}
                            </div>
                          )}
                        </div>

                        {/* Logo Size Controls */}
                        <div className="grid grid-cols-1 md:grid-cols-[1fr_auto] gap-4 items-center">
                          <div className="space-y-2">
                            <div className="flex items-center justify-between text-xs">
                              <label htmlFor="logo-size-slider" className="font-medium">
                                Logo Display Size (Height: {settingsDraft.logoSize ?? 56}px)
                              </label>
                              <div className="flex items-center gap-1.5">
                                {[
                                  { label: 'Compact', size: 40 },
                                  { label: 'Balanced', size: 56 },
                                  { label: 'Large', size: 72 },
                                  { label: 'XL', size: 92 },
                                ].map((preset) => (
                                  <button
                                    key={preset.size}
                                    type="button"
                                    onClick={() =>
                                      setSettingsDraft({ ...settingsDraft, logoSize: preset.size })
                                    }
                                    className={`px-2 py-0.5 rounded-md text-[11px] font-medium cursor-pointer border ${
                                      (settingsDraft.logoSize ?? 56) === preset.size
                                        ? 'bg-[#2B2B2B] text-white border-[#2B2B2B]'
                                        : 'bg-white text-[#2B2B2B] border-[#2B2B2B]/15 hover:bg-[#FCE4EC]'
                                    }`}
                                  >
                                    {preset.label}
                                  </button>
                                ))}
                              </div>
                            </div>
                            <div className="flex items-center gap-3">
                              <input
                                id="logo-size-slider"
                                type="range"
                                min={24}
                                max={140}
                                step={2}
                                value={settingsDraft.logoSize ?? 56}
                                onChange={(e) =>
                                  setSettingsDraft({
                                    ...settingsDraft,
                                    logoSize: Number(e.target.value),
                                  })
                                }
                                className="flex-1 accent-[#8A9A8B] cursor-pointer"
                              />
                              <input
                                type="number"
                                min={24}
                                max={140}
                                value={settingsDraft.logoSize ?? 56}
                                onChange={(e) => {
                                  const n = Number(e.target.value);
                                  if (!Number.isNaN(n)) {
                                    setSettingsDraft({
                                      ...settingsDraft,
                                      logoSize: Math.max(24, Math.min(140, Math.round(n))),
                                    });
                                  }
                                }}
                                aria-label="Logo size in pixels"
                                className="w-20 px-2.5 py-1.5 rounded-xl border border-[#2B2B2B]/15 text-xs bg-white tabular-nums"
                              />
                            </div>
                          </div>

                          <label className="inline-flex items-center gap-2 text-xs font-medium cursor-pointer bg-white px-3.5 py-2.5 rounded-xl border border-[#2B2B2B]/10">
                            <input
                              type="checkbox"
                              checked={settingsDraft.showTitleWithLogo !== false}
                              onChange={(e) =>
                                setSettingsDraft({
                                  ...settingsDraft,
                                  showTitleWithLogo: e.target.checked,
                                })
                              }
                            />
                            <span>Show Site Title beside Logo</span>
                          </label>
                        </div>
                      </div>

                      <div className="md:col-span-2">
                        <label className="block text-xs font-medium mb-1">Favicon URL</label>
                        <div className="flex gap-2">
                          <input
                            type="text"
                            value={settingsDraft.faviconUrl}
                            onChange={(e) =>
                              setSettingsDraft({ ...settingsDraft, faviconUrl: e.target.value })
                            }
                            className="flex-1 px-3.5 py-2 rounded-xl border border-[#2B2B2B]/15 text-sm"
                          />
                          <label className="px-3 py-2 rounded-xl bg-[#FFF0F5] text-xs font-medium cursor-pointer">
                            Upload
                            <input
                              type="file"
                              accept="image/*,.ico"
                              className="hidden"
                              onChange={async (e) => {
                                const f = e.target.files?.[0];
                                if (!f) return;
                                const url = await uploadFile(f);
                                if (url) setSettingsDraft({ ...settingsDraft, faviconUrl: url });
                              }}
                            />
                          </label>
                        </div>
                      </div>
                    </div>

                    {/* Featured Banners */}
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-6 pt-4 border-t border-[#2B2B2B]/10">
                      {[
                        { key: 'banner1' as const, label: 'Homepage Featured Banner 1 (Left)' },
                        { key: 'banner2' as const, label: 'Homepage Featured Banner 2 (Right)' },
                      ].map(({ key, label }) => (
                        <div key={key} className="space-y-3 p-4 rounded-xl bg-[#FFF0F5]">
                          <h3 className="font-display text-base font-semibold">{label}</h3>
                          <input
                            type="text"
                            value={settingsDraft[key].eyebrow}
                            onChange={(e) =>
                              setSettingsDraft({
                                ...settingsDraft,
                                [key]: { ...settingsDraft[key], eyebrow: e.target.value },
                              })
                            }
                            placeholder="Eyebrow"
                            className="w-full px-3 py-2 rounded-xl border border-[#2B2B2B]/10 text-xs bg-white"
                          />
                          <input
                            type="text"
                            value={settingsDraft[key].title}
                            onChange={(e) =>
                              setSettingsDraft({
                                ...settingsDraft,
                                [key]: { ...settingsDraft[key], title: e.target.value },
                              })
                            }
                            placeholder="Banner Title"
                            className="w-full px-3 py-2 rounded-xl border border-[#2B2B2B]/10 text-xs bg-white"
                          />
                          <input
                            type="text"
                            value={settingsDraft[key].subtitle}
                            onChange={(e) =>
                              setSettingsDraft({
                                ...settingsDraft,
                                [key]: { ...settingsDraft[key], subtitle: e.target.value },
                              })
                            }
                            placeholder="Subtitle"
                            className="w-full px-3 py-2 rounded-xl border border-[#2B2B2B]/10 text-xs bg-white"
                          />
                          <input
                            type="text"
                            value={settingsDraft[key].url}
                            onChange={(e) =>
                              setSettingsDraft({
                                ...settingsDraft,
                                [key]: { ...settingsDraft[key], url: e.target.value },
                              })
                            }
                            placeholder="Target URL (e.g. /category/beauty-care)"
                            className="w-full px-3 py-2 rounded-xl border border-[#2B2B2B]/10 text-xs bg-white"
                          />
                          <div className="flex gap-2">
                            <input
                              type="text"
                              value={settingsDraft[key].imageUrl}
                              onChange={(e) =>
                                setSettingsDraft({
                                  ...settingsDraft,
                                  [key]: { ...settingsDraft[key], imageUrl: e.target.value },
                                })
                              }
                              placeholder="Banner Image URL"
                              className="flex-1 px-3 py-2 rounded-xl border border-[#2B2B2B]/10 text-xs bg-white"
                            />
                            <label className="px-3 py-2 rounded-xl bg-white border border-[#2B2B2B]/10 text-xs cursor-pointer">
                              Upload
                              <input
                                type="file"
                                accept="image/*"
                                className="hidden"
                                onChange={async (e) => {
                                  const f = e.target.files?.[0];
                                  if (!f) return;
                                  const url = await uploadFile(f);
                                  if (url) {
                                    setSettingsDraft({
                                      ...settingsDraft,
                                      [key]: { ...settingsDraft[key], imageUrl: url },
                                    });
                                  }
                                }}
                              />
                            </label>
                          </div>
                        </div>
                      ))}
                    </div>

                    {/* Author & Social */}
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-4 border-t border-[#2B2B2B]/10">
                      <div>
                        <label className="block text-xs font-medium mb-1">Author Name</label>
                        <input
                          type="text"
                          value={settingsDraft.authorName}
                          onChange={(e) =>
                            setSettingsDraft({ ...settingsDraft, authorName: e.target.value })
                          }
                          className="w-full px-3.5 py-2 rounded-xl border border-[#2B2B2B]/15 text-sm"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium mb-1">Author Role</label>
                        <input
                          type="text"
                          value={settingsDraft.authorRole}
                          onChange={(e) =>
                            setSettingsDraft({ ...settingsDraft, authorRole: e.target.value })
                          }
                          className="w-full px-3.5 py-2 rounded-xl border border-[#2B2B2B]/15 text-sm"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium mb-1">Author Avatar URL</label>
                        <div className="flex gap-2">
                          <input
                            type="text"
                            value={settingsDraft.authorAvatar}
                            onChange={(e) =>
                              setSettingsDraft({ ...settingsDraft, authorAvatar: e.target.value })
                            }
                            className="flex-1 px-3.5 py-2 rounded-xl border border-[#2B2B2B]/15 text-sm"
                          />
                          <label className="px-3 py-2 rounded-xl bg-[#FFF0F5] text-xs font-medium cursor-pointer">
                            Upload
                            <input
                              type="file"
                              accept="image/*"
                              className="hidden"
                              onChange={async (e) => {
                                const f = e.target.files?.[0];
                                if (!f) return;
                                const url = await uploadFile(f);
                                if (url) setSettingsDraft({ ...settingsDraft, authorAvatar: url });
                              }}
                            />
                          </label>
                        </div>
                      </div>
                      <div>
                        <label className="block text-xs font-medium mb-1">Contact Email</label>
                        <input
                          type="email"
                          value={settingsDraft.contactEmail}
                          onChange={(e) =>
                            setSettingsDraft({ ...settingsDraft, contactEmail: e.target.value })
                          }
                          className="w-full px-3.5 py-2 rounded-xl border border-[#2B2B2B]/15 text-sm"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium mb-1">Instagram Handle</label>
                        <input
                          type="text"
                          value={settingsDraft.instagramHandle}
                          onChange={(e) =>
                            setSettingsDraft({
                              ...settingsDraft,
                              instagramHandle: e.target.value,
                            })
                          }
                          className="w-full px-3.5 py-2 rounded-xl border border-[#2B2B2B]/15 text-sm"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium mb-1">Pinterest URL</label>
                        <input
                          type="url"
                          value={settingsDraft.pinterestUrl}
                          onChange={(e) =>
                            setSettingsDraft({ ...settingsDraft, pinterestUrl: e.target.value })
                          }
                          className="w-full px-3.5 py-2 rounded-xl border border-[#2B2B2B]/15 text-sm"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium mb-1">Facebook URL</label>
                        <input
                          type="url"
                          value={settingsDraft.facebookUrl}
                          onChange={(e) =>
                            setSettingsDraft({ ...settingsDraft, facebookUrl: e.target.value })
                          }
                          className="w-full px-3.5 py-2 rounded-xl border border-[#2B2B2B]/15 text-sm"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium mb-1">
                          Follow.it Action URL
                        </label>
                        <input
                          type="url"
                          value={settingsDraft.followItActionUrl}
                          onChange={(e) =>
                            setSettingsDraft({
                              ...settingsDraft,
                              followItActionUrl: e.target.value,
                            })
                          }
                          className="w-full px-3.5 py-2 rounded-xl border border-[#2B2B2B]/15 text-sm"
                        />
                      </div>
                      <div className="md:col-span-2">
                        <label className="block text-xs font-medium mb-1">Author Bio</label>
                        <textarea
                          rows={2}
                          value={settingsDraft.authorBio}
                          onChange={(e) =>
                            setSettingsDraft({ ...settingsDraft, authorBio: e.target.value })
                          }
                          className="w-full px-3.5 py-2 rounded-xl border border-[#2B2B2B]/15 text-sm"
                        />
                      </div>
                    </div>

                    {/* Global SEO */}
                    <div className="pt-4 border-t border-[#2B2B2B]/10 space-y-4">
                      <h3 className="font-display text-lg font-semibold">Global SEO Metadata</h3>
                      <div>
                        <label className="block text-xs font-medium mb-1">Global SEO Title</label>
                        <input
                          type="text"
                          value={settingsDraft.seoTitle}
                          onChange={(e) =>
                            setSettingsDraft({ ...settingsDraft, seoTitle: e.target.value })
                          }
                          className="w-full px-3.5 py-2 rounded-xl border border-[#2B2B2B]/15 text-sm"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium mb-1">
                          Global SEO Meta Description
                        </label>
                        <textarea
                          rows={2}
                          value={settingsDraft.seoDescription}
                          onChange={(e) =>
                            setSettingsDraft({
                              ...settingsDraft,
                              seoDescription: e.target.value,
                            })
                          }
                          className="w-full px-3.5 py-2 rounded-xl border border-[#2B2B2B]/15 text-sm"
                        />
                      </div>
                    </div>

                    <button
                      type="submit"
                      disabled={savingSettings}
                      className="px-6 py-2.5 rounded-xl bg-[#2B2B2B] text-white text-xs font-semibold cursor-pointer hover:bg-[#8A9A8B] disabled:opacity-50"
                    >
                      {savingSettings ? 'Saving Settings...' : 'Save Site Settings'}
                    </button>
                  </form>

                  {/* Admin Account Security & Password (Firebase Authentication) */}
                  <div className="bg-white rounded-xl p-6 border border-[#2B2B2B]/10 space-y-4">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div>
                        <h3 className="font-display text-lg font-semibold">
                          Admin Security &amp; Password
                        </h3>
                        <p className="text-xs text-[#6B6266] mt-1">
                          Signed in via Firebase Authentication as{' '}
                          <strong>{user?.email || adminMeta.email}</strong>
                          {user?.uid ? ` (users/${user.uid} · role: admin)` : ''}.
                        </p>
                      </div>
                      <span
                        className={`text-[11px] font-semibold px-2.5 py-1 rounded-md ${
                          isAdminUser
                            ? 'bg-emerald-50 text-emerald-800'
                            : 'bg-amber-50 text-amber-800'
                        }`}
                      >
                        {isAdminUser
                          ? `Firebase Admin Verified`
                          : 'Firebase Admin Not Connected'}
                      </span>
                    </div>

                    <form
                      onSubmit={handleChangeAdminPassword}
                      className="grid grid-cols-1 md:grid-cols-3 gap-3 pt-2 border-t border-[#2B2B2B]/10"
                    >
                      <div>
                        <label
                          htmlFor="settings-current-password"
                          className="block text-xs font-medium mb-1"
                        >
                          Current Password
                        </label>
                        <input
                          id="settings-current-password"
                          type="password"
                          value={currentPasswordInput}
                          onChange={(e) => setCurrentPasswordInput(e.target.value)}
                          autoComplete="current-password"
                          className="w-full px-3 py-2 rounded-xl border border-[#2B2B2B]/15 text-xs"
                        />
                      </div>
                      <div>
                        <label
                          htmlFor="settings-new-password"
                          className="block text-xs font-medium mb-1"
                        >
                          New Password (8+ chars)
                        </label>
                        <input
                          id="settings-new-password"
                          type="password"
                          minLength={8}
                          value={newPasswordInput}
                          onChange={(e) => setNewPasswordInput(e.target.value)}
                          autoComplete="new-password"
                          className="w-full px-3 py-2 rounded-xl border border-[#2B2B2B]/15 text-xs"
                        />
                      </div>
                      <div>
                        <label
                          htmlFor="settings-confirm-password"
                          className="block text-xs font-medium mb-1"
                        >
                          Confirm New Password
                        </label>
                        <input
                          id="settings-confirm-password"
                          type="password"
                          minLength={8}
                          value={confirmNewPasswordInput}
                          onChange={(e) => setConfirmNewPasswordInput(e.target.value)}
                          autoComplete="new-password"
                          className="w-full px-3 py-2 rounded-xl border border-[#2B2B2B]/15 text-xs"
                        />
                      </div>
                      <div className="md:col-span-3 flex flex-wrap items-center gap-3">
                        <button
                          type="submit"
                          disabled={savingPassword}
                          className="px-5 py-2 rounded-xl bg-[#2B2B2B] text-white text-xs font-semibold hover:bg-[#8A9A8B] cursor-pointer disabled:opacity-50"
                        >
                          {savingPassword ? 'Updating Password...' : 'Update Firebase Password'}
                        </button>
                        <button
                          type="button"
                          onClick={handleSendAdminPasswordReset}
                          className="px-4 py-2 rounded-xl border border-[#2B2B2B]/15 text-xs font-medium hover:bg-[#FFF0F5] cursor-pointer"
                        >
                          Send Password Reset Email
                        </button>
                      </div>
                    </form>
                  </div>
                </div>
              )}

              {/* MEDIA LIBRARY TAB */}
              {tab === 'media' && (
                <div className="bg-white rounded-xl p-6 border border-[#2B2B2B]/10 space-y-5">
                  <div className="flex flex-wrap items-center justify-between gap-4">
                    <div>
                      <h2 className="font-display text-xl font-semibold">Media Library (Cloudinary)</h2>
                      <p className="text-xs text-[#6B6266]">
                        Upload images directly to Cloudinary (preset: glow_uploads), copy HTTPS URLs, or migrate local /images/ assets.
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2.5">
                      <input
                        type="search"
                        value={mediaSearch}
                        onChange={(e) => setMediaSearch(e.target.value)}
                        placeholder="Filter media..."
                        className="px-3 py-2 rounded-xl border border-[#2B2B2B]/15 text-xs outline-none focus:border-[#8A9A8B]"
                      />
                      <button
                        type="button"
                        onClick={handleMigrateImagesToCloudinary}
                        disabled={migratingImages}
                        className="px-3.5 py-2 rounded-xl bg-[#FFF0F5] border border-[#2B2B2B]/15 text-xs font-semibold cursor-pointer inline-flex items-center gap-1.5 hover:bg-[#FCE4EC] disabled:opacity-50"
                      >
                        <HardDriveUpload className="w-3.5 h-3.5" />
                        <span>
                          {migratingImages ? 'Migrating...' : 'Migrate /images/ to Cloudinary'}
                        </span>
                      </button>
                      <label className="px-4 py-2 rounded-xl bg-[#2B2B2B] text-white text-xs font-semibold cursor-pointer inline-flex items-center gap-2 hover:bg-[#8A9A8B]">
                        <Upload className="w-3.5 h-3.5" />
                        <span>{uploadingMedia ? 'Uploading...' : 'Upload Image'}</span>
                        <input
                          type="file"
                          accept="image/*,.ico"
                          disabled={uploadingMedia}
                          className="hidden"
                          onChange={async (e) => {
                            const f = e.target.files?.[0];
                            if (!f) return;
                            setUploadingMedia(true);
                            try {
                              await uploadFile(f);
                            } finally {
                              setUploadingMedia(false);
                              e.target.value = '';
                            }
                          }}
                        />
                      </label>
                    </div>
                  </div>

                  {filteredMedia.length === 0 ? (
                    <div className="p-8 text-center text-xs text-[#6B6266]">
                      No matching images in media library.
                    </div>
                  ) : (
                    <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-4">
                      {filteredMedia.map((url) => (
                        <div
                          key={url}
                          className="rounded-xl overflow-hidden border border-[#2B2B2B]/10 bg-white flex flex-col"
                        >
                          <img
                            src={url}
                            alt={url}
                            className="w-full h-32 object-cover bg-[#FFF0F5]"
                          />
                          <div className="p-2.5 flex items-center justify-between gap-2">
                            <button
                              type="button"
                              onClick={() => {
                                navigator.clipboard?.writeText(url);
                                showNotice('Copied image URL to clipboard.');
                              }}
                              title="Click to copy image URL"
                              className="text-[11px] font-mono truncate text-[#6B6266] hover:text-[#2B2B2B] cursor-pointer text-left flex-1"
                            >
                              {url}
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
