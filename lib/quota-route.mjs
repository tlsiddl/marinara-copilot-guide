// GET /v1/quota — 로그인한 계정의 Copilot 크레딧 사용량(숫자 · 날짜만)
//  토큰 · 계정 이름 · 로그인 정보는 돌려주지 않음. 못 받으면 짧은 이유 + 503. 30초 동안 같은 값(GitHub에 자주 묻지 않음).
//  SDK getQuota는 클라이언트가 켜질 때 받은 값을 계속 다시 써서 숫자가 멈춤 → 5분마다 따로 짧게 띄운 클라이언트로 새로 받고 바로 끔.
//  실패하면 원래 클라이언트 값 + fresh:false. snapshot_at = GitHub 값을 받은 시각(다시 차는 날이 아님).
export const QUOTA_FIELDS = ["entitlementRequests", "usedRequests", "remainingPercentage", "overage", "isUnlimitedEntitlement", "resetDate"];

/** getQuota() 결과 → { premium_interactions: { 고른 칸만 } | null } */
export function quotaSummary(result) {
  const snap = result && typeof result === "object" && result.quotaSnapshots && typeof result.quotaSnapshots === "object" ? result.quotaSnapshots.premium_interactions : null;
  if (!snap || typeof snap !== "object") return { premium_interactions: null };
  const out = {};
  for (const k of QUOTA_FIELDS) {
    const v = snap[k];
    if (k === "resetDate") { if (typeof v === "string" && v.length <= 40 && !Number.isNaN(Date.parse(v))) out[k] = v; }
    else if (k === "isUnlimitedEntitlement") { if (typeof v === "boolean") out[k] = v; }
    else if (typeof v === "number" && Number.isFinite(v)) out[k] = v;
  }
  return { premium_interactions: out };
}

const withTimeout = (p, ms, what) => new Promise((resolve, reject) => {
  const t = setTimeout(() => reject(new Error(`${what} timed out`)), ms);
  Promise.resolve(p).then((v) => { clearTimeout(t); resolve(v); }, (e) => { clearTimeout(t); reject(e); });
});
/** 짧은 이유(한 줄 · 120자) */
export const shortReason = (err) => String((err && err.message) || err || "unknown").split("\n")[0].slice(0, 120);

/** Express 핸들러. getClient = 이미 있는 CopilotClient를 돌려주는 함수(프록시의 getCopilotClient) */
export function quotaHandler(getClient, { ttlMs = 30_000, timeoutMs = 15_000, fresh = null, freshEveryMs = 300_000, extra = null, now = () => Date.now() } = {}) {
  let kept = null, keptAt = 0, pending = null, freshAt = 0, freshKept = null;
  const ask = async (client) => {
    const account = client && client.rpc && client.rpc.account;
    if (!account || typeof account.getQuota !== "function") throw new Error("this SDK has no account.getQuota");
    return quotaSummary(await withTimeout(account.getQuota({}), timeoutMs, "getQuota"));
  };
  const viaFresh = async () => {
    const c = fresh();
    try {
      await withTimeout(c.start(), timeoutMs, "fresh client start");
      return await ask(c);
    } finally {
      try { await withTimeout(Promise.resolve(c.stop()), 5_000, "fresh client stop"); } catch { try { c.forceStop?.(); } catch { /* 이미 꺼짐 */ } }
    }
  };
  const read = async () => {
    if (fresh && (!freshKept || now() - freshAt >= freshEveryMs)) {
      try { const got = await viaFresh(); if (got.premium_interactions) { freshKept = got; freshAt = now(); } } catch { /* 아래 원래 클라이언트 값 */ }
    }
    if (freshKept && now() - freshAt < freshEveryMs * 2) return { ...freshKept, fresh: true };
    const got = await ask(await withTimeout(getClient(), timeoutMs, "client start"));
    return { ...got, fresh: false };
  };
  return async (req, res) => {
    try {
      if (!kept || now() - keptAt >= ttlMs) {
        pending ||= read().finally(() => { pending = null; });
        const got = await pending;
        kept = got; keptAt = now();
      }
      if (!kept.premium_interactions) return res.status(503).json({ error: { message: "quota unavailable: no premium_interactions", type: "api_error", code: "quota_unavailable" } });
      const pi = kept.premium_interactions;
      res.json({ object: "quota", premium_interactions: pi, fresh: !!kept.fresh, snapshot_at: pi.resetDate || null, fetched_at: new Date(keptAt).toISOString(), ...(extra ? extra() : {}) });
    } catch (err) {
      res.status(503).json({ error: { message: "quota unavailable: " + shortReason(err), type: "api_error", code: "quota_unavailable" } });
    }
  };
}
