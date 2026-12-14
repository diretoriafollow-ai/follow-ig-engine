import type { EngineRepository } from '../db/repository.ts';
import type { ConversationRecord } from '../types.ts';
import type { MetaClient } from './meta-client.ts';

function normalizeHandle(value?: string): string | undefined {
  const handle = value?.trim().toLowerCase().replace(/^@/, '');
  return handle && /^[a-z0-9._]{1,30}$/.test(handle) ? handle : undefined;
}

export async function checkCreatorRadar(
  repo: EngineRepository,
  meta: MetaClient,
  conv: ConversationRecord,
  now: Date,
  options: { trustedUsername?: string; recheck?: boolean; skipProfile?: boolean } = {},
): Promise<string | undefined> {
  try {
    let handle = normalizeHandle(options.trustedUsername);
    let state = await repo.resolveCreatorRadar(conv.igUserId, handle, now);
    if (!state.linked && !state.isExistingCreator && !state.blockReason && !handle &&
        !options.skipProfile && !options.recheck && meta.fetchUserUsername) {
      try { handle = normalizeHandle(await meta.fetchUserUsername(conv.igUserId)); }
      catch { /* Meta may hide the profile in Message Requests. The ID lookup still applies. */ }
      if (handle) state = await repo.resolveCreatorRadar(conv.igUserId, handle, now);
    }

    if (handle) conv.username = handle;
    if (state.isExistingCreator && !conv.isExistingCreator && state.blockReason !== 'creator_identity_conflict') {
      conv.isExistingCreator = true;
      await repo.upsertConversation(conv);
      await repo.cancelPendingFollowups(conv.igUserId, 'existing_creator');
    }
    if (state.linked && state.blockReason !== 'creator_identity_conflict') {
      await repo.syncRadarPreferences(conv.igUserId, conv.optOut, conv.humanPausedUntil, now);
    }
    return state.blockReason;
  } catch {
    return 'creator_radar_unavailable';
  }
}
