// 1시간 캐시
// 클로드 요청에서 이미 붙어 있는 캐시 표시에 ttl "1h"만 더함. 글 · 안전 규칙 칸 · 그 밖의 본문은 안 건드림.
// SDK가 여는 요청 처리기(CopilotRequestHandler.sendRequest)를 씀.
// 거절(400 · 422): 그 요청을 표시 없이 바로 다시 보내고, 그게 되면 그때부터 5분 · 권한 오류(401 · 403) · 경고 머리표: 다시 안 보내고 그때부터 5분
// 5분 넘게 쉬고 이어 두 번 못 읽음: 1시간이 안 먹는 것 → 5분. 다시 켜기는 프록시 재시작뿐.
const MARK = /("(?:copilot_)?cache_control":\{"type":"ephemeral")\}/g; // 사용자 글 안의 같은 글자는 따옴표가 \"라 안 걸림
export function markHour(text) {
  let n = 0;
  return { text: text.replace(MARK, (_, head) => { n++; return head + ',"ttl":"1h"}'; }), n };
}

export function createHourState({ on = true, shortMs = 310000, log = () => {}, now = Date.now } = {}) {
  const s = { on, why: null, offAt: null, marked: 0, missed: 0, proven: 0 };
  return {
    get on() { return s.on; },
    off(why) {
      if (!s.on) return;
      s.on = false; s.why = String(why).slice(0, 80); s.offAt = now();
      log(`hour off why=${s.why} → 5분으로`);
    },
    sent() { s.marked++; },
    // 5분 넘게 쉰 밑동을 읽었는지 · gapMs = 마지막으로 데운 뒤
    seen(gapMs, hit) {
      if (!s.on || !(gapMs > shortMs)) return;
      if (hit) { s.missed = 0; s.proven++; log(`hour hit after=${Math.round(gapMs / 1000)}s`); return; }
      s.missed++;
      log(`hour miss after=${Math.round(gapMs / 1000)}s streak=${s.missed}`);
      if (s.missed >= 2) this.off("no 1h reads");
    },
    view: () => ({ ttl: s.on ? "1h" : "5m", why: s.why, offAt: s.offAt, marked: s.marked, proven: s.proven }),
  };
}

/** Base = SDK의 CopilotRequestHandler · wants(세션 id) = 밑동 세션인지 · onBill(숫자) = 응답 원문에서 읽은 청구 값(숫자만) */
export function hourHandler(Base, hour, { wants, log = () => {}, onBill = () => {}, direct = null } = {}) {
  return new (class extends Base {
    async sendRequest(req, ctx) {
      const path = new URL(req.url).pathname;
      if (!hour.on || req.method !== "POST" || !/\/(messages|chat\/completions)$/.test(path) || !wants(ctx?.sessionId)) return super.sendRequest(req, ctx);
      let raw = await req.text();
      // 진짜 역할로 보내기: 이 세션의 첫 요청 본문의 messages를 글마다 진짜 역할로 바꿈(머리표 · 로그인은 SDK 그대로)
      let alt = null;
      const rw = direct?.rewrite(ctx?.sessionId, raw);
      if (rw) { alt = raw; raw = rw; }
      const { text, n } = markHour(raw);
      const send = (body) => {
        const headers = new Headers(req.headers);
        headers.delete("content-length");
        return super.sendRequest(new Request(req.url, { method: "POST", headers, body, signal: req.signal }), ctx);
      };
      if (!n) return send(raw);
      const res = await send(text);
      if (res.ok) {
        hour.sent();
        const warn = [...res.headers.keys()].find((k) => /warning/i.test(k));
        if (warn) { hour.off(`warning header ${warn}`); direct?.off(`warning header ${warn}`); }
        void res.clone().text().then((t) => {
          const bill = readBill(t);
          if (bill) onBill(bill);
        }, () => {});
        return res;
      }
      if (res.status === 400 || res.status === 422) {
        await res.arrayBuffer().catch(() => {});
        const plain = await send(raw);
        if (plain.ok) { hour.off(`rejected ${res.status}`); return plain; }
        await plain.arrayBuffer().catch(() => {});
        log(`hour not the cause: ${res.status} then ${plain.status}`);
        if (alt) { // 진짜 역할 모양이 거절됨 → SDK 원래 본문으로 한 번 더 · 되면 이후는 예비 방식으로
          const back = await send(markHour(alt).text);
          if (back.ok) direct.off(`rejected ${res.status}`);
          return back;
        }
        return plain;
      }
      if (res.status === 401 || res.status === 403) { hour.off(`refused ${res.status}`); direct?.off(`refused ${res.status}`); }
      return res;
    }
  })();
}

/** 응답 원문에서 청구 숫자만: 총액(nano) · 종류별 [종류, 토큰, 묶음, 값] · 1시간/5분 쓰기 수 · 글은 안 읽음 */
export function readBill(text) {
  const last = (re) => { let m, out = null; while ((m = re.exec(text))) out = m; return out; };
  const nano = last(/"total_nano_aiu":\s*(\d+)/g);
  const h1 = last(/"ephemeral_1h_input_tokens":\s*(\d+)/g), m5 = last(/"ephemeral_5m_input_tokens":\s*(\d+)/g);
  const at = text.lastIndexOf('"token_details"');
  const details = [];
  if (at >= 0) {
    const part = text.slice(at, at + 1500);
    for (const m of part.matchAll(/\{[^{}]*\}/g)) {
      const num = (k) => { const x = m[0].match(new RegExp(`"${k}":\\s*([\\d.]+)`)); return x ? Number(x[1]) : null; };
      const type = m[0].match(/"token_type":\s*"([\w-]{1,40})"/);
      if (type) details.push([type[1], num("token_count"), num("batch_size"), num("cost_per_batch")]);
    }
  }
  if (!nano && !h1 && !details.length) return null;
  return { nano: nano ? Number(nano[1]) : null, write1h: h1 ? Number(h1[1]) : null, write5m: m5 ? Number(m5[1]) : null, details };
}

/** 청구 장부(숫자만 · 메모리): 요청마다 토큰 · 실제 청구 · /v1/quota에 최근 턴과 합계로 실림 */
export function createBook({ now = Date.now, keep = 80 } = {}) {
  const turns = [];
  const total = { since: now(), calls: 0, nano: 0, in: 0, read: 0, write: 0, out: 0, other: 0 };
  const add = (u) => {
    if (!/^claude/.test(u.model || "")) { total.other++; return; }
    total.calls++;
    for (const k of ["nano", "in", "read", "write", "out"]) total[k] += u[k] || 0;
  };
  return { add, turn(t) { turns.push({ at: now(), ...t }); if (turns.length > keep) turns.splice(0, turns.length - keep); }, view: () => ({ turns, total }) };
}
export const usageOf = (d) => ({ model: d.model || null, in: d.inputTokens || 0, read: d.cacheReadTokens || 0, write: d.cacheWriteTokens || 0, out: d.outputTokens || 0, nano: d.copilotUsage?.totalNanoAiu ?? null });
