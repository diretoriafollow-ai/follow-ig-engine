import { liveRequest } from '../services/live2112.ts';
import { countLearningPatterns } from '../services/learning-digest.ts';
import { P0_DIRECT_SCOPE, P0_LEGACY_HOLDS, P0_RECOVERY_WINDOW_MS, P0_REVIEW_RETRY_REASONS, P0_SOURCE_REASONS } from '../services/p0-direct-recovery.ts';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import type { CreatorShippingIssue } from '../services/creator-shipping-issue.ts';
import { LIVE1212_CAMPAIGN, LIVE1212_INVITE_SCOPE, LIVE1212_INVITE_STEP, type Live1212Recipient, type Live1212Store } from '../services/live1212.ts';
import type {
  ConversationRecord,
  DiagnosticsSummary,
  LedgerMessage,
  NormalizedEvent,
  OfferConfig,
  ScheduledFollowup,
  SendChannel,
  SendIntentRecord,
  SendIntentStatus,
} from '../types.ts';
import type { CreatorRadarState, DashboardMetricsSnapshot, EngineRepository, FollowupHuntResult, LearnedSkillSummary, RawEventOutcomeDetails } from './repository.ts';
import { summarizeDiagnosticOutcomes } from './repository.ts';

const { Pool } = pg;

const LIVE1212_PRIORITY_ROWS = `
  SELECT r.*, EXISTS (
    SELECT 1 FROM events_raw e WHERE e.ig_user_id = r.ig_user_id
      AND e.event_type = 'dm_inbound' AND NOT e.is_echo AND e.meta_mid IS NOT NULL
      AND e.occurred_at > invite.occurred_at
  ) OR COALESCE(c.last_inbound_at > invite.occurred_at, FALSE) AS has_reply
  FROM ig_live1212_recipients r
  LEFT JOIN messages_ledger invite ON invite.meta_mid = r.invite_mid AND invite.ig_user_id = r.ig_user_id
    AND invite.direction IN ('OUTBOUND_BOT', 'OUTBOUND_HUMAN')
  LEFT JOIN conversations c ON c.ig_user_id = r.ig_user_id
  WHERE r.status = 'pending'`;

export class PostgresRepository implements EngineRepository, Live1212Store {
  private pool: pg.Pool;
  private learnedSkillsCache: { expiresAt: number; items: LearnedSkillSummary[] } | null = null;

  constructor(databaseUrl: string) {
    const useSsl =
      databaseUrl.includes('railway') ||
      databaseUrl.includes('supabase') ||
      databaseUrl.includes('neon') ||
      process.env.PGSSLMODE === 'require';

    this.pool = new Pool({
      connectionString: databaseUrl,
      max: 20,
      idleTimeoutMillis: 30_000,
      connectionTimeoutMillis: 10_000,
      ssl: useSsl ? { rejectUnauthorized: false } : undefined,
    });
  }

  async migrate(): Promise<void> {
    const __dirname = path.dirname(fileURLToPath(import.meta.url));
    const sqlPath = path.resolve(__dirname, '../../sql/001_init.sql');
    const sql = await fs.readFile(sqlPath, 'utf8');
    await this.pool.query(sql);
    await this.pool.query(
      `INSERT INTO schema_migrations (version) VALUES ('001_init') ON CONFLICT DO NOTHING`,
    );
    for (const name of ['002_live1212','003_strategic_followups','004_teamfollow_garrafa_233','005_downsell_2027_and_checkout_release']) {
      await this.pool.query(await fs.readFile(path.resolve(__dirname, '../../sql/'+name+'.sql'), 'utf8'));
    }
  }

  async pendingLive21() {
    const {rows}=await this.pool.query<import('../services/live2112.ts').Live21Entry>(`
      SELECT s.ig_user_id AS "igUserId",s.meta_message_id AS "inviteMid",m.comment_id AS "commentId",
             s.completed_at AS "invitedAt"
        FROM send_intents s LEFT JOIN messages_ledger m ON m.meta_mid=s.meta_message_id AND m.ig_user_id=s.ig_user_id
        JOIN conversations c ON c.ig_user_id=s.ig_user_id
       WHERE s.campaign_code='LIVE2112' AND s.step_name='LIVE2112_INVITE' AND s.status='SENT'
         AND s.meta_message_id IS NOT NULL AND s.completed_at IS NOT NULL
         AND NOT EXISTS (SELECT 1 FROM send_intents r WHERE r.ig_user_id=s.ig_user_id
           AND r.campaign_code='LIVE2112' AND r.step_name='LIVE2112_REMINDER')
       ORDER BY c.last_inbound_at DESC NULLS LAST, s.completed_at`);
    const deferred=await this.pool.query<import('../services/live2112.ts').Live21Entry>(`
      SELECT c.ig_user_id AS "igUserId", '' AS "inviteMid", true AS deferred,
        c.metadata->'live21Deferred'->>'commentId' AS "commentId",
        (c.metadata->'live21Deferred'->>'at')::timestamptz AS "invitedAt"
        FROM conversations c WHERE c.metadata->'live21Deferred'->>'commentId' IS NOT NULL
          AND NOT EXISTS (SELECT 1 FROM send_intents s WHERE s.ig_user_id=c.ig_user_id
            AND s.campaign_code='LIVE2112' AND s.step_name IN ('LIVE2112_INVITE','LIVE2112_REMINDER'))
      ORDER BY "invitedAt"`);
    return [...rows,...deferred.rows];
  }

  async live21Report(account:string) {
    const from = new Date('2026-12-19T03:00:00Z');
    const now = new Date();
    const end = new Date(Math.min(+now,Date.parse('2026-12-22T03:00:00Z')));
    const [touches,outbound,unanswered,live,review,reach,checkout]=await Promise.all([
      this.pool.query(`WITH touches AS (
        SELECT s.ig_user_id, to_char(s.completed_at AT TIME ZONE 'America/Sao_Paulo','DD/MM') AS day,
          s.step_name AS step, s.completed_at, s.completed_at >= '2026-12-19T17:19:35Z' AS upgraded,
          n.direction='INBOUND' AS returned, a.direction AS answer, a.step_name AS next_step
        FROM send_intents s
        LEFT JOIN LATERAL (
          SELECT m.direction,m.occurred_at FROM messages_ledger m
          WHERE m.ig_user_id=s.ig_user_id AND m.occurred_at>s.completed_at AND m.occurred_at<$2
            AND m.occurred_at<s.completed_at+interval '24 hours' AND m.direction<>'OUTBOUND_PUBLIC_REPLY'
            AND m.meta_mid IS NOT NULL AND m.comment_id IS NULL
          ORDER BY m.occurred_at,m.id LIMIT 1
        ) n ON TRUE
        LEFT JOIN LATERAL (
          SELECT m.direction,m.step_name FROM messages_ledger m WHERE m.ig_user_id=s.ig_user_id
            AND m.occurred_at>n.occurred_at AND m.occurred_at<$2 AND m.direction IN ('OUTBOUND_BOT','OUTBOUND_HUMAN')
            AND m.meta_mid IS NOT NULL AND m.comment_id IS NULL
          ORDER BY m.occurred_at,m.id LIMIT 1
        ) a ON n.direction='INBOUND'
        WHERE s.channel='DM' AND s.status='SENT' AND s.meta_message_id IS NOT NULL
          AND s.completed_at>=$1 AND s.completed_at<$2 AND s.step_name IN
          ('FOLLOWUP_OFFER','FOLLOWUP_INVITE','FOLLOWUP_CHECKOUT','FOLLOWUP_DEFERRED_SOFT'))
        SELECT day,step,upgraded,count(*)::int AS sent,count(distinct ig_user_id)::int AS people,
          count(*) FILTER(WHERE returned)::int AS replies,count(distinct ig_user_id) FILTER(WHERE returned)::int AS respondents,
          count(*) FILTER(WHERE returned AND answer='OUTBOUND_BOT')::int AS bot,
          count(*) FILTER(WHERE returned AND answer='OUTBOUND_HUMAN')::int AS human,
          count(*) FILTER(WHERE returned AND answer IS NULL)::int AS open,
          count(*) FILTER(WHERE returned AND next_step IN ('LINK','B2C_STORE_LINK','DOWNSELL_LINK'))::int AS links,
          count(*) FILTER(WHERE returned AND next_step='OFFER')::int AS offers
        FROM touches GROUP BY GROUPING SETS ((day),(day,step),(day,upgraded)) ORDER BY day,step,upgraded`,[from,end]),
      this.pool.query(`SELECT to_char(coalesce(completed_at,created_at) AT TIME ZONE 'America/Sao_Paulo','DD/MM') AS day,
        channel,status,step_name AS step,count(*)::int AS total,count(meta_message_id)::int AS receipts
        FROM send_intents WHERE coalesce(completed_at,created_at)>=$1 AND coalesce(completed_at,created_at)<$2
        GROUP BY 1,2,3,4 ORDER BY day,total DESC`,[from,end]),
      this.pool.query(`WITH last_turn AS (
        SELECT DISTINCT ON (ig_user_id) ig_user_id,event_type,outcome_reason,outcome_status,occurred_at,text_body
        FROM events_raw WHERE ig_account_id=$1 AND occurred_at>=$2 AND occurred_at<$3 AND NOT is_echo
          AND event_type IN ('dm_inbound','story_reply','reel_share','story_mention') AND meta_mid IS NOT NULL
        ORDER BY ig_user_id,occurred_at DESC,id DESC)
        SELECT event_type AS kind,case when outcome_reason ~ '^[a-z_]{1,55}$' then outcome_reason
          else coalesce(outcome_status,'pending') end AS reason,
          count(*)::int AS total,count(*) FILTER(WHERE text_body ~ '[[:alnum:]]')::int AS textual,
          count(*) FILTER(WHERE text_body ~* '^(sim+|quero|pode sim|pode mandar|manda o link)[[:space:]!?.]*$')::int AS yes
        FROM last_turn l WHERE NOT EXISTS(SELECT 1 FROM messages_ledger m WHERE m.ig_user_id=l.ig_user_id
          AND m.direction IN ('OUTBOUND_BOT','OUTBOUND_HUMAN') AND m.meta_mid IS NOT NULL AND m.occurred_at>=l.occurred_at
          AND m.comment_id IS NULL)
        GROUP BY 1,2 ORDER BY total DESC`,[account,from,end]),
      this.pool.query(`SELECT channel,step_name AS step,status,count(*)::int AS total,count(meta_message_id)::int AS receipts
        FROM send_intents WHERE campaign_code='LIVE2112' OR step_name='FAQ_GIFT_2112' OR
          (created_at>=$1 AND rendered_text LIKE '%21/12%20h de Brasília%') GROUP BY 1,2,3`,[from]),
      this.pool.query(`SELECT CASE WHEN event_key LIKE 'live2112-gift:%' THEN 'gift'
        WHEN event_key LIKE 'live2112-comment:v2:%' THEN 'current' WHEN event_key LIKE 'live2112-comment:%' THEN 'review' ELSE 'webhook' END AS source,
        outcome_status AS state, CASE WHEN outcome_reason ~ '^[a-z_0-9:]{1,64}$' THEN outcome_reason ELSE outcome_action END AS result,
        count(*)::int AS total FROM events_raw
        WHERE ig_account_id=$1 AND occurred_at>=$2 AND event_type='comment' AND media_id IN ('18105624710074373','18125704235286104')
          AND (lower(text_body) LIKE '%live%' OR event_key LIKE 'live2112-gift:%') GROUP BY 1,2,3`,[account,from]),
      this.pool.query(`SELECT count(*)::int AS enrolled,
        count(*) FILTER(WHERE c.last_inbound_at>'2026-12-20T23:00:05Z')::int AS window_signal
        FROM send_intents s JOIN conversations c USING(ig_user_id)
        WHERE s.campaign_code='LIVE2112' AND s.step_name='LIVE2112_INVITE' AND s.status='SENT' AND s.meta_message_id IS NOT NULL`),
      this.pool.query(`SELECT to_char(scheduled_for AT TIME ZONE 'America/Sao_Paulo','DD/MM') AS day,
         status,CASE WHEN cancel_reason ~ '^[a-z0-9_:]{1,60}$' THEN cancel_reason ELSE NULL END AS reason,
         count(*)::int AS slots, count(distinct ig_user_id)::int AS leads, count(*) FILTER(WHERE scheduled_for<now())::int AS due
         FROM followups_scheduled WHERE stage='CHECKOUT' AND scheduled_for>=$1 AND scheduled_for<'2026-12-22T03:00Z'
         GROUP BY 1,2,3 ORDER BY day,status`,[from])
    ]);
    // Count actual requests once per profile, even if webhook and scan both see the same comment.
    const inputs=await this.pool.query(`SELECT e.ig_user_id,e.event_type,e.text_body,c.hold_reason,c.stage,c.opt_out,
       c.human_paused_until,c.metadata->'live21Deferred'->>'commentId' AS deferred
       FROM events_raw e LEFT JOIN conversations c USING(ig_user_id)
       WHERE e.ig_account_id=$1 AND NOT e.is_echo AND e.ig_user_id<>$1 AND e.occurred_at>=$2 AND e.occurred_at<$3
       AND e.event_type IN ('comment','dm_inbound','story_reply') AND e.text_body ILIKE '%live%'`,
       [account,from,new Date(Math.min(+now, Date.parse('2026-12-21T23:10:00Z')))]);
    const req=inputs.rows.filter(x=>liveRequest(x.text_body));
    const distinct=(filter:(x:any)=>boolean)=>new Set(req.filter(filter).map(x=>x.ig_user_id)).size;
    const requests={profiles:distinct(()=>true),comments:distinct(x=>x.event_type==='comment'),
      direct:distinct(x=>x.event_type!=='comment'),deferred:distinct(x=>!!x.deferred),
      protected:distinct(x=>x.opt_out || x.hold_reason || x.human_paused_until>now || ['HUMAN_PAUSED','STOPPED','BOUGHT'].includes(x.stage))};
    return {asOf:now,requests,checkout:checkout.rows,touches:touches.rows,outbound:outbound.rows,unanswered:unanswered.rows,live:live.rows,
      review:review.rows,reach:reach.rows[0]};
  }


  async stageLive1212(entries: Live1212Recipient[]): Promise<number> {
    const db = await this.pool.connect();
    try {
      await db.query('BEGIN');
      await db.query('SELECT pg_advisory_xact_lock(2026121211)');
      const existing = await db.query<{ ig_user_id: string; invite_mid: string; invite_text: string }>(
        `SELECT ig_user_id, invite_mid, invite_text FROM ig_live1212_recipients
         WHERE ig_user_id = ANY($1::text[]) OR invite_mid = ANY($2::text[])`,
        [entries.map((entry) => entry.igUserId), entries.map((entry) => entry.inviteMid)],
      );
      const byUser = new Map(entries.map((entry) => [entry.igUserId, entry]));
      if (existing.rows.some((row) => {
        const entry = byUser.get(row.ig_user_id);
        return entry?.inviteMid !== row.invite_mid || entry.inviteText !== row.invite_text;
      })) {
        await db.query('ROLLBACK');
        return -1;
      }
      const res = await db.query(
        `INSERT INTO ig_live1212_recipients (ig_user_id, invite_mid, invite_text)
         SELECT "igUserId", "inviteMid", "inviteText"
         FROM jsonb_to_recordset($1::jsonb) AS r("igUserId" text, "inviteMid" text, "inviteText" text)
         ON CONFLICT (ig_user_id) DO NOTHING`, [JSON.stringify(entries)],
      );
      await db.query('COMMIT');
      return res.rowCount ?? 0;
    } catch (error) {
      await db.query('ROLLBACK').catch(() => {});
      throw error;
    } finally {
      db.release();
    }
  }

  async pendingLive1212(limit: number): Promise<Live1212Recipient[]> {
    const { rows } = await this.pool.query<Live1212Recipient>(
      `SELECT ig_user_id AS "igUserId", invite_mid AS "inviteMid", invite_text AS "inviteText"
       FROM (${LIVE1212_PRIORITY_ROWS}) pending
       ORDER BY checked_at NULLS FIRST, has_reply DESC, ig_user_id LIMIT $1`, [limit],
    );
    return rows;
  }

  async countLive1212ReplyCandidates(): Promise<number> {
    const { rows } = await this.pool.query<{ count: number }>(
      `SELECT count(*)::int AS count FROM (${LIVE1212_PRIORITY_ROWS}) pending WHERE has_reply`,
    );
    return rows[0].count;
  }

  async hasStagedLive1212Invite(igUserId: string): Promise<boolean> {
    const res = await this.pool.query('SELECT 1 FROM ig_live1212_recipients WHERE ig_user_id = $1', [igUserId]);
    return (res.rowCount ?? 0) > 0;
  }

  async canRetryLive1212Invite(originalKey: string, igUserId: string, latestMid: string, text: string): Promise<boolean> {
    const { rows } = await this.pool.query<{ retryable: boolean }>(
      `SELECT EXISTS (
          SELECT 1 FROM events_raw
          WHERE event_key = $1 AND ig_user_id = $2 AND processing_status = 'PROCESSED' AND outcome_status = 'HELD'
            AND outcome_reason IN ('live1212_invite_followup_unproven','live1212_invite_inbound_intent_unproven')
            AND payload_json #>> '{directReview,action}' = 'followup'
            AND payload_json #>> '{directReview,scope}' = $3
            AND payload_json #>> '{directReview,latestMid}' = $4
            AND payload_json #>> '{directReview,text}' = $5
        ) AND NOT EXISTS (SELECT 1 FROM send_intents WHERE idempotency_key = $6)
          AND NOT EXISTS (SELECT 1 FROM ig_live1212_recipients WHERE ig_user_id = $2) AS retryable`,
      [originalKey, igUserId, LIVE1212_INVITE_SCOPE, latestMid, text, `${igUserId}:${LIVE1212_CAMPAIGN}:${LIVE1212_INVITE_STEP}:once`],
    );
    return rows[0].retryable;
  }

  async recordLive1212Check(igUserId: string, status: 'pending' | 'finished', reason: string): Promise<void> {
    await this.pool.query(`UPDATE ig_live1212_recipients SET status = $2, reason = $3, checked_at = NOW()
      WHERE ig_user_id = $1 AND status = 'pending'`, [igUserId, status, reason]);
  }

  async getLive1212Status(): Promise<Array<{ status: string; reason: string; count: number }>> {
    const { rows } = await this.pool.query<{ status: string; reason: string; count: number }>(
      `SELECT status, reason, count(*)::int AS count FROM ig_live1212_recipients GROUP BY status, reason ORDER BY status, reason`,
    );
    return rows;
  }

  async getLive1212Signal(): Promise<Date | undefined> {
    const { rows } = await this.pool.query<{ observed_at: Date | null }>(
      `SELECT observed_at FROM ig_live1212_signal WHERE singleton`,
    );
    return rows[0]?.observed_at ?? undefined;
  }

  async setLive1212Signal(observedAt: Date | null): Promise<void> {
    await this.pool.query(`INSERT INTO ig_live1212_signal (singleton, observed_at) VALUES (TRUE, $1)
      ON CONFLICT (singleton) DO UPDATE SET observed_at = EXCLUDED.observed_at`, [observedAt]);
  }

  async healthcheck(): Promise<boolean> {
    const res = await this.pool.query(`SELECT
      has_column_privilege('ops_contacts', 'ig_user_id', 'UPDATE')
      AND has_column_privilege('ops_contacts', 'opt_out', 'UPDATE')
      AND has_column_privilege('ops_contacts', 'opt_out_at', 'UPDATE')
      AND has_column_privilege('ops_contacts', 'human_paused_until', 'UPDATE')
      AND has_column_privilege('ops_contacts', 'updated_at', 'UPDATE')
      AND has_table_privilege('ops_contacts', 'SELECT')
      AND has_table_privilege('ops_creators', 'SELECT')
      AND has_table_privilege('ops_cases', 'SELECT')
      AND has_table_privilege('ops_orders', 'SELECT') AS ok`).catch(() => null);
    return res?.rows[0]?.ok === true;
  }

  async close(): Promise<void> {
    await this.pool.end();
  }

  async creatorShippingBridgeReady(): Promise<boolean> {
    const {rows:[row]} = await this.pool.query<{ready:boolean | null}>(`SELECT
      has_function_privilege(to_regprocedure('ops_open_ig_shipping_case(text,text,text,timestamp with time zone)'), 'EXECUTE')
      AND has_table_privilege(to_regclass('ops_omnichannel_events'), 'SELECT')
      AND has_table_privilege(to_regclass('ops_omnichannel_events'), 'INSERT')
      AND has_table_privilege(to_regclass('ops_cases'), 'INSERT') AS ready`);
    return row.ready === true;
  }

  async recordCreatorShippingIssue(igUserId: string, eventKey: string, issue: CreatorShippingIssue,
    occurredAt: Date): Promise<string | null> {
    const { rows: [row] } = await this.pool.query<{ case_id: string | null }>(
      'SELECT ops_open_ig_shipping_case($1,$2,$3,$4) AS case_id', [igUserId,eventKey,issue,occurredAt],
    );
    return row.case_id;
  }

  async resolveCreatorRadar(igUserId: string, handle: string | undefined, now: Date): Promise<CreatorRadarState> {
    const db = handle ? await this.pool.connect() : undefined;
    try {
      if (db) {
        await db.query('BEGIN');
        // Serialize claims for an Instagram ID, including when it has no linked contact yet.
        await db.query("SELECT pg_advisory_xact_lock(hashtextextended('creator-radar:' || $1, 0))", [igUserId]);
      }
      const { rows: [result] } = await (db ?? this.pool).query(`
        WITH linked AS MATERIALIZED (
          SELECT contact_id FROM ops_contacts WHERE ig_user_id = $1
        ), matched AS MATERIALIZED (
          SELECT creator_code, contact_id FROM ops_creators
          WHERE status = 'active' AND lower(regexp_replace(btrim(handle_ig), '^@', '')) = $2::text
        ), candidate AS (
          SELECT m.contact_id, c.ig_user_id FROM matched m
          JOIN ops_contacts c ON c.contact_id = m.contact_id
          WHERE (SELECT count(*) FROM matched) = 1
        ), bound AS (${db ? `
          UPDATE ops_contacts c SET ig_user_id = $1, updated_at = NOW()
          FROM candidate x WHERE c.contact_id = x.contact_id AND c.ig_user_id IS NULL
            AND NOT EXISTS (SELECT 1 FROM linked)
          RETURNING c.contact_id` : 'SELECT NULL::bigint AS contact_id WHERE FALSE'}
        ), contacts AS (
          SELECT contact_id FROM linked UNION SELECT contact_id FROM bound
          UNION SELECT contact_id FROM candidate
        ), creators AS (
          SELECT creator_code, 'active'::text AS status FROM matched
          UNION SELECT creator_code, status FROM ops_creators WHERE contact_id IN (SELECT contact_id FROM contacts)
        )
        SELECT EXISTS (SELECT 1 FROM linked UNION ALL SELECT 1 FROM bound) AS linked,
          EXISTS (SELECT 1 FROM creators WHERE status = 'active') AS creator,
          (SELECT count(*) FROM linked) > 1 OR (SELECT count(*) FROM matched) > 1 OR EXISTS (
            SELECT 1 FROM candidate x WHERE (x.ig_user_id IS NOT NULL AND x.ig_user_id <> $1)
              OR EXISTS (SELECT 1 FROM linked l WHERE l.contact_id <> x.contact_id)
              OR (x.ig_user_id IS NULL AND NOT EXISTS (SELECT 1 FROM linked) AND NOT EXISTS (SELECT 1 FROM bound))
          ) AS conflict,
          EXISTS (SELECT 1 FROM ops_contacts WHERE contact_id IN (SELECT contact_id FROM contacts) AND opt_out) AS opt_out,
          EXISTS (SELECT 1 FROM ops_contacts WHERE contact_id IN (SELECT contact_id FROM contacts)
            AND human_paused_until > $3::timestamptz) AS paused,
          EXISTS (SELECT 1 FROM ops_contacts WHERE contact_id IN (SELECT contact_id FROM contacts)
            AND NULLIF(btrim(individual_hold_reason), '') IS NOT NULL) AS held,
          EXISTS (SELECT 1 FROM ops_cases c WHERE c.status <> 'closed' AND (
            c.creator_code IN (SELECT creator_code FROM creators) OR EXISTS (
              SELECT 1 FROM ops_orders o WHERE o.contact_id IN (SELECT contact_id FROM contacts)
                AND (o.yampi_order_id = c.yampi_order_id OR o.bling_order_id = c.bling_order_id)
            )
          )) AS open_case`, [igUserId, handle ?? null, now]);
      if (db) await db.query('COMMIT');
      const blockReason: CreatorRadarState['blockReason'] = result.conflict ? 'creator_identity_conflict'
        : result.opt_out ? 'omnichannel_opt_out'
        : result.paused ? 'omnichannel_human_pause'
        : result.held ? 'omnichannel_individual_hold'
        : result.open_case ? 'omnichannel_open_case' : undefined;
      return { linked: result.linked, isExistingCreator: result.creator, blockReason };
    } catch (error) {
      if (db) await db.query('ROLLBACK').catch(() => {});
      throw error;
    } finally {
      db?.release();
    }
  }

  async syncRadarPreferences(igUserId: string, optOut: boolean, pausedUntil: Date | undefined, now: Date): Promise<void> {
    const activePause = pausedUntil && pausedUntil > now ? pausedUntil : null;
    if (!optOut && !activePause) return;
    await this.pool.query(`UPDATE ops_contacts SET opt_out = opt_out OR $2::boolean,
      opt_out_at = CASE WHEN $2::boolean THEN COALESCE(opt_out_at, $4::timestamptz) ELSE opt_out_at END,
      human_paused_until = GREATEST(human_paused_until, $3::timestamptz), updated_at = NOW()
      WHERE ig_user_id = $1 AND (SELECT count(*) FROM ops_contacts WHERE ig_user_id = $1) = 1
        AND (($2::boolean AND NOT opt_out) OR $3::timestamptz > COALESCE(human_paused_until, '-infinity'))`,
    [igUserId, optOut, activePause, now]);
  }

  async recordRawEventIfNew(event: NormalizedEvent): Promise<{ inserted: boolean }> {
    const res = await this.pool.query(
      `INSERT INTO events_raw (
         event_key, event_type, ig_account_id, ig_user_id, conversation_id,
         meta_mid, comment_id, media_id, text_body, is_echo, occurred_at, payload_json
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)
       ON CONFLICT (event_key) DO NOTHING
       RETURNING id`,
      [
        event.eventKey,
        event.eventType,
        event.igAccountId,
        event.igUserId,
        event.conversationId ?? null,
        event.metaMid ?? null,
        event.commentId ?? null,
        event.mediaId ?? null,
        event.textBody,
        event.isEcho,
        event.occurredAt,
        JSON.stringify(event.rawPayload ?? {}),
      ],
    );
    return { inserted: (res.rowCount ?? 0) > 0 };
  }

  async markRawEventStatus(
    eventKey: string,
    status: 'PROCESSED' | 'IGNORED' | 'FAILED',
    details?: string | RawEventOutcomeDetails,
  ): Promise<void> {
    const reviewOutcome = typeof details === 'string' ? details : details?.reviewOutcome;
    const reviewMetaAccepted = typeof details === 'string' ? undefined : details?.reviewMetaAccepted;
    const outcomeStatus = typeof details === 'string' ? undefined : details?.outcomeStatus;
    const outcomeReason = typeof details === 'string' ? undefined : details?.outcomeReason;
    const outcomeAction = typeof details === 'string' ? undefined : details?.outcomeAction;
    await this.pool.query(
      `UPDATE events_raw SET processing_status = $2, processed_at = NOW(),
          outcome_status = COALESCE($4, outcome_status),
          outcome_reason = COALESCE($5, outcome_reason),
          outcome_action = COALESCE($6, outcome_action),
          payload_json = CASE WHEN $3::text IS NULL THEN payload_json
            ELSE COALESCE(payload_json, '{}'::jsonb) || jsonb_build_object('reviewOutcome', $3::text)
              || CASE WHEN $7::boolean IS NULL THEN '{}'::jsonb ELSE jsonb_build_object('reviewMetaAccepted',$7::boolean) END END
        WHERE event_key = $1`,
      [eventKey, status, reviewOutcome ?? null, outcomeStatus ?? null, outcomeReason ?? null, outcomeAction ?? null, reviewMetaAccepted ?? null],
    );
  }

  async getOrphanQueuedEvents(minAgeSeconds = 120, maxAgeMinutes = 20, limit = 25): Promise<NormalizedEvent[]> {
    const res = await this.pool.query(
      `SELECT event_key, event_type, ig_account_id, ig_user_id, conversation_id,
              meta_mid, comment_id, media_id, text_body, is_echo, occurred_at, payload_json
       FROM events_raw
       WHERE processing_status = 'QUEUED'
         AND received_at <= NOW() - ($1::int * INTERVAL '1 second')
         AND received_at >= NOW() - ($2::int * INTERVAL '1 minute')
         AND event_type IN ('dm_inbound', 'dm_echo', 'dm_read', 'story_reply', 'reel_share', 'comment')
       ORDER BY occurred_at ASC
       LIMIT $3`,
      [minAgeSeconds, maxAgeMinutes, limit],
    );
    return res.rows.map((r) => ({
      eventKey: r.event_key,
      eventType: r.event_type,
      igAccountId: r.ig_account_id,
      igUserId: r.ig_user_id,
      conversationId: r.conversation_id ?? undefined,
      metaMid: r.meta_mid ?? undefined,
      commentId: r.comment_id ?? undefined,
      mediaId: r.media_id ?? undefined,
      textBody: String(r.text_body || ''),
      isEcho: Boolean(r.is_echo),
      isLiveComment: r.event_key.startsWith('live_comment:'),
      username: typeof r.payload_json?.value?.from?.username === 'string' ? r.payload_json.value.from.username : undefined,
      signedMetaWebhook: Boolean(r.payload_json?.signedMetaWebhook),
      inboxFolder: r.payload_json?.inboxFolder === 'requests' ? 'requests' : undefined,
      adReferral: r.payload_json?.adReferral === true,
      directReview: r.event_key.startsWith('reviewed-direct:') && [LIVE1212_INVITE_SCOPE,P0_DIRECT_SCOPE].includes(r.payload_json?.directReview?.scope)
        ? r.payload_json.directReview : undefined,
      occurredAt: new Date(r.occurred_at),
      rawPayload: r.payload_json ?? {},
    }));
  }

  async listP0RecoveryCandidates(accountId:string, now:Date, limit:number, automated = false) {
    const res = await this.pool.query<{ig_user_id:string;meta_mid:string;reason:string}>(`
      WITH recent AS (
        SELECT DISTINCT ON (ig_user_id) ig_user_id, meta_mid, occurred_at, event_type, text_body, lower(outcome_reason) AS reason
        FROM events_raw WHERE ig_account_id=$1 AND occurred_at BETWEEN $2 AND $3
          AND NOT is_echo AND event_type IN ('dm_inbound','reel_share') AND meta_mid IS NOT NULL
        ORDER BY ig_user_id,occurred_at DESC,id DESC
      )
      SELECT r.ig_user_id,r.meta_mid,r.reason FROM recent r JOIN conversations c USING(ig_user_id)
      WHERE r.reason=ANY($4::text[]) AND c.opt_out=false AND c.is_buyer=false AND c.is_existing_creator=false
        AND c.stage NOT IN ('STOPPED','BOUGHT') AND (c.human_paused_until IS NULL OR c.human_paused_until<=$3)
        AND ((c.hold_reason IS NULL AND c.stage<>'HUMAN_PAUSED') OR lower(c.hold_reason)=ANY($5::text[]))
        AND (c.last_outbound_at IS NULL OR c.last_outbound_at<r.occurred_at)
        AND NOT EXISTS(SELECT 1 FROM send_intents s WHERE s.ig_user_id=r.ig_user_id AND s.channel<>'COMMENT_PUBLIC_REPLY'
          AND (s.status IN ('RESERVED','UNCERTAIN') OR (s.status='SENT' AND COALESCE(s.completed_at,s.created_at)>=r.occurred_at)))
        AND (NOT $7::boolean OR (r.occurred_at <= $3 - interval '5 minutes'
          AND (r.event_type = 'reel_share' OR r.text_body ~* '^(?:sim+|pode sim|quero sim|manda o link|quero o link)[[:space:].!?]*$'
            OR r.text_body ~* '(^|[^[:alpha:]])(frete|pix|parcelar|parcelamento|preço|valor|quanto custa|quero comprar|onde compro)([^[:alpha:]]|$)')
          AND NOT EXISTS (SELECT 1 FROM events_raw e
            WHERE e.ig_user_id=r.ig_user_id AND e.event_key LIKE 'reviewed-direct:%'
              AND e.payload_json #>> '{directReview,scope}'=$8
              AND e.payload_json #>> '{directReview,latestMid}'=r.meta_mid)))
      ORDER BY r.occurred_at LIMIT $6`,
    [accountId,new Date(now.getTime()-P0_RECOVERY_WINDOW_MS),now,P0_SOURCE_REASONS,P0_LEGACY_HOLDS,limit,automated,P0_DIRECT_SCOPE]);
    return res.rows.map(r=>({igUserId:r.ig_user_id,latestMid:r.meta_mid,reason:r.reason}));
  }

  async hasP0RecoveryConflict(userId:string,inboundAt:Date,excludeKey?:string) {
    const {rows:[row]} = await this.pool.query<{blocked:boolean}>(`SELECT EXISTS(
      SELECT 1 FROM send_intents WHERE ig_user_id=$1 AND channel<>'COMMENT_PUBLIC_REPLY'
        AND idempotency_key IS DISTINCT FROM $3::text
        AND (status IN ('RESERVED','UNCERTAIN') OR
          (status='SENT' AND COALESCE(completed_at,created_at)>=$2))
    ) AS blocked`,[userId,inboundAt,excludeKey ?? null]);
    return row.blocked;
  }

  async canRetryP0DirectReview(originalKey:string,userId:string,latestMid:string) {
    const result = await this.pool.query(`SELECT 1 FROM events_raw
      WHERE event_key=$1 AND ig_user_id=$2 AND processing_status IN ('PROCESSED','IGNORED')
        AND outcome_reason=ANY($5::text[]) AND payload_json->'reviewMetaAccepted' IS DISTINCT FROM 'true'::jsonb
        AND payload_json#>>'{directReview,action}'='resume'
        AND payload_json#>>'{directReview,scope}'=$3
        AND payload_json#>>'{directReview,latestMid}'=$4`,
    [originalKey,userId,P0_DIRECT_SCOPE,latestMid,P0_REVIEW_RETRY_REASONS]);
    return Boolean(result.rowCount);
  }

  async getRecordedReelShare(accountId: string, userId: string, mid: string) {
    const result = await this.pool.query<{ payload: unknown; signed: boolean; occurredAt: Date }>(
      `SELECT payload_json AS payload, occurred_at AS "occurredAt",
              COALESCE(payload_json->'signedMetaWebhook' = 'true'::jsonb, false) AS signed
       FROM events_raw WHERE event_key = $1 AND ig_account_id = $2 AND ig_user_id = $3 AND NOT is_echo`,
      [`reel_share:${mid}`, accountId, userId],
    );
    return result.rows[0];
  }

  async getReviewedOutcomes(eventKeys: string[]) {
    const result = await this.pool.query(
      `SELECT event_key AS key, processing_status AS status, payload_json->>'reviewOutcome' AS outcome,
              (payload_json->'reviewMetaAccepted')::boolean AS "metaAccepted"
        FROM events_raw WHERE event_key = ANY($1::text[])`,
      [eventKeys],
    );
    return result.rows.map(({metaAccepted,...row})=>metaAccepted===null ? row : {...row,metaAccepted});
  }

  async getRitualCommentOutcomes(ids: string[]) {
    const { rows } = await this.pool.query(
      `SELECT e.event_key AS key, COALESCE(e.outcome_status, e.processing_status) AS status,
          e.outcome_reason AS reason, e.outcome_action AS action, e.processed_at AS "processedAt",
          EXISTS (SELECT 1 FROM send_intents i
            WHERE i.idempotency_key = e.ig_user_id || ':RITUAL28:INVITE:' || e.comment_id
              AND i.status = 'SENT' AND NULLIF(i.meta_message_id, '') IS NOT NULL) AS "privateReceipt",
          EXISTS (SELECT 1 FROM send_intents i
            WHERE i.idempotency_key = e.ig_user_id || ':RITUAL28:PUBLIC_ACK:' || e.comment_id
              AND i.status = 'SENT' AND NULLIF(i.meta_message_id, '') IS NOT NULL) AS "publicReceipt"
       FROM events_raw e WHERE e.event_key = ANY($1::text[])`,
      [ids.flatMap(id => [`comment:${id}`, `reviewed-ritual-comment:${id}`, `reviewed-ritual-comment:${id}:profile`])],
    );
    return rows;
  }

  async hasRitualCommentConflict(igUserId: string, commentId: string): Promise<boolean> {
    const { rows } = await this.pool.query<{ blocked: boolean }>(
      `SELECT EXISTS (
          SELECT 1 FROM send_intents WHERE ig_user_id = $1
            AND (status IN ('RESERVED', 'UNCERTAIN')
              OR (status = 'SENT' AND step_name IN ('INVITE', 'OFFER', 'LINK')))
        ) OR EXISTS (
          SELECT 1 FROM messages_ledger WHERE ig_user_id = $1
            AND direction IN ('OUTBOUND_BOT', 'OUTBOUND_HUMAN')
        ) OR EXISTS (
          SELECT 1 FROM send_intents WHERE idempotency_key = $1 || ':RITUAL28:PUBLIC_ACK:' || $2
            AND status IN ('SENT', 'RESERVED', 'UNCERTAIN')
        ) AS blocked`,
      [igUserId, commentId],
    );
    return rows[0]?.blocked !== false;
  }

  async getConversation(igUserId: string): Promise<ConversationRecord | null> {
    const res = await this.pool.query(`SELECT * FROM conversations WHERE ig_user_id = $1`, [
      igUserId,
    ]);
    const r = res.rows[0];
    if (!r) return null;
    return {
      igUserId: r.ig_user_id,
      conversationId: r.conversation_id ?? undefined,
      username: r.username ?? undefined,
      stage: r.stage,
      activeCampaign: r.active_campaign,
      entrySource: r.entry_source ?? undefined,
      lastInboundAt: r.last_inbound_at ? new Date(r.last_inbound_at) : undefined,
      lastOutboundAt: r.last_outbound_at ? new Date(r.last_outbound_at) : undefined,
      lastHumanOutboundAt: r.last_human_outbound_at
        ? new Date(r.last_human_outbound_at)
        : undefined,
      lastReadMid: r.last_read_mid ?? undefined,
      lastReadAt: r.last_read_at ? new Date(r.last_read_at) : undefined,
      humanPausedUntil: r.human_paused_until ? new Date(r.human_paused_until) : undefined,
      holdReason: r.hold_reason ?? undefined,
      isBuyer: Boolean(r.is_buyer),
      isExistingCreator: Boolean(r.is_existing_creator),
      optOut: Boolean(r.opt_out),
      reentryCampaigns: Array.isArray(r.reentry_campaigns) ? r.reentry_campaigns : [],
      metadata: r.metadata ?? {},
      createdAt: new Date(r.created_at),
      updatedAt: new Date(r.updated_at),
    };
  }

  async upsertConversation(conv: ConversationRecord): Promise<ConversationRecord> {
    await this.pool.query(
      `INSERT INTO conversations (
         ig_user_id, conversation_id, username, stage, active_campaign, entry_source,
         last_inbound_at, last_outbound_at, last_human_outbound_at, last_read_mid,
         last_read_at, human_paused_until, hold_reason, is_buyer, is_existing_creator,
         opt_out, reentry_campaigns, metadata, updated_at
       ) VALUES (
         $1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17::jsonb,$18::jsonb,NOW()
       )
       ON CONFLICT (ig_user_id) DO UPDATE SET
         conversation_id = COALESCE(EXCLUDED.conversation_id, conversations.conversation_id),
         username = COALESCE(EXCLUDED.username, conversations.username),
         stage = EXCLUDED.stage,
         active_campaign = EXCLUDED.active_campaign,
         entry_source = COALESCE(EXCLUDED.entry_source, conversations.entry_source),
         last_inbound_at = COALESCE(EXCLUDED.last_inbound_at, conversations.last_inbound_at),
         last_outbound_at = COALESCE(EXCLUDED.last_outbound_at, conversations.last_outbound_at),
         last_human_outbound_at = COALESCE(EXCLUDED.last_human_outbound_at, conversations.last_human_outbound_at),
         last_read_mid = COALESCE(EXCLUDED.last_read_mid, conversations.last_read_mid),
         last_read_at = COALESCE(EXCLUDED.last_read_at, conversations.last_read_at),
         human_paused_until = EXCLUDED.human_paused_until,
         hold_reason = EXCLUDED.hold_reason,
         is_buyer = EXCLUDED.is_buyer,
         is_existing_creator = EXCLUDED.is_existing_creator,
         opt_out = EXCLUDED.opt_out,
         reentry_campaigns = EXCLUDED.reentry_campaigns,
         metadata = EXCLUDED.metadata,
         updated_at = NOW()`,
      [
        conv.igUserId,
        conv.conversationId ?? null,
        conv.username ?? null,
        conv.stage,
        conv.activeCampaign,
        conv.entrySource ?? null,
        conv.lastInboundAt ?? null,
        conv.lastOutboundAt ?? null,
        conv.lastHumanOutboundAt ?? null,
        conv.lastReadMid ?? null,
        conv.lastReadAt ?? null,
        conv.humanPausedUntil ?? null,
        conv.holdReason ?? null,
        conv.isBuyer,
        conv.isExistingCreator,
        conv.optOut,
        JSON.stringify(conv.reentryCampaigns),
        JSON.stringify(conv.metadata),
      ],
    );
    return { ...conv, updatedAt: new Date() };
  }

  async appendLedgerMessage(msg: LedgerMessage): Promise<void> {
    await this.pool.query(
      `INSERT INTO messages_ledger (
         ig_user_id, direction, meta_mid, comment_id, step_name, campaign_code, body_text, occurred_at
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
       ON CONFLICT (meta_mid) DO NOTHING`,
      [
        msg.igUserId,
        msg.direction,
        msg.metaMid ?? null,
        msg.commentId ?? null,
        msg.stepName ?? null,
        msg.campaignCode ?? null,
        msg.bodyText,
        msg.occurredAt,
      ],
    );
  }

  async getRecentLedger(igUserId: string, limit = 15): Promise<LedgerMessage[]> {
    const res = await this.pool.query(
      `SELECT * FROM (
         SELECT * FROM messages_ledger WHERE ig_user_id = $1 ORDER BY occurred_at DESC, id DESC LIMIT $2
       ) sub ORDER BY occurred_at ASC, id ASC`,
      [igUserId, limit],
    );
    return res.rows.map((r) => ({
      id: Number(r.id),
      igUserId: r.ig_user_id,
      direction: r.direction,
      metaMid: r.meta_mid ?? undefined,
      commentId: r.comment_id ?? undefined,
      stepName: r.step_name ?? undefined,
      campaignCode: r.campaign_code ?? undefined,
      bodyText: r.body_text,
      occurredAt: new Date(r.occurred_at),
    }));
  }

  async isBotMessageId(igUserId: string, metaMid: string): Promise<boolean> {
    if (!metaMid) return false;
    const res = await this.pool.query(
      `SELECT 1 FROM messages_ledger
         WHERE ig_user_id = $1 AND direction = 'OUTBOUND_BOT' AND meta_mid = $2
       UNION ALL
       SELECT 1 FROM send_intents
         WHERE ig_user_id = $1 AND meta_message_id = $2 AND status = 'SENT'
       LIMIT 1`,
      [igUserId, metaMid],
    );
    return (res.rowCount ?? 0) > 0;
  }

  async getSendReceipt(idempotencyKey: string): Promise<Pick<SendIntentRecord, 'status' | 'metaMessageId'> | undefined> {
    const { rows: [row] } = await this.pool.query(
      'SELECT status, meta_message_id FROM send_intents WHERE idempotency_key = $1',
      [idempotencyKey],
    );
    return row && { status: row.status, metaMessageId: row.meta_message_id ?? undefined };
  }

  async reopenFailedSendIntent(idempotencyKey: string, renderedText: string, channel?: SendChannel): Promise<boolean> {
    const res = await this.pool.query(
      `UPDATE send_intents
       SET status = 'RESERVED', rendered_text = $2, channel = COALESCE($3, channel), error_detail = NULL, completed_at = NULL
       WHERE idempotency_key = $1 AND status = 'FAILED'
       RETURNING id`,
      [idempotencyKey, renderedText, channel ?? null],
    );
    return (res.rowCount ?? 0) > 0;
  }

  async reserveSendIntent(
    intent: Omit<SendIntentRecord, 'id' | 'createdAt'>,
  ): Promise<{ reserved: boolean; existing?: SendIntentRecord }> {
    const res = await this.pool.query(
      `INSERT INTO send_intents (
         idempotency_key, ig_user_id, channel, step_name, campaign_code, offer_version,
         status, rendered_text, decision_source
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)
       ON CONFLICT (idempotency_key) DO NOTHING
       RETURNING id`,
      [
        intent.idempotencyKey,
        intent.igUserId,
        intent.channel,
        intent.stepName,
        intent.campaignCode,
        intent.offerVersion ?? null,
        intent.status,
        intent.renderedText,
        intent.decisionSource,
      ],
    );
    if ((res.rowCount ?? 0) > 0) {
      return { reserved: true };
    }
    const existingRes = await this.pool.query(
      `SELECT * FROM send_intents WHERE idempotency_key = $1`,
      [intent.idempotencyKey],
    );
    const r = existingRes.rows[0];
    return {
      reserved: false,
      existing: r
        ? {
            id: Number(r.id),
            idempotencyKey: r.idempotency_key,
            igUserId: r.ig_user_id,
            channel: r.channel,
            stepName: r.step_name,
            campaignCode: r.campaign_code,
            offerVersion: r.offer_version ?? undefined,
            status: r.status,
            metaMessageId: r.meta_message_id ?? undefined,
            renderedText: r.rendered_text,
            decisionSource: r.decision_source,
            blockReason: r.block_reason ?? undefined,
            errorDetail: r.error_detail ?? undefined,
            createdAt: new Date(r.created_at),
            completedAt: r.completed_at ? new Date(r.completed_at) : undefined,
          }
        : undefined,
    };
  }

  async completeSendIntent(
    idempotencyKey: string,
    status: SendIntentStatus,
    details?: { metaMessageId?: string; blockReason?: string; errorDetail?: string },
  ): Promise<void> {
    await this.pool.query(
      `UPDATE send_intents
       SET status = $2,
           meta_message_id = COALESCE($3, meta_message_id),
           block_reason = COALESCE($4, block_reason),
           error_detail = COALESCE($5, error_detail),
           completed_at = NOW()
       WHERE idempotency_key = $1`,
      [
        idempotencyKey,
        status,
        details?.metaMessageId ?? null,
        details?.blockReason ?? null,
        details?.errorDetail ?? null,
      ],
    );
  }

  async hasStepSentForCampaign(
    igUserId: string,
    campaignCode: string,
    stepName: string,
  ): Promise<boolean> {
    const res = await this.pool.query(
      `SELECT 1 FROM send_intents
       WHERE ig_user_id = $1 AND campaign_code = $2 AND step_name = $3
         AND status IN ('SENT', 'DRY_RUN')
       LIMIT 1`,
      [igUserId, campaignCode, stepName],
    );
    return (res.rowCount ?? 0) > 0;
  }

  async getOffer(offerCode: string): Promise<OfferConfig | null> {
    const res = await this.pool.query(`SELECT * FROM offers_config WHERE offer_code = $1`, [
      offerCode,
    ]);
    const r = res.rows[0];
    if (!r) return null;
    return {
      offerCode: r.offer_code,
      version: r.version,
      active: Boolean(r.active),
      boxes: Number(r.boxes),
      sachets: Number(r.sachets),
      listPriceBrl: Number(r.list_price_brl),
      priceBrl: Number(r.price_brl),
      couponCode: r.coupon_code,
      includesGlass: Boolean(r.includes_glass),
      freeShipping: Boolean(r.free_shipping),
      checkoutUrl: r.checkout_url,
      validUntilUtc: new Date(r.valid_until_utc),
      lastYampiVerifiedAt: r.last_yampi_verified_at
        ? new Date(r.last_yampi_verified_at)
        : undefined,
      lastYampiOk: Boolean(r.last_yampi_ok),
    };
  }

  async upsertOffer(offer: OfferConfig): Promise<void> {
    await this.pool.query(
      `INSERT INTO offers_config (
         offer_code, version, active, boxes, sachets, list_price_brl, price_brl,
         coupon_code, includes_glass, free_shipping, checkout_url, valid_until_utc,
         last_yampi_verified_at, last_yampi_ok, updated_at
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,NOW())
       ON CONFLICT (offer_code) DO UPDATE SET
         version = EXCLUDED.version,
         active = EXCLUDED.active,
         boxes = EXCLUDED.boxes,
         sachets = EXCLUDED.sachets,
         list_price_brl = EXCLUDED.list_price_brl,
         price_brl = EXCLUDED.price_brl,
         coupon_code = EXCLUDED.coupon_code,
         includes_glass = EXCLUDED.includes_glass,
         free_shipping = EXCLUDED.free_shipping,
         checkout_url = EXCLUDED.checkout_url,
         valid_until_utc = EXCLUDED.valid_until_utc,
         last_yampi_verified_at = EXCLUDED.last_yampi_verified_at,
         last_yampi_ok = EXCLUDED.last_yampi_ok,
         updated_at = NOW()`,
      [
        offer.offerCode,
        offer.version,
        offer.active,
        offer.boxes,
        offer.sachets,
        offer.listPriceBrl,
        offer.priceBrl,
        offer.couponCode,
        offer.includesGlass,
        offer.freeShipping,
        offer.checkoutUrl,
        offer.validUntilUtc,
        offer.lastYampiVerifiedAt ?? null,
        offer.lastYampiOk,
      ],
    );
  }

  async isConfirmedBuyer(igUserId: string, identityHashes: string[] = []): Promise<boolean> {
    const res = await this.pool.query(
      `SELECT 1 FROM yampi_buyers
       WHERE ig_user_id = $1 OR ($2::text[] IS NOT NULL AND identity_hash = ANY($2::text[]))
       LIMIT 1`,
      [igUserId, identityHashes.length > 0 ? identityHashes : null],
    );
    return (res.rowCount ?? 0) > 0;
  }

  // Só conciliar pedidos por identidade inequívoca. Ausência de vínculo não comprova ausência de compra.
  async linkedCheckoutOrders(id: string): Promise<string[] | undefined> {
    const {rows} = await this.pool.query<{ids: string[]}>(`
      WITH contact AS (SELECT min(contact_id) AS id FROM ops_contacts
        WHERE ig_user_id=$1 HAVING count(*)=1)
      SELECT ARRAY(SELECT o.yampi_order_id::text FROM ops_orders o WHERE o.contact_id=c.id) AS ids
      FROM contact c`, [id]);
    return rows[0]?.ids;
  }

  async live1212SharedPurchase(igUserId: string): Promise<boolean> {
    const { rows } = await this.pool.query<{ bought: boolean }>(
      `SELECT EXISTS (
         SELECT 1 FROM ops_contacts c JOIN ops_orders o USING (contact_id)
         WHERE c.ig_user_id = $1 AND (o.payment_status = 'paid' OR o.paid_at IS NOT NULL)
       ) AS bought`, [igUserId],
    );
    return rows[0].bought;
  }

  async live1212RawHistoryConflict(accountId: string, igUserId: string, acceptMid: string, inviteMid: string,
    at: Date, acknowledgmentMids: string[] = []): Promise<boolean> {
    const { rows } = await this.pool.query<{ conflict: boolean }>(
      `SELECT EXISTS (
         SELECT 1 FROM events_raw e WHERE e.ig_account_id = $1 AND e.ig_user_id = $2
           AND e.event_type IN ('dm_inbound', 'dm_echo', 'story_mention', 'story_reply', 'reel_share')
           AND e.meta_mid IS NOT NULL AND e.occurred_at >= $5::timestamptz
           AND ((e.meta_mid <> $3 AND e.meta_mid <> $4 AND e.meta_mid <> ALL($6::text[])) OR
             (e.meta_mid = $3 AND e.payload_json #>> '{message,reply_to,mid}' <> $4) OR
             (e.meta_mid = ANY($6::text[]) AND e.payload_json #>> '{message,reply_to,mid}' NOT IN ($3, $4)))
       ) AS conflict`, [accountId, igUserId, acceptMid, inviteMid, at, acknowledgmentMids],
    );
    return rows[0].conflict;
  }

  async upsertBuyer(buyer: {
    yampiOrderId: string;
    igUserId?: string;
    identityHash: string;
    paidAt: Date;
    boxesCount: number;
  }): Promise<void> {
    await this.pool.query(
      `INSERT INTO yampi_buyers (yampi_order_id, ig_user_id, identity_hash, paid_at, boxes_count, synced_at)
       VALUES ($1,$2,$3,$4,$5,NOW())
       ON CONFLICT (yampi_order_id) DO UPDATE SET
         ig_user_id = COALESCE(EXCLUDED.ig_user_id, yampi_buyers.ig_user_id),
         synced_at = NOW()`,
      [
        buyer.yampiOrderId,
        buyer.igUserId ?? null,
        buyer.identityHash,
        buyer.paidAt,
        buyer.boxesCount,
      ],
    );
  }

  async getFollowupUsage(igUserId:string,since:Date,stepName:string) {
    const {rows:[usage]}=await this.pool.query<{total:number;stage:number}>(`SELECT count(*)::int total,
      count(*) FILTER(WHERE step_name=$3)::int stage FROM send_intents
      WHERE ig_user_id=$1 AND status IN ('SENT','UNCERTAIN','RESERVED')
        AND COALESCE(completed_at,created_at)>=$2 AND step_name LIKE 'FOLLOWUP_%'`,[igUserId,since,stepName]);
    return usage;
  }

  async learningDigest(from:Date,to:Date) {
    const [funnel,touches,samples,origins]=await Promise.all([
      this.pool.query(`WITH accepted AS (
        SELECT ig_user_id,step_name,completed_at FROM send_intents
        WHERE status='SENT' AND completed_at >= $1 AND completed_at < $2
          AND step_name IN ('INVITE','REEL_INVITE','OFFER','LINK','B2C_STORE_LINK')
      ), cohort AS (
        SELECT ig_user_id,min(completed_at) FILTER(WHERE step_name IN ('INVITE','REEL_INVITE')) invite,
          min(completed_at) FILTER(WHERE step_name='B2C_STORE_LINK') store FROM accepted GROUP BY ig_user_id
      ), offers AS (
        SELECT c.*, (SELECT min(completed_at) FROM accepted a WHERE a.ig_user_id=c.ig_user_id
          AND step_name='OFFER' AND completed_at>c.invite) offer FROM cohort c
      ), links AS (
        SELECT o.*, (SELECT min(completed_at) FROM accepted a WHERE a.ig_user_id=o.ig_user_id
          AND step_name='LINK' AND completed_at>o.offer) link FROM offers o
      ) SELECT count(invite)::int invites,count(offer)::int offers,count(link)::int links,count(store)::int "b2cStore",
        count(*) FILTER(WHERE EXISTS(SELECT 1 FROM yampi_buyers b WHERE b.ig_user_id=links.ig_user_id AND b.paid_at>link AND b.paid_at<$2))::int bought
      FROM links`,[from,to]),
      this.pool.query(`SELECT s.step_name step, COALESCE(substring(s.idempotency_key from ':([123])$'),'1') slot,
        COUNT(*)::int sent,COUNT(*) FILTER (WHERE next.direction='INBOUND')::int recovered
        FROM send_intents s LEFT JOIN LATERAL (
          SELECT direction FROM messages_ledger m WHERE m.ig_user_id=s.ig_user_id AND m.occurred_at>s.completed_at
            AND m.occurred_at<LEAST($2,s.completed_at+INTERVAL '24 hours') AND direction<>'OUTBOUND_PUBLIC_REPLY'
          ORDER BY occurred_at,id LIMIT 1
        ) next ON true WHERE s.status='SENT' AND s.step_name LIKE 'FOLLOWUP_%'
        AND s.completed_at >= $1 AND s.completed_at < $2
        GROUP BY 1,2 ORDER BY 1,2`,[from,to]),
      this.pool.query<{text_body:string}>(`SELECT e.text_body FROM events_raw e JOIN conversations c USING(ig_user_id)
        WHERE e.event_type='dm_inbound' AND e.occurred_at >= $1 AND e.occurred_at < $2 AND NOT e.is_echo
          AND e.text_body IS NOT NULL AND (e.outcome_action='HANDOFF_HUMAN' OR e.outcome_status='HELD'
            OR (e.outcome_reason='no_action_needed' AND c.stage IN ('WAIT_INTEREST','OFFER_SENT','LINK_SENT'))
            OR (c.stage='OFFER_SENT' AND e.occurred_at=c.last_inbound_at))
        ORDER BY e.occurred_at DESC LIMIT 10000`,[from,to]),
      this.pool.query(`WITH clicks AS (
        SELECT ig_user_id, min(completed_at) AS first_link
        FROM send_intents WHERE status='SENT' AND meta_message_id IS NOT NULL
          AND completed_at >= $1 AND completed_at < $2
          AND step_name IN ('LINK','DOWNSELL_LINK','B2C_STORE_LINK')
        GROUP BY ig_user_id
      ) SELECT coalesce(c.entry_source,'unknown') AS source, count(*)::int leads_with_link,
          sum((SELECT count(*) FROM yampi_buyers b WHERE b.ig_user_id=k.ig_user_id
            AND b.paid_at>=k.first_link AND b.paid_at<$2))::int AS paid_orders
        FROM clicks k JOIN conversations c USING (ig_user_id) GROUP BY 1 ORDER BY 1`,[from,to]),
    ]);
    const totals=funnel.rows[0];
    return {from:from.toISOString(),to:to.toISOString(),funnel:totals,followups:touches.rows,ordersByConversationSource:origins.rows,
      rates:{inviteToOffer:totals.invites ? totals.offers/totals.invites : 0,
        offerToLink:totals.offers ? totals.links/totals.offers : 0,
        linkToBought:totals.links ? totals.bought/totals.links : 0},
      patterns:countLearningPatterns(samples.rows.map(row=>row.text_body))};
  }

  async scheduleFollowup(followup: ScheduledFollowup): Promise<void> {
    await this.pool.query(
      `INSERT INTO followups_scheduled (ig_user_id,stage,scheduled_for,status,slot,anchor_mid,inbound_at,campaign_code)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
       ON CONFLICT (ig_user_id,stage,slot) DO UPDATE SET
         scheduled_for=CASE WHEN followups_scheduled.anchor_mid IS NOT DISTINCT FROM EXCLUDED.anchor_mid
           THEN LEAST(followups_scheduled.scheduled_for,EXCLUDED.scheduled_for) ELSE EXCLUDED.scheduled_for END,
         status='PENDING',cancel_reason=NULL,anchor_mid=EXCLUDED.anchor_mid,inbound_at=EXCLUDED.inbound_at,
         campaign_code=EXCLUDED.campaign_code,updated_at=NOW()
       WHERE (followups_scheduled.anchor_mid IS NOT DISTINCT FROM EXCLUDED.anchor_mid
           AND followups_scheduled.status='PENDING')
         OR (EXCLUDED.anchor_mid IS NOT NULL AND (followups_scheduled.inbound_at IS NULL
           OR EXCLUDED.inbound_at > followups_scheduled.inbound_at))`,
      [followup.igUserId,followup.stage,followup.scheduledFor,followup.status,followup.slot ?? 1,
        followup.anchorMid ?? null,followup.inboundAt ?? null,followup.campaignCode ?? null],
    );
  }

  async cancelPendingFollowups(igUserId: string, reason: string): Promise<void> {
    await this.pool.query(
      `UPDATE followups_scheduled
       SET status = 'CANCELLED', cancel_reason = $2, updated_at = NOW()
       WHERE ig_user_id = $1 AND status = 'PENDING'`,
      [igUserId, reason],
    );
  }

  async getDueFollowups(now: Date, limit = 20): Promise<ScheduledFollowup[]> {
    const res = await this.pool.query(
      `SELECT ig_user_id, stage, scheduled_for, status, cancel_reason,slot,anchor_mid,inbound_at,campaign_code
       FROM followups_scheduled
       WHERE status = 'PENDING' AND scheduled_for <= $1
       ORDER BY scheduled_for ASC
       LIMIT $2`,
      [now, limit],
    );
    return res.rows.map((r) => ({
      igUserId: r.ig_user_id,
      stage: r.stage,
      scheduledFor: new Date(r.scheduled_for),
      status: r.status,
      cancelReason: r.cancel_reason ?? undefined,slot:r.slot,
      anchorMid:r.anchor_mid ?? undefined,inboundAt:r.inbound_at ? new Date(r.inbound_at) : undefined,
      campaignCode:r.campaign_code ?? undefined,
    }));
  }

  async markFollowupStatus(
    igUserId: string,
    stage: ScheduledFollowup['stage'],
    status: 'SENT' | 'CANCELLED' | 'HELD',
    reason?: string,
    slot?: 1 | 2 | 3,
    anchorMid?: string,
  ): Promise<void> {
    await this.pool.query(
      `UPDATE followups_scheduled
       SET status = $3, cancel_reason = COALESCE($4, cancel_reason), updated_at = NOW()
       WHERE ig_user_id=$1 AND stage=$2 AND slot=$5 AND ($6::text IS NULL OR anchor_mid=$6)`,
      [igUserId,stage,status,reason ?? null,slot ?? 1,anchorMid ?? null],
    );
  }

  async backfillEligibleFollowups(
    now: Date,
    dryRun: boolean,
  ): Promise<{ offerEligible: number; inviteEligible: number; checkoutEligible?: number; unheldCheckout?: number; scheduled: number }> {
    return this.huntEligibleFollowups(now, dryRun, 100);
  }

  async huntEligibleFollowups(
    now: Date,
    dryRun: boolean,
    limit = 60,
  ): Promise<FollowupHuntResult> {
    let unheldCheckout = 0;
    if (!dryRun) {
      const unheld = await this.pool.query(
        `UPDATE followups_scheduled
         SET status = 'PENDING', cancel_reason = NULL, scheduled_for = $1, updated_at = NOW()
         WHERE stage = 'CHECKOUT'
           AND status = 'HELD'
           AND cancel_reason = 'buyer_identity_unverified'
           AND inbound_at IS NOT NULL
           AND inbound_at >= ($1::timestamptz - INTERVAL '23 hours 30 minutes')`,
        [now],
      );
      unheldCheckout = unheld.rowCount ?? 0;
    } else {
      const cnt = await this.pool.query(
        `SELECT COUNT(*)::int AS cnt FROM followups_scheduled
         WHERE stage = 'CHECKOUT'
           AND status = 'HELD'
           AND cancel_reason = 'buyer_identity_unverified'
           AND inbound_at IS NOT NULL
           AND inbound_at >= ($1::timestamptz - INTERVAL '23 hours 30 minutes')`,
        [now],
      );
      unheldCheckout = cnt.rows[0]?.cnt ?? 0;
    }

    const res = await this.pool.query<{
      ig_user_id: string;
      stage: string;
      active_campaign: string;
      last_inbound_at: Date;
    }>(
      `SELECT c.ig_user_id, c.stage, c.active_campaign, c.last_inbound_at
       FROM conversations c
       WHERE c.stage IN ('LINK_SENT', 'DOWNSELL_LINK_SENT', 'OFFER_SENT', 'DOWNSELL_OFFERED', 'WAIT_INTEREST', 'INVITED')
         AND c.opt_out = FALSE
         AND c.is_buyer = FALSE
         AND c.is_existing_creator = FALSE
         AND c.hold_reason IS NULL
         AND (c.human_paused_until IS NULL OR c.human_paused_until <= $1)
         AND c.last_inbound_at IS NOT NULL
         AND c.last_inbound_at >= ($1::timestamptz - INTERVAL '23 hours 30 minutes')
         AND COALESCE(c.last_outbound_at, c.updated_at) <= ($1::timestamptz - INTERVAL '30 minutes')
         AND NOT EXISTS (
           SELECT 1 FROM followups_scheduled f
           WHERE f.ig_user_id = c.ig_user_id
             AND f.status = 'PENDING'
             AND f.stage = CASE
               WHEN c.stage IN ('LINK_SENT', 'DOWNSELL_LINK_SENT') THEN 'CHECKOUT'
               WHEN c.stage IN ('OFFER_SENT', 'DOWNSELL_OFFERED') THEN 'OFFER'
               ELSE 'INVITE'
             END
         )
       ORDER BY
         CASE
           WHEN c.stage IN ('LINK_SENT', 'DOWNSELL_LINK_SENT') THEN 1
           WHEN c.stage IN ('OFFER_SENT', 'DOWNSELL_OFFERED') THEN 2
           ELSE 3
         END ASC,
         COALESCE(c.last_outbound_at, c.updated_at) ASC
       LIMIT $2`,
      [now, Math.min(200, Math.max(limit * 2, 60))],
    );

    const anchorSteps: Record<'CHECKOUT' | 'OFFER' | 'INVITE', readonly string[]> = {
      CHECKOUT: ['LINK', 'DOWNSELL_LINK', 'B2C_STORE_LINK', 'BRINDE_OFFER', 'YEAR_END_FOLLOWUP_LINK'],
      OFFER: ['OFFER', 'DOWNSELL', 'YEAR_END_FOLLOWUP_OFFER', 'REEL_OFFER_PROMPT', 'OFFER_LINK_PROMPT'],
      INVITE: ['INVITE', 'REEL_INVITE', 'GARRAFA_FOLLOWUP_HOOK', 'B2C_OPTIONS'],
    };
    const b2cOrganicInviteSteps = new Set(['FAQ_PRODUCT', 'FAQ_EXPLORE', 'FAQ_SHIPPING', 'AI_REPLY']);
    const slotWaitMin: Record<'CHECKOUT' | 'OFFER' | 'INVITE', readonly [number, number, number]> = {
      CHECKOUT: [30, 180, 480],
      OFFER: [40, 210, 540],
      INVITE: [45, 240, 600],
    };

    let checkoutEligible = 0;
    let offerEligible = 0;
    let inviteEligible = 0;
    let scheduled = 0;

    for (const row of res.rows) {
      if (scheduled >= limit) break;
      const fuStage: 'CHECKOUT' | 'OFFER' | 'INVITE' =
        row.stage === 'LINK_SENT' || row.stage === 'DOWNSELL_LINK_SENT'
          ? 'CHECKOUT'
          : row.stage === 'OFFER_SENT' || row.stage === 'DOWNSELL_OFFERED'
            ? 'OFFER'
            : 'INVITE';

      const inboundAt = new Date(row.last_inbound_at);
      const ledger = (await this.getRecentLedger(row.ig_user_id, 40)).filter(
        (m) => m.direction !== 'OUTBOUND_PUBLIC_REPLY',
      );
      const anchor = [...ledger]
        .reverse()
        .find(
          (m) =>
            m.direction === 'OUTBOUND_BOT' &&
            Boolean(m.metaMid) &&
            m.campaignCode === row.active_campaign &&
            m.occurredAt.getTime() >= inboundAt.getTime() &&
            (anchorSteps[fuStage].includes(m.stepName ?? '') ||
              (fuStage === 'INVITE' &&
                row.active_campaign === 'B2C_LOJA' &&
                (b2cOrganicInviteSteps.has(m.stepName ?? '') || Boolean(m.stepName?.startsWith('FAQ_LABEL_'))))),
        );
      if (!anchor?.metaMid) continue;

      const afterAnchor = ledger.slice(ledger.indexOf(anchor) + 1);
      if (
        afterAnchor.some(
          (m) =>
            m.direction !== 'OUTBOUND_BOT' ||
            (!m.stepName?.startsWith('FOLLOWUP_') && m.stepName !== 'POST_LINK_NOTE'),
        )
      ) {
        continue;
      }

      const stageSentCount = afterAnchor.filter((m) => m.stepName === `FOLLOWUP_${fuStage}`).length;
      if (stageSentCount >= 3) continue;
      const total24hFollowups = ledger.filter(
        (m) =>
          m.direction === 'OUTBOUND_BOT' &&
          Boolean(m.metaMid) &&
          m.occurredAt.getTime() >= now.getTime() - 24 * 60 * 60_000 &&
          m.stepName?.startsWith('FOLLOWUP_'),
      ).length;
      if (total24hFollowups >= 6) continue;

      const nextSlot = (stageSentCount + 1) as 1 | 2 | 3;
      const lastTouchAt = (afterAnchor.at(-1) ?? anchor).occurredAt;
      const minWaitMs = slotWaitMin[fuStage][nextSlot - 1] * 60_000;
      if (now.getTime() - lastTouchAt.getTime() < minWaitMs) continue;

      const alreadySentSlot = await this.pool.query(
        `SELECT 1 FROM followups_scheduled
         WHERE ig_user_id = $1 AND stage = $2 AND slot = $3 AND anchor_mid = $4 AND status = 'SENT'
         LIMIT 1`,
        [row.ig_user_id, fuStage, nextSlot, anchor.metaMid],
      );
      if ((alreadySentSlot.rowCount ?? 0) > 0) continue;

      if (fuStage === 'CHECKOUT') checkoutEligible += 1;
      else if (fuStage === 'OFFER') offerEligible += 1;
      else inviteEligible += 1;

      if (!dryRun) {
        const scheduledFor = new Date(now.getTime() + scheduled * 8_000);
        await this.pool.query(
          `INSERT INTO followups_scheduled (ig_user_id,stage,scheduled_for,status,slot,anchor_mid,inbound_at,campaign_code)
           VALUES ($1,$2,$3,'PENDING',$4,$5,$6,$7)
           ON CONFLICT (ig_user_id,stage,slot) DO UPDATE SET
             scheduled_for = EXCLUDED.scheduled_for,
             status = 'PENDING',
             cancel_reason = NULL,
             anchor_mid = EXCLUDED.anchor_mid,
             inbound_at = EXCLUDED.inbound_at,
             campaign_code = EXCLUDED.campaign_code,
             updated_at = NOW()
           WHERE followups_scheduled.status <> 'SENT'
              OR followups_scheduled.anchor_mid IS DISTINCT FROM EXCLUDED.anchor_mid`,
          [row.ig_user_id, fuStage, scheduledFor, nextSlot, anchor.metaMid, inboundAt, row.active_campaign],
        );
        scheduled += 1;
      }
    }

    return { checkoutEligible, offerEligible, inviteEligible, unheldCheckout, scheduled };
  }

  async getAiBudgetUsage(monthBrt: string): Promise<{ spentBrl: number; callsCount: number }> {
    const res = await this.pool.query(
      `SELECT spent_brl, calls_count FROM ai_budget_usage WHERE month_brt = $1`,
      [monthBrt],
    );
    const r = res.rows[0];
    return {
      spentBrl: r ? Number(r.spent_brl) : 0,
      callsCount: r ? Number(r.calls_count) : 0,
    };
  }

  async addAiBudgetUsage(monthBrt: string, costBrl: number): Promise<void> {
    await this.pool.query(
      `INSERT INTO ai_budget_usage (month_brt, spent_brl, calls_count, updated_at)
       VALUES ($1, $2, 1, NOW())
       ON CONFLICT (month_brt) DO UPDATE SET
         spent_brl = ai_budget_usage.spent_brl + EXCLUDED.spent_brl,
         calls_count = ai_budget_usage.calls_count + 1,
         updated_at = NOW()`,
      [monthBrt, costBrl],
    );
  }

  async getDashboardMetrics(): Promise<DashboardMetricsSnapshot> {
    const stageRes = await this.pool.query(
      `SELECT stage, COUNT(*)::int AS cnt FROM conversations GROUP BY stage`,
    );
    const byStage: Record<string, number> = {};
    let conversationsTotal = 0;
    for (const r of stageRes.rows) {
      byStage[r.stage] = r.cnt;
      conversationsTotal += r.cnt;
    }

    const heldRes = await this.pool.query(
      `SELECT COUNT(*)::int AS cnt FROM conversations WHERE hold_reason IS NOT NULL`,
    );
    const intentsRes = await this.pool.query(
      `SELECT
         COUNT(*) FILTER (WHERE status = 'UNCERTAIN')::int AS uncertain,
         COUNT(*) FILTER (WHERE status = 'SENT' AND created_at >= NOW() - INTERVAL '24 hours')::int AS sent24,
         COUNT(*) FILTER (WHERE status = 'DRY_RUN' AND created_at >= NOW() - INTERVAL '24 hours')::int AS dry24,
         COUNT(*) FILTER (WHERE status = 'BLOCKED' AND created_at >= NOW() - INTERVAL '24 hours')::int AS blocked24
       FROM send_intents`,
    );
    const monthBrt = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' }).slice(0, 7);
    const budget = await this.getAiBudgetUsage(monthBrt);

    return {
      conversationsTotal,
      byStage,
      heldCount: heldRes.rows[0]?.cnt ?? 0,
      uncertainIntents: intentsRes.rows[0]?.uncertain ?? 0,
      sentIntentsLast24h: intentsRes.rows[0]?.sent24 ?? 0,
      dryRunIntentsLast24h: intentsRes.rows[0]?.dry24 ?? 0,
      blockedIntentsLast24h: intentsRes.rows[0]?.blocked24 ?? 0,
      aiSpentBrlCurrentMonth: budget.spentBrl,
    };
  }

  async getDiagnosticsSummary(hours = 24): Promise<DiagnosticsSummary> {
    const [outcomeRes, failedRes, urgentRes, pausedRes, orphanRes] = await Promise.all([
      this.pool.query(
        `SELECT COALESCE(outcome_status, processing_status) AS outcome_status,
                COALESCE(outcome_reason, 'unspecified') AS outcome_reason,
                COUNT(*)::int AS cnt
         FROM events_raw
         WHERE received_at >= NOW() - ($1::int * INTERVAL '1 hour')
           AND event_type IN ('dm_inbound', 'story_reply', 'reel_share')
           AND COALESCE(outcome_status, processing_status) IN ('IGNORED', 'HELD', 'FAILED')
         GROUP BY 1, 2`,
        [hours],
      ),
      this.pool.query(
        `SELECT COUNT(*)::int AS cnt
         FROM send_intents
         WHERE status = 'FAILED' AND created_at >= NOW() - ($1::int * INTERVAL '1 hour')`,
        [hours],
      ),
      this.pool.query(
        `SELECT COUNT(*)::int AS cnt
         FROM conversations
         WHERE updated_at >= NOW() - ($1::int * INTERVAL '1 hour')
           AND hold_reason IS NOT NULL
           AND (
             hold_reason IN ('health_sensitive', 'complaint', 'gift_receipt_review', 'explicit_one_box_manual', 'media_attachment_in_checkout_stage')
             OR hold_reason ~* '(SAUDE|HEALTH|MENOR_DE_IDADE|RECLAMACAO|SUPORTE_PEDIDO|SENSITIVE_REVIEW)'
           )`,
        [hours],
      ),
      this.pool.query(
        `SELECT COUNT(*)::int AS cnt
         FROM conversations
         WHERE human_paused_until IS NOT NULL
           AND human_paused_until <= NOW()
           AND human_paused_until >= NOW() - ($1::int * INTERVAL '1 hour')
           AND last_inbound_at IS NOT NULL
           AND last_inbound_at >= NOW() - INTERVAL '24 hours'
           AND (last_outbound_at IS NULL OR last_inbound_at > last_outbound_at)
           AND opt_out = FALSE
           AND is_buyer = FALSE
           AND stage NOT IN ('STOPPED', 'BOUGHT')`,
        [hours],
      ),
      this.pool.query(
        `SELECT COUNT(*)::int AS cnt
         FROM events_raw
         WHERE processing_status = 'QUEUED'
           AND received_at <= NOW() - INTERVAL '2 minutes'
           AND received_at >= NOW() - ($1::int * INTERVAL '1 hour')`,
        [hours],
      ),
    ]);

    const byOutcome = outcomeRes.rows.map((r) => ({
      outcomeStatus: String(r.outcome_status),
      outcomeReason: String(r.outcome_reason),
      count: Number(r.cnt),
    }));
    const aiErrorsLast24h = byOutcome
      .filter((r) => r.outcomeReason.includes('ai_error'))
      .reduce((acc, r) => acc + r.count, 0);

    return {
      hours,
      ...summarizeDiagnosticOutcomes(byOutcome),
      aiErrorsLast24h,
      failedIntentsLast24h: failedRes.rows[0]?.cnt ?? 0,
      urgentHeldLast24h: urgentRes.rows[0]?.cnt ?? 0,
      expiredHumanPausesPending: pausedRes.rows[0]?.cnt ?? 0,
      orphanQueuedEvents: orphanRes.rows[0]?.cnt ?? 0,
    };
  }

  async getExpiredHumanPausesToResume(now: Date, limit = 10): Promise<ConversationRecord[]> {
    const res = await this.pool.query(
      `SELECT *
       FROM conversations
       WHERE human_paused_until IS NOT NULL
         AND human_paused_until <= $1
         AND last_inbound_at IS NOT NULL
         AND last_inbound_at >= ($1::timestamptz - INTERVAL '23 hours 50 minutes')
         AND (last_outbound_at IS NULL OR last_inbound_at > last_outbound_at)
         AND opt_out = FALSE
         AND is_buyer = FALSE
         AND is_existing_creator = FALSE
         AND hold_reason IS NULL
         AND stage NOT IN ('STOPPED', 'BOUGHT', 'HUMAN_PAUSED')
       ORDER BY human_paused_until ASC
       LIMIT $2`,
      [now, limit],
    );
    return res.rows.map((r) => ({
      igUserId: r.ig_user_id,
      conversationId: r.conversation_id ?? undefined,
      username: r.username ?? undefined,
      stage: r.stage,
      activeCampaign: r.active_campaign,
      entrySource: r.entry_source ?? undefined,
      lastInboundAt: r.last_inbound_at ? new Date(r.last_inbound_at) : undefined,
      lastOutboundAt: r.last_outbound_at ? new Date(r.last_outbound_at) : undefined,
      lastHumanOutboundAt: r.last_human_outbound_at ? new Date(r.last_human_outbound_at) : undefined,
      lastReadMid: r.last_read_mid ?? undefined,
      lastReadAt: r.last_read_at ? new Date(r.last_read_at) : undefined,
      humanPausedUntil: r.human_paused_until ? new Date(r.human_paused_until) : undefined,
      holdReason: r.hold_reason ?? undefined,
      isBuyer: Boolean(r.is_buyer),
      isExistingCreator: Boolean(r.is_existing_creator),
      optOut: Boolean(r.opt_out),
      reentryCampaigns: Array.isArray(r.reentry_campaigns) ? r.reentry_campaigns : [],
      metadata: r.metadata ?? {},
      createdAt: new Date(r.created_at),
      updatedAt: new Date(r.updated_at),
    }));
  }

  async releaseHold(igUserId: string): Promise<{ ok: boolean; reason?: string; restoredStage?: string }> {
    const conv = await this.getConversation(igUserId);
    if (!conv) return { ok: false, reason: 'conversation_not_found' };
    if (conv.optOut || conv.stage === 'STOPPED') return { ok: false, reason: 'opt_out_protected' };
    if (conv.isBuyer || conv.stage === 'BOUGHT') return { ok: false, reason: 'buyer_protected' };
    if (conv.holdReason === 'uncertain_send') return { ok: false, reason: 'uncertain_send_protected' };
    const previous = typeof conv.metadata.stageBeforeHold === 'string'
      ? (conv.metadata.stageBeforeHold as ConversationRecord['stage'])
      : 'NEW';
    conv.stage = conv.stage === 'HUMAN_PAUSED' ? previous : conv.stage;
    conv.holdReason = undefined;
    conv.humanPausedUntil = undefined;
    conv.metadata = { ...conv.metadata, releasedAt: new Date().toISOString() };
    await this.upsertConversation(conv);
    return { ok: true, restoredStage: conv.stage };
  }

  async getHeldCases(limit = 50) {
    const res = await this.pool.query(
      `SELECT ig_user_id, stage, hold_reason, updated_at
       FROM conversations
       WHERE hold_reason IS NOT NULL OR stage = 'HUMAN_PAUSED'
       ORDER BY updated_at DESC
       LIMIT $1`,
      [limit],
    );
    return res.rows.map((r) => ({
      igUserId: r.ig_user_id,
      stage: r.stage,
      holdReason: r.hold_reason ?? undefined,
      updatedAt: new Date(r.updated_at),
    }));
  }

  async getRecentIntents(limit = 50): Promise<SendIntentRecord[]> {
    const res = await this.pool.query(
      `SELECT * FROM send_intents ORDER BY created_at DESC LIMIT $1`,
      [limit],
    );
    return res.rows.map((r) => ({
      id: Number(r.id),
      idempotencyKey: r.idempotency_key,
      igUserId: r.ig_user_id,
      channel: r.channel,
      stepName: r.step_name,
      campaignCode: r.campaign_code,
      offerVersion: r.offer_version ?? undefined,
      status: r.status,
      metaMessageId: r.meta_message_id ?? undefined,
      renderedText: r.rendered_text,
      decisionSource: r.decision_source,
      blockReason: r.block_reason ?? undefined,
      errorDetail: r.error_detail ?? undefined,
      createdAt: new Date(r.created_at),
      completedAt: r.completed_at ? new Date(r.completed_at) : undefined,
    }));
  }

  async listActiveLearnedSkills(channel: 'instagram' = 'instagram'): Promise<LearnedSkillSummary[]> {
    const nowMs = Date.now();
    if (this.learnedSkillsCache && this.learnedSkillsCache.expiresAt > nowMs) {
      return this.learnedSkillsCache.items;
    }
    try {
      const res = await this.pool.query<{
        short_code: string;
        category: string;
        title: string;
        rule_text: string;
      }>(
        `SELECT short_code, category, title, rule_text
         FROM ops_learned_skills
         WHERE active = TRUE AND channel IN ($1, 'both')
         ORDER BY skill_id DESC
         LIMIT 40`,
        [channel],
      );
      const items = res.rows.map((r) => ({
        shortCode: String(r.short_code),
        category: String(r.category || 'operacao'),
        title: String(r.title || ''),
        ruleText: String(r.rule_text || ''),
      }));
      this.learnedSkillsCache = { expiresAt: nowMs + 60_000, items };
      return items;
    } catch {
      return this.learnedSkillsCache?.items ?? [];
    }
  }
}
