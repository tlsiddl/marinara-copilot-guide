// 대화를 글마다 진짜 역할(user / assistant)로 보내기
// 클로드 대화(도구 없음)를 공식 SDK가 보내기 직전에 「글마다 진짜 역할」 본문으로 다시 쌈:
//  · SDK가 앞 대화를 「User: … / Assistant: …」 한 글로 묶고 시각 · 「ok만 답해」 줄을 붙이던 것을 뺌(맨 앞 system 블록 = SDK 안전 규칙 글은 그대로 둠)
//  · 캐시 표시는 「매 턴 바뀌는 글 앞」 한 군데(앞 요청과 견줘 끝에서 몇 글이 바뀌는지 배움 = planBase 그대로)
//  · 머리표 · 로그인 · 이름은 SDK가 보내는 그대로(하나도 안 바꿈) · 지어낸 번호 없음
// 거절(400 · 422): 그 요청을 SDK 원래 본문으로 다시 보냄 · 권한 오류(401 · 403) · 경고: 다시 보내지 않음 · 어느 쪽이든 이후는 예비 방식(base-session.mjs)으로(hour-cache.mjs가 부름)
import { createHash } from "node:crypto";
import { planBase, sharedFront } from "./base-session.mjs";

const sha = (v) => createHash("sha256").update(typeof v === "string" ? v : JSON.stringify(v)).digest("hex").slice(0, 24);
export const WARM_TAIL = "(잠깐 쉬는 중이에요. 답은 「.」 하나만 써 주세요.)"; // 예열(쉬는 동안 캐시만 데우기)을 하는 보조 프로그램이 끝에 붙이는 한 줄 · 일반 대화에는 안 걸림
const isWarmText = (m) => JSON.stringify(m?.content ?? "").includes(WARM_TAIL);

/** OpenAI 모양 content → 앤스로픽 블록들(글 · base64 그림) · 주소 그림은 글로(서버가 가져오지 않음) */
export function blocksOf(content) {
  if (typeof content === "string") return content.trim() ? [{ type: "text", text: content }] : [];
  if (!Array.isArray(content)) return content == null || content === "" ? [] : [{ type: "text", text: String(content) }];
  const out = [];
  for (const p of content) {
    if (!p || typeof p !== "object") continue;
    if (p.type === "text" || p.type === "input_text") { if (typeof p.text === "string" && p.text.trim()) out.push({ type: "text", text: p.text }); continue; }
    if (p.type === "image_url" || p.type === "input_image") {
      const url = typeof p.image_url === "string" ? p.image_url : p.image_url?.url;
      const m = typeof url === "string" ? /^data:([^;,]+)(;base64)?,(.*)$/s.exec(url) : null;
      if (m && m[2]) out.push({ type: "image", source: { type: "base64", media_type: m[1], data: m[3] } });
      else if (url) out.push({ type: "text", text: `[image: ${url}]` });
    }
  }
  return out;
}

const roleOf = (m) => (m.role === "assistant" ? "assistant" : "user");
const textRole = (m) => (m.role === "user" || m.role === "assistant" ? "" : `${m.role}: `); // 도구 · 그 밖 역할은 user 글로(도구 없는 요청에선 거의 안 나옴)

/** 대화 → { entries[{idx,role,blocks,hash}] } · 빈 글은 건너뜀 */
export function prepare(list) {
  const entries = [];
  list.forEach((m, idx) => {
    let blocks = blocksOf(m.content);
    const pre = textRole(m);
    if (pre && blocks[0]?.type === "text") blocks = [{ type: "text", text: pre + blocks[0].text }, ...blocks.slice(1)];
    if (!blocks.length) return;
    entries.push({ idx, role: roleOf(m), blocks, hash: sha([roleOf(m), blocks]) });
  });
  return entries;
}

/** entries → 앤스로픽 messages · marks에 든 번째 글의 마지막 블록에만 캐시 표시 · 같은 역할이 이어지면 한 메시지의 블록들로 */
export function build(entries, marks = []) {
  const msgs = [];
  entries.forEach((e, i) => {
    const blocks = e.blocks.map((b, k) => (marks.includes(i) && k === e.blocks.length - 1 ? { ...b, cache_control: { type: "ephemeral" } } : b));
    const prev = msgs.at(-1);
    if (prev && prev.role === e.role) prev.content.push(...blocks);
    else msgs.push({ role: e.role, content: blocks });
  });
  if (msgs[0]?.role !== "user") msgs.unshift({ role: "user", content: [{ type: "text", text: "Start" }] }); // 첫 글이 인사말(assistant)인 방
  return msgs;
}

const size = (entries, n) => entries.slice(0, n).reduce((s, e) => s + e.blocks.reduce((t, b) => t + (b.text ? b.text.length : 4000), 0), 0);

const blocksIn = (entries, a, b) => entries.slice(a, b).reduce((n, e) => n + e.blocks.length, 0);
const LOOK = 15; // 캐시는 표시에서 20덩어리 앞까지만 되짚음 → 이만큼 벌어지면 앞 표시 자리에도 하나 더
const KEEP_ROOMS = 6; // 예열용으로 앞부분 글을 들고 있는 방 수(메모리에만)

/** 직행 모양 상태 · hour = createHourState 결과(1시간 표시 켬 여부 · 1시간 읽힘 증명에 같이 씀) */
export function createDirect({ on = true, hour = null, log = () => {}, minChars = 1500, hourMs = 3500000, shortMs = 290000, keepMs = 4200000, now = Date.now } = {}) {
  const st = { on, why: null, offAt: null, turns: 0, warms: 0 };
  const stash = new Map(); // sessionId → messages
  let seenList = []; // 방마다 마지막 요청: 해시 · 표시 자리 · 덮인 토큰 · 예열용 앞부분 글(entries)
  const alive = () => (hour?.on ? hourMs : shortMs);
  /** 안 쓰는 글을 메모리에서 버림(마지막으로 쓴 뒤 70분 · 방 여섯) */
  function sweep() {
    seenList = seenList.filter((s) => now() - s.at < 6 * 3600000).slice(-40);
    seenList.forEach((s, i) => { if (now() - s.at >= keepMs || i < seenList.length - KEEP_ROOMS) s.entries = null; });
  }

  function plan(list, config) {
    if (!st.on) return null;
    const last = list.at(-1);
    if (!last || last.role !== "user") return null; // 끝이 assistant면(이어 쓰기 등) 원래 길
    const entries = prepare(list);
    if (!entries.length || entries.at(-1).idx !== list.length - 1) return null;
    sweep();
    const cfg = sha([config.model, config.systemMessage ?? null]); // 추론 강도는 뺌: 바꿔도 대화 캐시가 읽힘
    const effort = config.reasoningEffort ?? null;
    const hashes = entries.map((e) => e.hash);

    if (isWarmText(last)) { // 예열 요청: 앞 요청에서 표시한 자리까지만 다시 읽음(메모리에 들고 있던 앞부분을 씀)
      const front = hashes.slice(0, -1);
      let best = null, n0 = 0;
      for (const s of seenList) {
        const n = s.cfg === cfg ? sharedFront(s.hashes, front) : 0;
        if (n && n >= n0) { best = s; n0 = n; }
      }
      // 데울 것이 없거나 식었으면 모델을 안 부름(통째로 새로 쓰지 않게)
      if (!best?.keep || !best.covered || !best.entries || n0 < Math.min(best.keep, front.length) || now() - best.at > alive()) { log("direct warm skip"); return { warm: true, skip: true }; }
      return { warm: true, sentAt: now(), seen: best, expect: best.covered, gap: now() - best.at, keep: best.keep, messages: build([...best.entries, { role: "user", blocks: [{ type: "text", text: WARM_TAIL }] }], [best.keep - 1]) }; // 마리나라가 앞 글과 한 칸으로 합쳐 보내므로 한 줄만 새로
    }

    const p = planBase(seenList, cfg, hashes);
    const front = p.seen ? sharedFront(p.seen.hashes, hashes) : 0;
    const same = p.seen?.cfg === cfg && p.seen.keep > 0 && front >= p.seen.keep; // 앞 표시 자리까지 그대로
    const keep = p.keep >= 1 && size(entries, p.keep) >= minChars ? p.keep : 0;
    const marks = keep ? [keep - 1] : [];
    if (same && keep > p.seen.keep && blocksIn(entries, p.seen.keep, keep) > LOOK) marks.unshift(p.seen.keep - 1);
    const me = { cfg, hashes, margin: p.margin, last: p.last, keep, at: now(), covered: 0, entries: entries.slice(0, keep) };
    seenList = seenList.filter((s) => s !== p.seen);
    seenList.push(me);
    return { me, sentAt: now(), prev: p.seen, expect: same && p.seen.effort === effort ? p.seen.covered : 0, effort, gap: p.seen ? now() - p.seen.at : 0, keep, messages: build(entries, marks) };
  }

  /** 답이 끝난 뒤: usage = { inputTokens, cachedTokens, cacheWriteTokens } · 끊긴 턴은 앞 기록을 되살림 */
  function end(pl, usage) {
    if (!pl || pl.skip) return;
    const read = usage?.cachedTokens || 0, covered = read + (usage?.cacheWriteTokens || 0);
    if (!(usage?.inputTokens > 0)) {
      if (pl.me) { seenList = seenList.filter((s) => s !== pl.me); if (pl.prev) seenList.push(pl.prev); }
      return;
    }
    if (pl.expect > 0) hour?.seen(pl.gap, read >= pl.expect * 0.5);
    const s = pl.warm ? pl.seen : pl.me;
    if (!st.on) return; // 이 요청이 거절돼 원래 모양으로 나감
    s.at = pl.sentAt; s.covered = covered;
    if (pl.warm) st.warms++; else { s.effort = pl.effort; st.turns++; }
  }

  const put = (id, messages) => { if (id) stash.set(id, messages); };
  const drop = (id) => { stash.delete(id); };
  const has = (id) => !!id && stash.has(id);
  /** 핸들러: 이 세션의 요청 본문에서 messages만 바꿈(SDK가 다시 보내도 같은 모양) · 답이 이미 든 본문(이어 쓰기)은 안 건드림 → 바꾼 본문 또는 null */
  function rewrite(id, raw) {
    const messages = stash.get(id);
    if (!messages || !st.on) return null;
    try {
      const body = JSON.parse(raw);
      if (!Array.isArray(body.messages) || body.messages.some((m) => m.role === "assistant")) return null;
      const left = 4 - (JSON.stringify({ ...body, messages: [] }).match(/"cache_control":\{/g) || []).length; // 표시는 한 요청에 넷까지
      let extra = messages.reduce((n, m) => n + m.content.filter((b) => b.cache_control).length, 0) - left;
      body.messages = extra <= 0 ? messages : messages.map((m) => ({ ...m, content: m.content.map((b) => { if (!b.cache_control || extra <= 0) return b; extra--; const { cache_control, ...rest } = b; return rest; }) }));
      return JSON.stringify(body);
    } catch { return null; }
  }
  function off(why) {
    if (!st.on) return;
    st.on = false; st.why = String(why).slice(0, 80); st.offAt = now(); seenList = [];
    log(`direct off why=${st.why} → 예비 방식으로`);
  }
  return { get on() { return st.on; }, plan, end, put, drop, has, rewrite, off, sweep, view: () => ({ on: st.on, why: st.why, offAt: st.offAt, turns: st.turns, warms: st.warms }) };
}
