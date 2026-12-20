// 밑동 세션(예비 방식 · 진짜 역할로 보내기가 꺼졌을 때): 안 바뀌는 앞 대화를 먼저 보내 캐시 자리를 만들고, 매 턴 그 뒤를 되감아 새 글만 이어 보냄.
// 클로드는 캐시 표시가 늘 맨 끝 글(시각이 들어 매번 바뀜)에만 붙어서, 대화 중간에 자리를 만들려면 거기서 한 번 끊어 보내야 함.
// 요청 본문은 안 고침: SDK의 sendMessages · history.truncate만 씀. 어긋나면 null을 돌려 원래 길로 보냄.
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync, renameSync } from "node:fs";
import { dirname } from "node:path";

export const WAIT_LINE = "(The conversation continues in the next messages. Reply with only: ok)";
export const isWarm = (it) => !!it && it.prompt.includes("(잠깐 쉬는 중이에요. 답은 「.」 하나만 써 주세요.)"); // 예열 요청의 끝 한 줄
const CHUNK = 15; // 캐시는 표시에서 20덩어리 앞까지만 되짚음 → 한 번에 잇는 글 수

const sha = (v) => createHash("sha256").update(typeof v === "string" ? v : JSON.stringify(v)).digest("hex").slice(0, 24);
export const itemHash = (it) => sha([it.prompt, (it.attachments || []).map((a) => sha(a.data || a))]);
export function sharedFront(a, b) {
  let i = 0;
  while (i < a.length && i < b.length && a[i] === b[i]) i++;
  return i;
}
const size = (items, a, b) => items.slice(a, b).reduce((n, it) => n + it.prompt.length + (it.attachments ? 4000 : 0), 0);

// 앞 요청과 견줘 끝에서 몇 글이 매 턴 바뀌는지(margin) 배움 → keep = 밑동에 둘 글 수 · 0이면 밑동을 안 만듦
// 한 번만 크게 어긋나면 옛 글을 고친 것(앞으로는 안 바뀜) · 두 번 이어 어긋나면 앞쪽이 매 턴 바뀌는 방
export function planBase(seenList, cfg, hashes, { guess = 4, far = 10 } = {}) {
  let seen = null, front = 0;
  for (const s of seenList) {
    const n = sharedFront(s.hashes, hashes);
    if (n > front) { seen = s; front = n; }
  }
  const at = (margin, last = margin, seenOut = seen) => ({ keep: Math.max(0, hashes.length - margin), seen: seenOut, margin, last });
  if (!seen) return at(guess);
  if (seen.cfg !== cfg) return { ...at(seen.margin, seen.last), keep: 0 }; // 지시문 · 강도가 바뀜: 앞부터 다 새로라 헛일
  const off = Math.max(1, seen.hashes.length - front);
  if (hashes.length === seen.hashes.length && off <= seen.margin) return at(seen.margin, seen.last); // 리롤
  return at(off <= far || seen.last > far ? off : seen.margin, off);
}

export function createBaseStore({ log = () => {}, ledgerPath, idleMs = 600000, cacheMs = 290000, hour = null, hourMs = 3500000, hourIdleMs = 4200000, onUsage = () => {}, maxLanes = 6, minChars = 6000, now = Date.now } = {}) {
  const lanes = new Set();
  let seenList = [];
  const aliveMs = () => (hour?.on ? hourMs : cacheMs); // 1시간 캐시면 58분 · 아니면 5분(꺼지는 순간 지난 밑동은 새로)
  let misses = 0, offUntil = 0; // 밑동을 보냈는데 다음 턴이 못 읽은 횟수 · 이어 두 번이면 30분 끔(두 배로 쓰지 않게)

  const saveLedger = () => {
    if (!ledgerPath) return;
    try {
      mkdirSync(dirname(ledgerPath), { recursive: true });
      writeFileSync(ledgerPath + ".tmp", JSON.stringify([...lanes].map((l) => l.session.sessionId)), { mode: 0o600 });
      renameSync(ledgerPath + ".tmp", ledgerPath);
    } catch (err) { log(`base ledger failed: ${err.message}`); }
  };
  // 껐다 켠 뒤: 앞서 남긴 밑동 세션 파일을 지움(이 조각이 만든 것만)
  async function cleanup(client) {
    let ids = [];
    try { ids = JSON.parse(readFileSync(ledgerPath, "utf8")); } catch {}
    for (const id of Array.isArray(ids) ? ids : []) await client.deleteSession(id).catch(() => {});
    if (ids.length) saveLedger();
    return ids.length;
  }
  async function drop(lane, why) {
    if (!lanes.delete(lane)) return;
    saveLedger();
    const id = lane.session.sessionId;
    await lane.session.disconnect().catch(() => {});
    await lane.client.deleteSession(id).catch((err) => log(`base delete failed: ${err.message}`));
    log(`base drop why=${why} lanes=${lanes.size}`);
  }
  async function sweep() {
    for (const lane of [...lanes]) if (!lane.busy && now() - lane.usedAt >= (hour?.on ? hourIdleMs : idleMs)) await drop(lane, "idle");
    seenList = seenList.filter((s) => now() - s.at < 6 * 3600000).slice(-40);
  }

  const userEvents = async (session) => (await session.getEvents()).filter((e) => e.type === "user.message");
  async function rewind(lane, seg) {
    const events = await userEvents(lane.session);
    if (events.length < seg.users) throw new Error("base events missing");
    if (events.length > seg.users) await lane.session.rpc.history.truncate({ eventId: events[seg.users].id });
    lane.segs = lane.segs.filter((s) => s.k <= seg.k);
  }
  function runQuiet(lane, messages) {
    return new Promise((resolve, reject) => {
      const u = { in: 0, read: 0, write: 0, out: 0, nano: 0 };
      lane.warmAt = now();
      const timer = setTimeout(() => finish(new Error("base timeout")), 90000);
      const off = lane.session.on((e) => {
        if (e.type === "assistant.usage") { const d = e.data; u.in += d.inputTokens || 0; u.read += d.cacheReadTokens || 0; u.write += d.cacheWriteTokens || 0; u.out += d.outputTokens || 0; u.nano += d.copilotUsage?.totalNanoAiu || 0; onUsage(d); }
        else if (e.type === "session.idle") finish();
        else if (e.type === "session.error") finish(new Error(e.data?.message || "base error"));
      });
      const finish = (err) => { clearTimeout(timer); off(); err ? reject(err) : resolve(u); };
      lane.session.rpc.sendMessages({ messages }).catch(finish);
    });
  }
  // 밑동을 글 k개째까지 늘림(끝에 짧은 한 마디 → 거기 캐시 표시가 남음)
  async function extend(lane, items, hashes, k) {
    while (true) {
      const from = lane.segs.at(-1)?.k ?? 0;
      if (from >= k) return;
      const to = from === 0 ? k : Math.min(k, from + CHUNK);
      const u = await runQuiet(lane, [...items.slice(from, to), { prompt: WAIT_LINE }]);
      lane.segs.push({ k: to, users: (await userEvents(lane.session)).length });
      lane.hashes = hashes.slice(0, to);
      lane.tokens = u.in;
      lane.cold = false;
      lane.chars = size(items, 0, to);
      lane.waste = 0;
      for (const key of Object.keys(u)) lane.pending[key] = (lane.pending[key] || 0) + u[key];
      lane.pending.calls = (lane.pending.calls || 0) + 1;
      log(`base extend k=${from}->${to} in=${u.in} read=${u.read} write=${u.write} out=${u.out} nano=${u.nano}`);
    }
  }

  // 예열 요청: 대화를 다시 안 보내고 밑동만 한 번 읽음(짧은 한 마디) · 데울 밑동이 없거나 이미 식었으면 모델을 안 부름
  async function warm(cfg, hashes) {
    let lane = null, front = 0;
    for (const l of lanes) {
      const n = l.cfg === cfg ? sharedFront(l.hashes, hashes) : 0;
      if (n > front) { lane = l; front = n; }
    }
    if (lane?.refreshing) await lane.refreshing;
    const seg = lane?.segs.at(-1);
    if (!seg || lane.busy || lane.cold || now() - lane.warmAt > aliveMs() || front < Math.min(seg.k, hashes.length)) {
      log("base warm skip");
      return { skip: true };
    }
    lane.busy = true;
    const gap = now() - lane.warmAt;
    let u = null;
    try {
      await rewind(lane, seg);
      u = await runQuiet(lane, [{ prompt: WAIT_LINE }]);
      if (u.read < lane.tokens * 0.5) lane.cold = true;
      hour?.seen(gap, !lane.cold);
      lane.usedAt = now();
      await rewind(lane, seg);
      log(`base warm read=${u.read} write=${u.write} out=${u.out} nano=${u.nano}`);
    } catch (err) {
      log(`base warm failed: ${err.message}`);
      lane.cold = true;
    } finally { lane.busy = false; }
    return { skip: true, warmed: u };
  }

  // 이번 요청을 밑동 위에서 보낼 준비 → { session, send, usage, end(ok) } 또는 null(원래 길)
  async function begin(client, config, items) {
    await sweep();
    if (now() < offUntil) return null;
    const hashes = items.map(itemHash);
    // 온도 · 최대 토큰은 이 엔진이 안 씀 → 캐시를 가르는 값만
    const cfg = sha([config.model, config.reasoningEffort ?? null, config.systemMessage ?? null]);
    if (isWarm(items.at(-1))) return warm(cfg, hashes.slice(0, -1));
    const plan = planBase(seenList, cfg, hashes);
    seenList = seenList.filter((s) => s !== plan.seen);
    seenList.push({ cfg, hashes, margin: plan.margin, last: plan.last, at: now() });

    let lane = null, seg = null, taken = false;
    for (const l of lanes) {
      if (l.cfg !== cfg) continue;
      const n = Math.min(sharedFront(l.hashes, hashes), plan.keep);
      if (l.busy) { taken ||= n > 0; continue; }
      const s = l.segs.filter((x) => x.k <= n).at(-1);
      if (s && (!seg || s.k > seg.k)) { lane = l; seg = s; }
    }
    if (lane && plan.keep - seg.k > CHUNK * 3) { await drop(lane, "far"); lane = null; }
    // GitHub 쪽 캐시가 식었거나(5분 · 1시간 표시면 1시간) 앞 턴이 못 읽었으면 밑동부터 새로(그냥 보내면 밑동 자리에 안 적혀 다음 턴도 통째로 씀)
    if (lane && !lane.refreshing && (lane.cold || now() - lane.warmAt > aliveMs())) { await drop(lane, "cold"); lane = null; }
    try {
      if (lane) {
        lane.busy = true;
        if (lane.refreshing) await lane.refreshing;
        seg = lane.segs.filter((x) => x.k <= Math.min(sharedFront(lane.hashes, hashes), plan.keep)).at(-1);
        if (!seg) throw new Error("base segment gone");
        await rewind(lane, seg);
        if (hashes.length - seg.k > CHUNK) await extend(lane, items, hashes, Math.max(plan.keep, seg.k));
      } else {
        if (taken || plan.keep < 1 || size(items, 0, plan.keep) < minChars) return null;
        for (const old of [...lanes].filter((l) => !l.busy).sort((a, b) => a.usedAt - b.usedAt).slice(0, Math.max(0, lanes.size - maxLanes + 1))) await drop(old, "full");
        lane = { client, cfg, segs: [], hashes: hashes.slice(0, plan.keep), chars: 0, waste: 0, pending: {}, busy: true, usedAt: now(), session: await client.createSession(config) };
        lanes.add(lane);
        saveLedger();
        await extend(lane, items, hashes, plan.keep);
      }
    } catch (err) {
      log(`base begin failed: ${err.message}`);
      if (lane) { lane.busy = false; await drop(lane, "error"); }
      return null;
    }

    const base = lane.segs.at(-1);
    const usage = lane.pending;
    lane.pending = {};
    const offs = [];
    let read = null;
    const sentAt = now(), gap = sentAt - lane.warmAt;
    offs.push(lane.session.on((e) => { if (e.type === "assistant.usage" && e.data.inputTokens) read = e.data.cacheReadTokens || 0; }));
    const view = { // 이 턴의 듣는 귀만 따로 떼어 냄(세션은 다음 턴에 또 씀)
      sessionId: lane.session.sessionId,
      on: (...a) => { const off = lane.session.on(...a); offs.push(off); return off; },
      abort: () => lane.session.abort(),
    };
    return {
      session: view,
      usage,
      base: base.k,
      send: () => lane.session.rpc.sendMessages({ messages: items.slice(base.k) }),
      async end(ok) {
        offs.forEach((off) => { try { off(); } catch {} });
        lane.usedAt = now();
        if (read !== null) {
          const hit = read >= lane.tokens * 0.5;
          hour?.seen(gap, hit);
          if (hit) { misses = 0; lane.warmAt = sentAt; }
          else {
            lane.cold = true;
            misses++;
            log(`base miss read=${read} base=${lane.tokens} streak=${misses}`);
            if (misses >= 2) { offUntil = now() + 1800000; misses = 0; log("base off 30min"); }
          }
        }
        // 오류 · 끊김: 밑동은 GitHub 쪽에 아직 있으니 세션만 되감아 살려 둠(안 되면 버림)
        const later = (why, work) => {
          lane.refreshing = work()
            .catch((err) => { log(`base ${why} failed: ${err.message}`); lane.segs = []; })
            .finally(() => { lane.refreshing = null; if (!lane.segs.length && !lane.busy) return drop(lane, why); });
          lane.busy = false;
        };
        if (!ok) return later("recover", async () => {
          await lane.session.abort().catch(() => {});
          await new Promise((r) => setTimeout(r, 300));
          await rewind(lane, base);
        });
        const keep = Math.max(base.k, plan.keep);
        lane.waste += size(items, base.k, keep) * 5;
        // 다시 쓰는 값이 밑동을 한 번 읽는 값을 넘으면 밑동을 늘림(답을 다 보낸 뒤라 안 기다림)
        if (!lane.cold && keep > base.k && (lane.waste >= lane.chars * 0.2 + 2000 || hashes.length - base.k >= CHUNK - 2)) {
          return later("refresh", async () => { await rewind(lane, base); await extend(lane, items, hashes, keep); });
        }
        lane.busy = false;
      },
    };
  }
  const has = (id) => !!id && [...lanes].some((l) => l.session.sessionId === id);
  return { begin, sweep, cleanup, has, stats: () => ({ lanes: lanes.size, seen: seenList.length }) };
}
