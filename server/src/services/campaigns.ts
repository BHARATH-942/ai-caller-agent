import { z } from 'zod';
import { q, q1 } from '../db/index.js';
import { config } from '../config.js';
import { AppError, badRequest, conflict, notFound, forbidden } from '../lib/errors.js';
import { validateRecipients } from '../lib/phone.js';
import { campaignSettingsSchema, canDo, launchProblems, type CampaignAction } from '../lib/rules.js';
import { isOwnMediaUrl, saveMedia, absoluteMediaUrl } from '../lib/media.js';
import { getProvider } from '../providers/telephony/index.js';
import { buildSpokenText, getTts } from '../providers/tts/index.js';
import { applyToLog, refreshCampaign, safeSettings } from './callEvents.js';

const clean = (s: string) => s.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F<>]/g, '').trim();
const text = (max: number) => z.string().max(max).transform(clean);

export const campaignInput = z.object({
  name: text(120).pipe(z.string().min(2, 'Name is required')),
  description: text(500).nullish(),
  category: z.enum(['Event', 'Party', 'College', 'Reminder', 'Other']).default('Event'),
  messageText: text(1000).nullish(),
  audioUrl: z.string().max(300).nullish(),
  audioSource: z.enum(['tts', 'upload']).default('tts'),
  voice: z.string().max(40).nullish(),
  language: z.string().max(10).default('en'),
  settings: z.record(z.string(), z.unknown()).default({}),
  scheduledAt: z.string().datetime({ offset: true }).nullish(),
  recipients: z.array(z.object({ phone: z.string().max(40), name: text(120).optional() })).max(5000).default([]),
});
export type CampaignInput = z.infer<typeof campaignInput>;

export async function loadCampaign(userId: string, id: string) {
  const c = await q1('select * from campaigns where id = $1 and user_id = $2', [id, userId]);
  if (!c) throw notFound('Campaign not found');
  return c;
}
const assertAction = (c: any, a: CampaignAction) => {
  if (!canDo(c.status, a)) throw conflict(`Cannot ${a} a campaign that is ${c.status}.`);
};

/** Replace a draft's recipients. Drops invalid, duplicate and opted-out numbers. */
async function setRecipients(userId: string, campaignId: string, items: { phone: string; name?: string }[]) {
  const parsed = validateRecipients(items);
  const phones = parsed.valid.map((v) => v.phone);
  const blocked = new Set((await q<{ phone: string }>(
    `select phone from opt_outs where user_id = $1 and phone = any($2::text[])
     union select phone from contacts where user_id = $1 and consent_status = 'opted_out' and phone = any($2::text[])`, [userId, phones])).map((r) => r.phone));
  const contacts = new Map((await q<{ id: string; phone: string }>('select id, phone from contacts where user_id = $1 and phone = any($2::text[])', [userId, phones])).map((r) => [r.phone, r.id]));
  const ok = parsed.valid.filter((v) => !blocked.has(v.phone));
  await q('delete from campaign_recipients where campaign_id = $1', [campaignId]);
  if (ok.length) {
    await q(
      `insert into campaign_recipients (campaign_id, contact_id, name, phone)
       select $1, x.cid, x.nm, x.ph from unnest($2::uuid[], $3::text[], $4::text[]) as x(cid, nm, ph)`,
      [campaignId, ok.map((v) => contacts.get(v.phone) ?? null), ok.map((v) => v.name ?? null), ok.map((v) => v.phone)]);
  }
  await refreshCampaign(campaignId);
  return { valid: ok.length, invalid: parsed.invalid, duplicates: parsed.duplicates, optedOut: parsed.valid.length - ok.length };
}

function normaliseSettings(raw: Record<string, unknown>) {
  const r = campaignSettingsSchema.safeParse(raw);
  if (!r.success) throw new AppError(400, 'validation_error', 'Invalid call settings', r.error.issues.map((i) => ({ path: 'settings.' + i.path.join('.'), message: i.message })));
  return r.data;
}
function checkAudio(userId: string, audioUrl?: string | null) {
  if (audioUrl && !isOwnMediaUrl(audioUrl, userId)) throw badRequest('audioUrl must be a file you uploaded');
}

export async function createCampaign(userId: string, input: CampaignInput) {
  checkAudio(userId, input.audioUrl);
  const settings = normaliseSettings(input.settings);
  const c = await q1(
    `insert into campaigns (user_id, name, description, category, message_text, audio_url, audio_source, voice, language, settings, scheduled_at)
     values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) returning *`,
    [userId, input.name, input.description ?? null, input.category, input.messageText ?? null, input.audioUrl ?? null, input.audioSource, input.voice ?? null, input.language, JSON.stringify(settings), input.scheduledAt ?? null]);
  const summary = await setRecipients(userId, c.id, input.recipients);
  return { campaign: await loadCampaign(userId, c.id), recipientSummary: summary };
}

export async function updateCampaign(userId: string, id: string, input: CampaignInput) {
  const c = await loadCampaign(userId, id);
  assertAction(c, 'edit');
  checkAudio(userId, input.audioUrl);
  const settings = normaliseSettings(input.settings);
  await q(
    `update campaigns set name=$3, description=$4, category=$5, message_text=$6, audio_url=$7, audio_source=$8, voice=$9, language=$10, settings=$11, scheduled_at=$12, updated_at=now()
     where id=$1 and user_id=$2`,
    [id, userId, input.name, input.description ?? null, input.category, input.messageText ?? null, input.audioUrl ?? null, input.audioSource, input.voice ?? null, input.language, JSON.stringify(settings), input.scheduledAt ?? null]);
  const summary = await setRecipients(userId, id, input.recipients);
  return { campaign: await loadCampaign(userId, id), recipientSummary: summary };
}

export async function deleteCampaign(userId: string, id: string) {
  const c = await loadCampaign(userId, id);
  assertAction(c, 'delete');
  await q('delete from campaigns where id = $1 and user_id = $2', [id, userId]);
}

export async function duplicateCampaign(userId: string, id: string) {
  const c = await loadCampaign(userId, id);
  const recips = await q<{ phone: string; name: string | null }>('select phone, name from campaign_recipients where campaign_id = $1', [id]);
  const copy = await q1(
    `insert into campaigns (user_id, name, description, category, message_text, audio_url, audio_source, voice, language, settings)
     values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) returning *`,
    [userId, `${c.name} (copy)`.slice(0, 120), c.description, c.category, c.message_text, c.audio_url, c.audio_source, c.voice, c.language, JSON.stringify(c.settings)]);
  await setRecipients(userId, copy.id, recips.map((r) => ({ phone: r.phone, name: r.name ?? undefined })));
  return loadCampaign(userId, copy.id);
}

export async function startCampaign(userId: string, id: string, consentConfirmed: boolean) {
  const c = await loadCampaign(userId, id);
  assertAction(c, 'start');
  const provider = getProvider();
  if (!provider.isConfigured()) throw badRequest('The telephony provider is not configured. See Settings → Calling provider.');
  const profile = await q1('select kill_switch, settings from profiles where user_id = $1', [userId]);
  const settings = safeSettings(c.settings);
  const userMax = Number(profile?.settings?.maxRecipients) || null; // user-chosen cap (always <= server hard cap)

  // Remove anyone who opted out since the draft was saved.
  await q(`delete from campaign_recipients where campaign_id = $1 and phone in (select phone from opt_outs where user_id = $2)`, [id, userId]);
  await q(`delete from campaign_recipients where campaign_id = $1 and phone in (select phone from contacts where user_id = $2 and consent_status = 'opted_out')`, [id, userId]);
  // Anti-harassment cooldown: skip numbers a REAL call was placed to recently (demo calls never count).
  let skippedCooldown = 0;
  if (!provider.isDemo) {
    const del = await q(
      `delete from campaign_recipients where campaign_id = $1 and phone in (
         select phone from call_logs where user_id = $2 and is_demo = false and is_test = false and campaign_id <> $1
           and created_at > now() - make_interval(mins => $3::int)) returning id`, [id, userId, settings.cooldownMinutes]);
    skippedCooldown = del.length;
  }
  const refreshed = (await refreshCampaign(id))!;
  const problems = launchProblems({ messageText: c.message_text, audioUrl: c.audio_url, recipients: refreshed.total_recipients, consentConfirmed, killSwitch: !!profile?.kill_switch });
  if (userMax && refreshed.total_recipients > userMax) problems.push(`This campaign has ${refreshed.total_recipients} recipients but your limit is ${userMax}. Raise it in Settings → Campaign limits.`);
  if (problems.length) throw new AppError(422, 'launch_blocked', problems[0], problems);

  // Real calls: pre-render the exact TTS audio so what you previewed is what is played.
  let audioUrl = c.audio_url as string | null;
  if (!provider.isDemo && !audioUrl && c.message_text && getTts().available()) {
    const wav = await getTts().synthesize({ text: buildSpokenText(c.message_text, settings.senderName), voice: c.voice ?? undefined, rate: settings.voiceRate, pitch: settings.voicePitch });
    audioUrl = saveMedia(userId, wav, 'wav');
  }
  const future = c.scheduled_at && new Date(c.scheduled_at).getTime() > Date.now() + 30_000;
  const started = await q1(
    `update campaigns set status = $2, audio_url = $3, is_demo = $4, consent_confirmed_at = now(), started_at = case when $2 = 'running' then now() else started_at end, updated_at = now()
     where id = $1 returning *`, [id, future ? 'scheduled' : 'running', audioUrl, provider.isDemo]);
  return { campaign: started, skippedCooldown };
}

export async function pauseCampaign(userId: string, id: string) {
  assertAction(await loadCampaign(userId, id), 'pause');
  return (await q1(`update campaigns set status = 'paused', updated_at = now() where id = $1 returning *`, [id]))!;
}

export async function resumeCampaign(userId: string, id: string) {
  assertAction(await loadCampaign(userId, id), 'resume');
  const p = await q1('select kill_switch from profiles where user_id = $1', [userId]);
  if (p?.kill_switch) throw forbidden('The kill switch is active.');
  return (await q1(`update campaigns set status = 'running', started_at = coalesce(started_at, now()), updated_at = now() where id = $1 returning *`, [id]))!;
}

/** Stops new calls immediately, cancels pending recipients and hangs up/cancels in-flight calls where supported. */
export async function cancelCampaign(userId: string, id: string) {
  assertAction(await loadCampaign(userId, id), 'cancel');
  await q(`update campaigns set status = 'cancelled', completed_at = now(), updated_at = now() where id = $1`, [id]); // dispatcher stops at once
  await q(`update campaign_recipients set status = 'cancelled', next_retry_at = null, updated_at = now() where campaign_id = $1 and status = 'pending'`, [id]);
  const inflight = await q(`select * from call_logs where campaign_id = $1 and status in ('queued','initiated','ringing','answered')`, [id]);
  const provider = getProvider();
  for (const log of inflight) {
    if (log.provider_call_id) await provider.cancelCall(log.provider_call_id).catch(() => {});
    await applyToLog(log, { status: 'cancelled', failureReason: 'Campaign cancelled' });
  }
  return (await refreshCampaign(id))!;
}

/** Kill switch: pause everything for this user and block launches until it is cleared. */
export async function setKillSwitch(userId: string, enabled: boolean) {
  await q('update profiles set kill_switch = $2 where user_id = $1', [userId, enabled]);
  let paused = 0;
  if (enabled) {
    const rows = await q(`update campaigns set status = 'paused', updated_at = now() where user_id = $1 and status in ('running','queued','scheduled') returning id`, [userId]);
    paused = rows.length;
    for (const r of rows) await refreshCampaign(r.id);
  }
  return { enabled, paused };
}

/** Sends one call to the user's own saved number so they can hear the announcement. */
export async function testCall(userId: string, id: string) {
  const c = await loadCampaign(userId, id);
  const profile = await q1('select phone_verified, kill_switch from profiles where user_id = $1', [userId]);
  if (!profile?.phone_verified) throw badRequest('Save your own phone number in Settings → Account first.');
  if (profile.kill_switch) throw forbidden('The kill switch is active.');
  if (!c.message_text && !c.audio_url) throw badRequest('Add an announcement first.');
  const provider = getProvider();
  const log = await q1(
    `insert into call_logs (user_id, campaign_id, phone, provider, is_demo, is_test, status, started_at) values ($1,$2,$3,$4,$5,true,'queued',now()) returning *`,
    [userId, id, profile.phone_verified, provider.name, provider.isDemo]);
  try {
    const r = await provider.placeCall({ callId: log.id, to: profile.phone_verified, timeoutSeconds: 30, isTest: true });
    await q(`update call_logs set provider_call_id = $2, status = 'initiated', provider_metadata = $3 where id = $1`, [log.id, r.providerCallId, JSON.stringify(r.metadata ?? {})]);
  } catch (e: any) {
    await applyToLog(log, { status: 'failed', failureReason: String(e.message).slice(0, 200) });
    throw new AppError(502, 'provider_error', `Test call failed: ${e.message}`);
  }
  return { callId: log.id, demo: provider.isDemo, message: provider.isDemo ? 'DEMO: simulated test call — nothing was dialled.' : 'Test call placed to your saved number.' };
}

export { absoluteMediaUrl, config };
