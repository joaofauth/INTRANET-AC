import { NextRequest, NextResponse } from "next/server";

type PipeUser = {
  id?: number | string | { id?: number | string };
  active_flag?: boolean;
};

type PipeActivity = {
  id?: number;
  type?: string;
  user_id?: number | string | { id?: number | string };
  assigned_to_user_id?: number | string | { id?: number | string };
  owner_name?: string;
  marked_as_done_time?: string; // "YYYY-MM-DD HH:mm:ss" ou ISO
};

type PipeResponse<T> = {
  success: boolean;
  data: T | null;
  error?: string;
  additional_data?: {
    pagination?: {
      more_items_in_collection?: boolean;
    };
  };
};

const TZ = "America/Sao_Paulo";
const cache = new Map<string, { data: unknown; expira: number }>();
const TTL_MS = 30 * 1000; // curto para dashboard sensível

function ymdInTZ(date: Date, timeZone = TZ): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);

  const y = parts.find((p) => p.type === "year")?.value ?? "0000";
  const m = parts.find((p) => p.type === "month")?.value ?? "00";
  const d = parts.find((p) => p.type === "day")?.value ?? "00";
  return `${y}-${m}-${d}`;
}

function nowYmdSP(): string {
  return ymdInTZ(new Date(), TZ);
}

function extractId(value: unknown): number | undefined {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim() !== "") {
    const n = Number(value);
    return Number.isFinite(n) ? n : undefined;
  }
  if (value && typeof value === "object" && "id" in value) {
    return extractId((value as { id?: unknown }).id);
  }
  return undefined;
}

function doneDateToYmdSP(doneTime?: string): string | null {
  if (!doneTime) return null;

  // Formato comum do Pipedrive sem timezone explícito
  if (/^\d{4}-\d{2}-\d{2}\s\d{2}:\d{2}:\d{2}$/.test(doneTime)) {
    return doneTime.slice(0, 10);
  }

  // ISO (com Z/offset)
  const dt = new Date(doneTime);
  if (!Number.isNaN(dt.getTime())) {
    return ymdInTZ(dt, TZ);
  }

  // fallback bruto
  if (/^\d{4}-\d{2}-\d{2}/.test(doneTime)) {
    return doneTime.slice(0, 10);
  }

  return null;
}

async function pipedriveGet<T>(
  path: string,
  token: string,
  params: Record<string, string>
): Promise<PipeResponse<T>> {
  const url = new URL(`https://api.pipedrive.com/v1/${path}`);
  url.searchParams.set("api_token", token);
  Object.entries(params).forEach(([k, v]) => url.searchParams.set(k, v));

  const res = await fetch(url.toString(), { cache: "no-store" });
  const json = (await res.json()) as PipeResponse<T>;

  if (!json?.success) {
    throw new Error(json?.error || `Erro Pipedrive em ${path}`);
  }

  return json;
}

export async function GET(req: NextRequest) {
  const token = process.env.PIPEDRIVE_API_TOKEN;
  if (!token) {
    return NextResponse.json({ success: false, error: "Token não configurado" }, { status: 500 });
  }

  const refresh = req.nextUrl.searchParams.get("refresh") === "1";
  const debug = req.nextUrl.searchParams.get("debug") === "1";

  const today = nowYmdSP();
  const cacheKey = `ranking_${today}`;

  if (!refresh && !debug) {
    const cached = cache.get(cacheKey);
    if (cached && cached.expira > Date.now()) {
      return NextResponse.json(cached.data);
    }
  }

  try {
    // 1) Carrega usuários ativos (se falhar, não bloqueia tudo)
    const activeIds = new Set<number>();
    try {
      let userStart = 0;
      const USER_LIMIT = 500;
      const MAX_USER_PAGES = 20;

      for (let p = 0; p < MAX_USER_PAGES; p++) {
        const usersJson = await pipedriveGet<PipeUser[]>("users", token, {
          start: String(userStart),
          limit: String(USER_LIMIT),
        });

        const users = usersJson.data ?? [];
        for (const u of users) {
          const uid = extractId(u.id);
          if (uid && u.active_flag === true) activeIds.add(uid);
        }

        if (!usersJson.additional_data?.pagination?.more_items_in_collection) break;
        userStart += USER_LIMIT;
      }
    } catch {
      // degrade gracioso: segue sem filtro de ativos
    }

    // 2) Busca atividades concluídas recentes sem filtro de data (crítico!)
    //    e filtra por marked_as_done_time == hoje (SP)
    const filtered: PipeActivity[] = [];
    const seen = new Set<number>();

    let actStart = 0;
    const ACT_LIMIT = 500;
    const MAX_ACTIVITY_PAGES = 25; // guardrail

    let totalFetched = 0;
    let validDoneField = 0;
    let matchedToday = 0;
    let droppedByActive = 0;

    // Tenta ordenar por update_time desc; se Pipedrive ignorar, ainda funciona com limite de páginas.
    for (let p = 0; p < MAX_ACTIVITY_PAGES; p++) {
      const actJson = await pipedriveGet<PipeActivity[]>("activities", token, {
        done: "1",
        start: String(actStart),
        limit: String(ACT_LIMIT),
        sort: "update_time DESC",
      });

      const items = actJson.data ?? [];
      totalFetched += items.length;

      for (const act of items) {
        const actId = typeof act.id === "number" ? act.id : undefined;
        if (actId && seen.has(actId)) continue;
        if (actId) seen.add(actId);

        const uid = extractId(act.assigned_to_user_id) ?? extractId(act.user_id);
        if (!uid) continue;

        const doneYmd = doneDateToYmdSP(act.marked_as_done_time);
        if (doneYmd) validDoneField += 1;
        if (doneYmd !== today) continue;
        matchedToday += 1;

        const mustFilterActive = activeIds.size > 0;
        if (mustFilterActive && !activeIds.has(uid)) {
          droppedByActive += 1;
          continue;
        }

        filtered.push({
          ...act,
          assigned_to_user_id: uid,
          user_id: uid,
        });
      }

      if (!actJson.additional_data?.pagination?.more_items_in_collection) break;
      actStart += ACT_LIMIT;
    }

    const result = {
      success: true,
      data: filtered,
      additional_data: { pagination: { more_items_in_collection: false } },
      meta: {
        today,
        total: filtered.length,
        activeUsers: activeIds.size,
        debug: {
          totalFetched,
          validDoneField,
          matchedToday,
          droppedByActive,
        },
      },
    };

    if (!debug) {
      cache.set(cacheKey, { data: result, expira: Date.now() + TTL_MS });
    }

    return NextResponse.json(result);
  } catch (e) {
    return NextResponse.json(
      { success: false, error: e instanceof Error ? e.message : "Erro desconhecido" },
      { status: 500 }
    );
  }
}