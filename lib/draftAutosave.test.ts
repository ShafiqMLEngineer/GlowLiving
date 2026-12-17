import test from 'node:test';
import assert from 'node:assert/strict';
import {
  AUTOSAVE_DEBOUNCE_MS,
  AUTOSAVE_PERIODIC_MS,
  applyDraftSnapshotToPost,
  buildPostDraftId,
  clearActiveEditorSession,
  computeDraftFingerprint,
  computeRetryDelayMs,
  createNewPostDraftId,
  DraftAutosaveController,
  extractDraftSnapshot,
  hasMeaningfulDraftContent,
  isAuthOrSessionError,
  listLocalDrafts,
  LocalPostDraftRecord,
  PostDraftSnapshot,
  readActiveEditorSession,
  readLegacyLocalDraft,
  readLocalDraft,
  reconcileDraftRecovery,
  removeLegacyLocalDraft,
  removeLocalDraft,
  StorageLike,
  TimerHandle,
  writeActiveEditorSession,
  writeLocalDraft,
} from './draftAutosave';
import type { PostDraft, PostItem } from '../types/blog';

class MemoryStorage implements StorageLike {
  private map = new Map<string, string>();
  get length(): number {
    return this.map.size;
  }
  key(index: number): string | null {
    return Array.from(this.map.keys())[index] ?? null;
  }
  getItem(k: string): string | null {
    return this.map.has(k) ? this.map.get(k)! : null;
  }
  setItem(k: string, v: string): void {
    this.map.set(k, v);
  }
  removeItem(k: string): void {
    this.map.delete(k);
  }
}

class FakeClock {
  public nowMs = 1_750_000_000_000;
  private nextId = 1;
  private timers = new Map<number, { runAt: number; fn: () => void }>();

  setTimer = (fn: () => void, ms: number): TimerHandle => {
    const id = this.nextId++;
    this.timers.set(id, { runAt: this.nowMs + ms, fn });
    return id as unknown as TimerHandle;
  };

  clearTimer = (handle: TimerHandle): void => {
    this.timers.delete(handle as unknown as number);
  };

  advance(ms: number): void {
    const target = this.nowMs + ms;
    while (true) {
      let earliestId: number | null = null;
      let earliestRunAt = Infinity;
      for (const [id, entry] of this.timers.entries()) {
        if (entry.runAt <= target && entry.runAt < earliestRunAt) {
          earliestRunAt = entry.runAt;
          earliestId = id;
        }
      }
      if (earliestId === null) break;
      const entry = this.timers.get(earliestId)!;
      this.timers.delete(earliestId);
      this.nowMs = entry.runAt;
      entry.fn();
    }
    this.nowMs = target;
  }

  async flushMicrotasks(ticks = 6): Promise<void> {
    for (let i = 0; i < ticks; i += 1) {
      await Promise.resolve();
    }
  }
}

function makeBasePost(overrides?: Partial<PostItem>): Partial<PostItem> {
  return {
    title: '',
    slug: '',
    status: 'published',
    category: 'Home Decor',
    categorySlug: 'home-decor',
    tags: [],
    excerpt: '',
    content: '<h2>Introduction</h2><p>Start writing...</p>',
    imageUrl: '/images/sample.jpg',
    author: 'Clara',
    publishedAt: '2026-05-01',
    readTime: '5 min read',
    featuredInSlider: false,
    trending: false,
    seoTitle: '',
    seoDescription: '',
    adsEnabled: true,
    ...overrides,
  };
}

function makeSnapshot(overrides?: Partial<PostDraftSnapshot>): PostDraftSnapshot {
  return {
    ...extractDraftSnapshot(makeBasePost()),
    ...overrides,
  };
}

function makeRemoteDraft(
  draftId: string,
  blogId: string | null,
  version: number,
  clientUpdatedAt: number,
  snapshot: PostDraftSnapshot
): PostDraft {
  return {
    id: draftId,
    blogId,
    ownerUid: 'admin-uid-1',
    ownerEmail: 'zsham433@gmail.com',
    draftStatus: 'editing',
    version,
    clientUpdatedAt,
    lastSavedAt: new Date(clientUpdatedAt).toISOString(),
    createdAt: new Date(clientUpdatedAt - 5000).toISOString(),
    updatedAt: new Date(clientUpdatedAt).toISOString(),
    title: snapshot.title,
    slug: snapshot.slug,
    postStatus: snapshot.postStatus,
    category: snapshot.category,
    categorySlug: snapshot.categorySlug,
    tags: snapshot.tags,
    excerpt: snapshot.excerpt,
    content: snapshot.content,
    imageUrl: snapshot.imageUrl,
    author: snapshot.author,
    publishedAt: snapshot.publishedAt,
    readTime: snapshot.readTime,
    featuredInSlider: snapshot.featuredInSlider,
    trending: snapshot.trending,
    seoTitle: snapshot.seoTitle,
    seoDescription: snapshot.seoDescription,
    adsEnabled: snapshot.adsEnabled,
    ...(snapshot.textAlignDesktop ? { textAlignDesktop: snapshot.textAlignDesktop } : {}),
    ...(snapshot.textAlignMobile ? { textAlignMobile: snapshot.textAlignMobile } : {}),
    ...(snapshot.textAlignHeadings === false ? { textAlignHeadings: false } : {}),
    ...(snapshot.textAlignOverride === true ? { textAlignOverride: true } : {}),
    ...(snapshot.basePostUpdatedAt ? { basePostUpdatedAt: snapshot.basePostUpdatedAt } : {}),
  };
}

// Scenario 1: New blog creation -> debounced autosave + periodic max-wait + blur
test('Scenario 1: New blog creation autosaves after debounce, periodically while typing, and on blur', async () => {
  const clock = new FakeClock();
  const storage = new MemoryStorage();
  const draftId = createNewPostDraftId(clock.nowMs, 'abc12345');
  const remoteSaves: Array<{ version: number; title: string; reason: string }> = [];
  const statuses: string[] = [];

  const baseline = makeSnapshot();
  const controller = new DraftAutosaveController({
    draftId,
    blogId: null,
    baselineSnapshot: baseline,
    saveLocal: (rec) => writeLocalDraft(rec, storage),
    saveRemote: async ({ version, snapshot, reason }) => {
      remoteSaves.push({ version, title: snapshot.title, reason });
      return { status: 'saved', version, savedAt: clock.nowMs };
    },
    onStateChange: (s) => statuses.push(s.status),
    now: () => clock.nowMs,
    setTimer: clock.setTimer,
    clearTimer: clock.clearTimer,
  });

  // Rapid edits before 1500ms debounce should not fire remote saves yet
  controller.notifyChange(makeSnapshot({ title: 'S' }));
  clock.advance(500);
  controller.notifyChange(makeSnapshot({ title: 'Soft Linen' }));
  assert.equal(remoteSaves.length, 0);

  // Advance past debounce
  clock.advance(AUTOSAVE_DEBOUNCE_MS);
  await clock.flushMicrotasks();
  assert.equal(remoteSaves.length, 1);
  assert.equal(remoteSaves[0].title, 'Soft Linen');
  assert.equal(remoteSaves[0].reason, 'debounce');
  assert.equal(controller.getState().status, 'saved');
  assert.ok(statuses.includes('saving'));

  // Continuous typing every 1000ms (never pausing 1500ms) -> periodic max-wait fires at 20s
  for (let i = 1; i <= 20; i += 1) {
    controller.notifyChange(makeSnapshot({ title: `Soft Linen ${i}` }));
    clock.advance(1000);
    await clock.flushMicrotasks();
  }
  assert.ok(
    remoteSaves.some((s) => s.reason === 'periodic'),
    'Expected periodic save during continuous editing'
  );

  // Immediate flush on blur
  const countBeforeBlur = remoteSaves.length;
  controller.notifyChange(makeSnapshot({ title: 'Final Before Blur' }));
  await controller.flushNow('blur');
  assert.equal(remoteSaves.length, countBeforeBlur + 1);
  assert.equal(remoteSaves[remoteSaves.length - 1].reason, 'blur');
  assert.equal(readLocalDraft(draftId, storage)?.snapshot.title, 'Final Before Blur');

  controller.dispose();
});

// Scenario 2: Refresh mid-edit & full field preservation (including formatting, SEO, alignment)
test('Scenario 2: All blog fields persist and recover after reload with active editor session pointer', () => {
  const storage = new MemoryStorage();
  const draftId = createNewPostDraftId(1_750_000_000_000, 'reload01');
  const edited = makeSnapshot({
    title: 'Ceramic Lamp Styling',
    slug: 'ceramic-lamp-styling',
    postStatus: 'draft',
    category: 'Lighting',
    categorySlug: 'lighting',
    tags: ['Lamps', 'Warm Glow'],
    tagsInput: 'Lamps, Warm Glow',
    excerpt: 'Layer soft table lamps across your living room.',
    content:
      '<h2 style="font-size: 26px; font-family: Georgia, serif;">Warmth</h2><p style="color: #2B2B2B;">Use <a href="https://example.com">linen shades</a>.</p>',
    imageUrl: 'https://res.cloudinary.com/demo/image/upload/lamp.jpg',
    author: 'Nadia',
    publishedAt: '2026-06-15',
    readTime: '7 min read',
    featuredInSlider: true,
    trending: true,
    seoTitle: 'Ceramic Lamp Styling Guide',
    seoDescription: 'How to style ceramic lamps in cozy homes.',
    adsEnabled: false,
    textAlignDesktop: 'left',
    textAlignMobile: 'justify',
    textAlignHeadings: false,
    textAlignOverride: true,
  });

  writeActiveEditorSession({ draftId, blogId: null, updatedAt: 1_750_000_001_000 }, storage);
  writeLocalDraft(
    {
      draftId,
      blogId: null,
      version: 3,
      clientUpdatedAt: 1_750_000_001_000,
      lastSyncedVersion: 3,
      lastSyncedAt: 1_750_000_001_000,
      fingerprint: computeDraftFingerprint(edited),
      snapshot: edited,
    },
    storage
  );

  // Ensure no auth tokens/passwords leak into localStorage
  for (let i = 0; i < storage.length; i += 1) {
    const raw = storage.getItem(storage.key(i)!) || '';
    assert.ok(!raw.includes('password') && !raw.includes('idToken') && !raw.includes('Bearer'));
  }

  const pointer = readActiveEditorSession(storage);
  assert.deepEqual(pointer, { draftId, blogId: null, updatedAt: 1_750_000_001_000 });

  const remote = makeRemoteDraft(draftId, null, 3, 1_750_000_001_000, edited);
  const resolved = reconcileDraftRecovery({
    baseline: makeSnapshot(),
    remoteDraft: remote,
    localDraft: readLocalDraft(draftId, storage),
  });
  assert.equal(resolved.kind, 'database');
  if (resolved.kind === 'database') {
    const applied = applyDraftSnapshotToPost(resolved.snapshot, makeBasePost());
    assert.equal(applied.post.title, 'Ceramic Lamp Styling');
    assert.equal(applied.post.seoTitle, 'Ceramic Lamp Styling Guide');
    assert.equal(applied.post.adsEnabled, false);
    assert.equal(applied.post.textAlignDesktop, 'left');
    assert.equal(applied.post.textAlignMobile, 'justify');
    assert.equal(applied.post.textAlignHeadings, false);
    assert.equal(applied.post.textAlignOverride, true);
    assert.equal(applied.tagsInput, 'Lamps, Warm Glow');
    assert.equal(applied.post.content, edited.content);
  }
});

// Scenario 3: Close & reopen browser (empty localStorage) -> recovers from Firestore database draft
test('Scenario 3: Reopening in a fresh browser recovers latest draft from database alone', () => {
  const draftId = buildPostDraftId('post-42');
  const live = makeSnapshot({ title: 'Published Title', content: '<p>Live body</p>' });
  const savedDraft = makeSnapshot({ title: 'Updated Draft Title', content: '<p>Edited body</p>' });
  const remote = makeRemoteDraft(draftId, 'post-42', 4, 1_750_000_050_000, savedDraft);

  const resolved = reconcileDraftRecovery({
    baseline: live,
    remoteDraft: remote,
    localDraft: null,
  });
  assert.equal(resolved.kind, 'database');
  if (resolved.kind === 'database') {
    assert.equal(resolved.version, 4);
    assert.equal(resolved.snapshot.title, 'Updated Draft Title');
  }
});

// Scenario 4 & 5: Editing existing published blog never touches live post; publish transaction deletes draft atomically
test('Scenario 4 & 5: Editing published blog keeps live post untouched; publish removes draft only on success', async () => {
  const clock = new FakeClock();
  const storage = new MemoryStorage();
  const postsDb = new Map<string, PostItem>();
  const draftsDb = new Map<string, PostDraft>();

  const livePost: PostItem = {
    id: 'post-live-1',
    slug: 'morning-glow',
    title: 'Original Published Title',
    category: 'Skincare',
    categorySlug: 'skincare',
    tags: ['Glow'],
    status: 'published',
    excerpt: 'Original excerpt',
    content: '<p>Original published body</p>',
    imageUrl: '/images/glow.jpg',
    author: 'Clara',
    publishedAt: '2026-04-01',
    updatedAt: '2026-04-01',
    readTime: '4 min read',
    featuredInSlider: false,
    trending: false,
    seoTitle: 'Original SEO',
    seoDescription: 'Original desc',
    comments: [{ id: 'c1', author: 'Maya', date: '2026-04-02', body: 'Loved this!' }],
  };
  postsDb.set(livePost.id, livePost);

  const draftId = buildPostDraftId(livePost.id);
  const controller = new DraftAutosaveController({
    draftId,
    blogId: livePost.id,
    baselineSnapshot: extractDraftSnapshot(livePost),
    saveLocal: (rec) => writeLocalDraft(rec, storage),
    saveRemote: async ({ version, clientUpdatedAt, snapshot }) => {
      draftsDb.set(draftId, makeRemoteDraft(draftId, livePost.id, version, clientUpdatedAt, snapshot));
      return { status: 'saved', version, savedAt: clientUpdatedAt };
    },
    now: () => clock.nowMs,
    setTimer: clock.setTimer,
    clearTimer: clock.clearTimer,
  });

  const edited = extractDraftSnapshot({ ...livePost, title: 'Unpublished Revision' });
  controller.notifyChange(edited);
  await controller.flushNow('blur');

  // Live published post MUST remain untouched
  assert.equal(postsDb.get(livePost.id)?.title, 'Original Published Title');
  assert.equal(draftsDb.get(draftId)?.title, 'Unpublished Revision');

  // Simulated atomic publish transaction
  const publishTransaction = async (shouldFail: boolean) => {
    const nextPosts = new Map(postsDb);
    const nextDrafts = new Map(draftsDb);
    const existing = nextPosts.get(livePost.id)!;
    nextPosts.set(livePost.id, {
      ...existing,
      title: edited.title,
      comments: existing.comments,
    });
    nextDrafts.delete(draftId);
    if (shouldFail) throw new Error('Simulated transaction abort');
    postsDb.clear();
    nextPosts.forEach((v, k) => postsDb.set(k, v));
    draftsDb.clear();
    nextDrafts.forEach((v, k) => draftsDb.set(k, v));
  };

  // Failed publish preserves draft and live post
  await assert.rejects(() => publishTransaction(true));
  assert.equal(draftsDb.has(draftId), true);
  assert.equal(postsDb.get(livePost.id)?.title, 'Original Published Title');

  // Successful publish atomically updates post & removes draft
  await publishTransaction(false);
  removeLocalDraft(draftId, storage);
  clearActiveEditorSession(storage);
  assert.equal(postsDb.get(livePost.id)?.title, 'Unpublished Revision');
  assert.equal(postsDb.get(livePost.id)?.comments.length, 1);
  assert.equal(draftsDb.has(draftId), false);
  assert.equal(readLocalDraft(draftId, storage), null);

  controller.dispose();
});

// Scenario 6 & 7: Session expires mid-edit -> preserved locally, pauses retries, triggers re-auth, auto-syncs after login
test('Scenario 6 & 7: Session expiration preserves edits locally and auto-syncs after re-authentication', async () => {
  const clock = new FakeClock();
  const storage = new MemoryStorage();
  const draftId = createNewPostDraftId(clock.nowMs, 'auth0001');
  let authenticated = false;
  let authExpiredCalls = 0;
  let remoteSavedTitle: string | null = null;

  const controller = new DraftAutosaveController({
    draftId,
    blogId: null,
    baselineSnapshot: makeSnapshot(),
    saveLocal: (rec) => writeLocalDraft(rec, storage),
    saveRemote: async ({ version, snapshot }) => {
      if (!authenticated) {
        throw Object.assign(new Error('auth/id-token-expired'), { code: 'auth/id-token-expired' });
      }
      remoteSavedTitle = snapshot.title;
      return { status: 'saved', version, savedAt: clock.nowMs };
    },
    onAuthExpired: () => {
      authExpiredCalls += 1;
    },
    now: () => clock.nowMs,
    setTimer: clock.setTimer,
    clearTimer: clock.clearTimer,
  });

  controller.notifyChange(makeSnapshot({ title: 'Written Before Expiry' }));
  clock.advance(AUTOSAVE_DEBOUNCE_MS);
  await clock.flushMicrotasks();

  assert.equal(controller.getState().status, 'session_expired');
  assert.equal(authExpiredCalls, 1);
  assert.equal(remoteSavedTitle, null);
  assert.equal(readLocalDraft(draftId, storage)?.snapshot.title, 'Written Before Expiry');

  // Further edits while locked stay safely backed up locally without spamming auth errors
  controller.notifyChange(makeSnapshot({ title: 'Updated While Locked' }));
  clock.advance(30_000);
  await clock.flushMicrotasks();
  assert.equal(authExpiredCalls, 1);
  assert.equal(readLocalDraft(draftId, storage)?.snapshot.title, 'Updated While Locked');

  // Admin logs back in -> immediately syncs pending edits
  authenticated = true;
  const ok = await controller.resumeAfterAuth();
  assert.equal(ok, true);
  assert.equal(remoteSavedTitle, 'Updated While Locked');
  assert.equal(controller.getState().status, 'saved');
  assert.equal(readLocalDraft(draftId, storage)?.lastSyncedVersion, controller.getState().version);

  controller.dispose();
});

// Scenario 8: Failed request -> Save failed - Retrying... -> exponential backoff -> succeeds
test('Scenario 8: Transient save failure retries with backoff and recovers cleanly', async () => {
  const clock = new FakeClock();
  const storage = new MemoryStorage();
  const draftId = createNewPostDraftId(clock.nowMs, 'retry001');
  let attempts = 0;

  const controller = new DraftAutosaveController({
    draftId,
    blogId: null,
    baselineSnapshot: makeSnapshot(),
    saveLocal: (rec) => writeLocalDraft(rec, storage),
    saveRemote: async ({ version }) => {
      attempts += 1;
      if (attempts <= 2) {
        throw new Error('FirebaseError: unavailable - Failed to fetch');
      }
      return { status: 'saved', version, savedAt: clock.nowMs };
    },
    now: () => clock.nowMs,
    setTimer: clock.setTimer,
    clearTimer: clock.clearTimer,
  });

  controller.notifyChange(makeSnapshot({ title: 'Flaky Network Post' }));
  clock.advance(AUTOSAVE_DEBOUNCE_MS);
  await clock.flushMicrotasks();
  assert.equal(attempts, 1);
  assert.equal(controller.getState().status, 'retrying');

  clock.advance(computeRetryDelayMs(1));
  await clock.flushMicrotasks();
  assert.equal(attempts, 2);
  assert.equal(controller.getState().status, 'retrying');

  clock.advance(computeRetryDelayMs(2));
  await clock.flushMicrotasks();
  assert.equal(attempts, 3);
  assert.equal(controller.getState().status, 'saved');
  assert.equal(controller.getState().retryAttempt, 0);

  controller.dispose();
});

// Scenario 9: Coalescing concurrent edits & ignoring stale server versions
test('Scenario 9: Rapid concurrent edits coalesce and stale remote versions never overwrite newer edits', async () => {
  const clock = new FakeClock();
  const storage = new MemoryStorage();
  const draftId = createNewPostDraftId(clock.nowMs, 'race0001');

  const sent: Array<{ version: number; title: string }> = [];
  let releaseFirst!: () => void;
  let firstPending = true;

  const controller = new DraftAutosaveController({
    draftId,
    blogId: null,
    baselineSnapshot: makeSnapshot(),
    saveLocal: (rec) => writeLocalDraft(rec, storage),
    saveRemote: async ({ version, snapshot }) => {
      sent.push({ version, title: snapshot.title });
      if (firstPending) {
        firstPending = false;
        await new Promise<void>((resolve) => {
          releaseFirst = resolve;
        });
      }
      // Simulate server holding version 10 when second save runs
      if (snapshot.title === 'Draft V3' && version < 10) {
        return { status: 'stale', remoteVersion: 10 };
      }
      return { status: 'saved', version, savedAt: clock.nowMs };
    },
    now: () => clock.nowMs,
    setTimer: clock.setTimer,
    clearTimer: clock.clearTimer,
  });

  controller.notifyChange(makeSnapshot({ title: 'Draft V1' }));
  const p1 = controller.flushNow('blur');
  await clock.flushMicrotasks();
  assert.equal(sent.length, 1);

  // While V1 is in flight, V2 and V3 are edited rapidly -> V2 should be skipped/coalesced
  controller.notifyChange(makeSnapshot({ title: 'Draft V2' }));
  controller.notifyChange(makeSnapshot({ title: 'Draft V3' }));
  releaseFirst();
  await p1;

  assert.equal(
    sent.some((s) => s.title === 'Draft V2'),
    false,
    'Intermediate V2 should be coalesced'
  );
  const lastSent = sent[sent.length - 1];
  assert.equal(lastSent.title, 'Draft V3');
  assert.ok(lastSent.version > 10, `Expected bumped version > 10, got ${lastSent.version}`);
  assert.equal(controller.getState().status, 'saved');

  controller.dispose();
});

// Scenario 10: Newer unsynchronized local edits trigger explicit conflict choice; legacy keys migrate
test('Scenario 10: Newer unsynchronized local edits surface conflict prompt and legacy keys decode cleanly', () => {
  const baseline = makeSnapshot({ title: 'Base' });
  const remoteSnap = makeSnapshot({ title: 'Database Draft v2' });
  const localSnap = makeSnapshot({ title: 'Unsynced Local Draft v3' });
  const draftId = buildPostDraftId('post-99');

  const conflict = reconcileDraftRecovery({
    baseline,
    remoteDraft: makeRemoteDraft(draftId, 'post-99', 2, 1_750_000_010_000, remoteSnap),
    localDraft: {
      draftId,
      blogId: 'post-99',
      version: 3,
      clientUpdatedAt: 1_750_000_020_000,
      lastSyncedVersion: 2,
      lastSyncedAt: 1_750_000_010_000,
      fingerprint: computeDraftFingerprint(localSnap),
      snapshot: localSnap,
    } as LocalPostDraftRecord,
  });
  assert.equal(conflict.kind, 'local_newer_conflict');

  // If local was ALREADY synced at v2 and another device saved v3, choose database without conflict
  const syncedLocalV2 = makeSnapshot({ title: 'Database Draft v2' });
  const remoteV3 = makeSnapshot({ title: 'Other Browser v3' });
  const noConflict = reconcileDraftRecovery({
    baseline,
    remoteDraft: makeRemoteDraft(draftId, 'post-99', 3, 1_750_000_030_000, remoteV3),
    localDraft: {
      draftId,
      blogId: 'post-99',
      version: 2,
      clientUpdatedAt: 1_750_000_010_000,
      lastSyncedVersion: 2,
      lastSyncedAt: 1_750_000_010_000,
      fingerprint: computeDraftFingerprint(syncedLocalV2),
      snapshot: syncedLocalV2,
    },
  });
  assert.equal(noConflict.kind, 'database');
  if (noConflict.kind === 'database') {
    assert.equal(noConflict.snapshot.title, 'Other Browser v3');
  }

  // Legacy key migration
  const storage = new MemoryStorage();
  storage.setItem(
    'glow_draft_post_post-99',
    JSON.stringify({
      title: 'Legacy Title',
      content: '<p>Legacy content</p>',
      tagsInput: 'One, Two',
      savedAt: 1_750_000_005_000,
    })
  );
  const legacy = readLegacyLocalDraft('post-99', makeBasePost({ id: 'post-99' }), draftId, storage);
  assert.equal(legacy?.snapshot.title, 'Legacy Title');
  assert.deepEqual(legacy?.snapshot.tags, ['One', 'Two']);
  removeLegacyLocalDraft('post-99', storage);
  assert.equal(readLegacyLocalDraft('post-99', makeBasePost({ id: 'post-99' }), draftId, storage), null);

  // Error classification & deterministic IDs & no-op baseline revert
  assert.equal(isAuthOrSessionError(new Error('permission-denied')), true);
  assert.equal(isAuthOrSessionError(new Error('FirebaseError: unavailable')), false);
  assert.equal(buildPostDraftId('post-1'), buildPostDraftId('post-1'));
  const baseFp = computeDraftFingerprint(baseline);
  assert.equal(hasMeaningfulDraftContent(baseline, false, baseFp), false);
  assert.equal(listLocalDrafts(storage).length, 0);
});

test('Reverting edits back to baseline before first save clears pending state', () => {
  const clock = new FakeClock();
  const baseline = makeSnapshot({ title: '' });
  let remoteCalls = 0;
  const controller = new DraftAutosaveController({
    draftId: createNewPostDraftId(clock.nowMs, 'revert01'),
    blogId: null,
    baselineSnapshot: baseline,
    saveLocal: () => {},
    saveRemote: async ({ version }) => {
      remoteCalls += 1;
      return { status: 'saved', version, savedAt: clock.nowMs };
    },
    now: () => clock.nowMs,
    setTimer: clock.setTimer,
    clearTimer: clock.clearTimer,
  });

  controller.notifyChange(makeSnapshot({ title: 'Temp' }));
  assert.equal(controller.hasPendingChanges(), true);
  controller.notifyChange(makeSnapshot({ title: '' }));
  assert.equal(controller.hasPendingChanges(), false);
  clock.advance(AUTOSAVE_PERIODIC_MS);
  assert.equal(remoteCalls, 0);
  controller.dispose();
});
