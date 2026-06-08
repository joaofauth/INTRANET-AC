"use client";

import { useState, useEffect, useCallback, useRef } from "react";

interface PipeActivity {
  id: number;
  user_id: number;
  owner_name: string;
  type: string;
  done: boolean;
  due_date: string;
  assigned_to_user_id: number;
}

interface AssessorStats {
  userId: number;
  nome: string;
  r1: number;
  r2: number;
  r3: number;
  r2x1: number;
  ligProspeccao: number;
  ligRelacionamento: number;
  presencial: number;
  outros: number;
  totalAtividades: number;
  totalPontos: number;
}

const PONTOS: Record<string, number> = {
  meeting: 3,
  r21: 3,
  reuniao_relacionamento: 3,
  call: 1,
  ligacao_de_relacionamento: 1,
  reuniao_presencial: 5,
  presencial___relacionament: 5,
  r2x1: 2,
};

const TIPO_CAMPO: Record<
  string,
  keyof Omit<AssessorStats, "userId" | "nome" | "totalAtividades" | "totalPontos">
> = {
  meeting: "r1",
  r21: "r2",
  reuniao_relacionamento: "r3",
  call: "ligProspeccao",
  ligacao_de_relacionamento: "ligRelacionamento",
  reuniao_presencial: "presencial",
  presencial___relacionament: "presencial",
  r2x1: "r2x1",
};

const TIPOS_IGNORADOS = new Set(["tentativa_de_ligacao1", "bolo", "task"]);

const CORES = {
  r1: "#89D4C8",
  r2: "#5BA4CF",
  r3: "#7EB8D4",
  r2x1: "#60A5FA",
  ligProspeccao: "#F6A623",
  ligRelacionamento: "#EF8C38",
  presencial: "#A78BFA",
  outros: "#4B5563",
};

const LABELS = {
  r1: "R1",
  r2: "R2",
  r3: "R3",
  r2x1: "R2x1",
  ligProspeccao: "Lig. Prospecção",
  ligRelacionamento: "Lig. Relacionamento",
  presencial: "Presencial",
  outros: "Outros",
};

const STACK_ORDER: Array<keyof typeof CORES> = [
  "outros",
  "presencial",
  "ligRelacionamento",
  "ligProspeccao",
  "r3",
  "r2x1",
  "r2",
  "r1",
];

function getWeekRange(offset: number) {
  const now = new Date();
  const day = now.getDay();
  const diffToMonday = day === 0 ? -6 : 1 - day;
  const monday = new Date(now);
  monday.setDate(now.getDate() + diffToMonday + offset * 7);
  const sunday = new Date(monday);
  sunday.setDate(monday.getDate() + 6);
  const fmt = (d: Date) => d.toISOString().split("T")[0];
  const fmtBR = (d: Date) =>
    d.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" });
  return {
    start: fmt(monday),
    end: fmt(sunday),
    label:
      offset === 0
        ? "Esta semana"
        : offset === -1
        ? "Semana passada"
        : `${fmtBR(monday)} – ${fmtBR(sunday)}`,
  };
}

interface Props {
  tvMode?: boolean;
}

export default function IntensidadeDashboard({ tvMode = false }: Props) {
  const [stats, setStats] = useState<AssessorStats[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [weekOffset, setWeekOffset] = useState(-1);
  const [sortBy, setSortBy] = useState<"pontos" | "atividades">("pontos");
  const [tooltip, setTooltip] = useState<{
    x: number;
    y: number;
    data: AssessorStats;
  } | null>(null);
  const [hoveredId, setHoveredId] = useState<number | null>(null);
  const [lastUpdate, setLastUpdate] = useState<Date | null>(null);
  const tooltipRef = useRef<HTMLDivElement>(null);

  const week = getWeekRange(weekOffset);

  const fetchAll = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const all: PipeActivity[] = [];
      let start = 0;
      while (true) {
        const url = new URL("/api/pipedrive", window.location.origin);
        url.searchParams.set("start", String(start));
        url.searchParams.set("start_date", week.start);
        url.searchParams.set("end_date", week.end);

        const res = await fetch(url.toString());
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const json = await res.json();
        if (!json.success) throw new Error(json.error || "Erro na API Pipedrive");

        all.push(...(json.data || []));
        if (!json.additional_data?.pagination?.more_items_in_collection) break;
        start += 500;
      }

      const map = new Map<number, AssessorStats>();
      for (const act of all) {
        const uid = act.assigned_to_user_id || act.user_id;
        if (!map.has(uid)) {
          map.set(uid, {
            userId: uid,
            nome: act.owner_name || `Usuário ${uid}`,
            r1: 0,
            r2: 0,
            r3: 0,
            r2x1: 0,
            ligProspeccao: 0,
            ligRelacionamento: 0,
            presencial: 0,
            outros: 0,
            totalAtividades: 0,
            totalPontos: 0,
          });
        }
        const s = map.get(uid)!;
        const campo = TIPO_CAMPO[act.type];
        const pontos = PONTOS[act.type] ?? 0;

        if (campo) {
          (s[campo] as number)++;
          s.totalPontos += pontos;
          s.totalAtividades++;
        } else if (!TIPOS_IGNORADOS.has(act.type)) {
          s.outros++;
          s.totalAtividades++;
        }
      }

      const sorted = Array.from(map.values())
        .filter((s) => s.totalAtividades > 0)
        .sort((a, b) => b.totalPontos - a.totalPontos);

      setStats(sorted);
      setLastUpdate(new Date());
    } catch (e) {
      setError(e instanceof Error ? e.message : "Erro desconhecido");
    } finally {
      setLoading(false);
    }
  }, [week.start, week.end]);

  useEffect(() => {
    fetchAll();
  }, [fetchAll]);

  useEffect(() => {
    if (!tvMode) return;
    const interval = setInterval(() => fetchAll(), 5 * 60 * 1000);
    return () => clearInterval(interval);
  }, [tvMode, fetchAll]);

  const sorted = [...stats].sort((a, b) =>
    sortBy === "pontos"
      ? b.totalPontos - a.totalPontos
      : b.totalAtividades - a.totalAtividades
  );

  const maxVal = Math.max(
    ...sorted.map((s) =>
      sortBy === "pontos" ? s.totalPontos : s.totalAtividades
    ),
    1
  );

  const totalPontos = stats.reduce((s, a) => s + a.totalPontos, 0);
  const totalAtvs = stats.reduce((s, a) => s + a.totalAtividades, 0);
  const firstName = (n: string) => n.split(" ")[0];

  const tv = tvMode;
  const barH = tv ? 280 : 220;
  const chartH = tv ? 320 : 260;

  return (
    <div
      style={{
        fontFamily: "'Inter', system-ui, sans-serif",
        background: "#0D0F14",
        minHeight: "100vh",
        color: "#E2E8F0",
        padding: tv ? 32 : 24,
      }}
    >
      {/* Cabeçalho */}
      <div
        style={{
          display: "flex",
          alignItems: "flex-start",
          justifyContent: "space-between",
          flexWrap: "wrap",
          gap: 16,
          marginBottom: 28,
        }}
      >
        <div>
          <h1
            style={{
              margin: 0,
              fontSize: tv ? 26 : 20,
              fontWeight: 700,
              letterSpacing: "-0.4px",
              color: "#F8FAFC",
            }}
          >
            Intensidade do Time
          </h1>
          <p style={{ margin: "3px 0 0", fontSize: 13, color: "#475569" }}>
            {week.label} · {week.start} → {week.end}
            {lastUpdate && (
              <span style={{ marginLeft: 12, color: "#334155" }}>
                · Atualizado às{" "}
                {lastUpdate.toLocaleTimeString("pt-BR", {
                  hour: "2-digit",
                  minute: "2-digit",
                })}
              </span>
            )}
          </p>
        </div>

        {!tv && (
          <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
            {([-1, 0] as const).map((off) => {
              const w = getWeekRange(off);
              return (
                <button
                  key={off}
                  onClick={() => setWeekOffset(off)}
                  style={{
                    padding: "6px 14px",
                    borderRadius: 8,
                    fontSize: 12,
                    cursor: "pointer",
                    border:
                      weekOffset === off
                        ? "1px solid #3B82F6"
                        : "1px solid #1E293B",
                    background:
                      weekOffset === off ? "#1E3A5F" : "transparent",
                    color: weekOffset === off ? "#93C5FD" : "#475569",
                    fontWeight: weekOffset === off ? 600 : 400,
                  }}
                >
                  {w.label}
                </button>
              );
            })}
            <button
              onClick={fetchAll}
              disabled={loading}
              style={{
                padding: "6px 12px",
                borderRadius: 8,
                fontSize: 12,
                cursor: loading ? "not-allowed" : "pointer",
                border: "1px solid #1E293B",
                background: "transparent",
                color: loading ? "#1E293B" : "#475569",
              }}
            >
              {loading ? "..." : "↺"}
            </button>
          </div>
        )}

        {tv && loading && (
          <span style={{ fontSize: 13, color: "#334155" }}>
            Atualizando...
          </span>
        )}
      </div>

      {/* KPIs */}
      {!loading && stats.length > 0 && (
        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fit, minmax(140px, 1fr))",
            gap: 12,
            marginBottom: 24,
          }}
        >
          {[
            { label: "Total de pontos", value: totalPontos, accent: "#3B82F6" },
            {
              label: "Total de atividades",
              value: totalAtvs,
              accent: "#10B981",
            },
            {
              label: "Assessores ativos",
              value: stats.length,
              accent: "#8B5CF6",
            },
            {
              label: "Média de pontos",
              value: Math.round(totalPontos / stats.length),
              accent: "#F59E0B",
            },
          ].map(({ label, value, accent }) => (
            <div
              key={label}
              style={{
                background: "#131720",
                border: "1px solid #1E293B",
                borderRadius: 10,
                padding: tv ? "18px 20px" : "14px 16px",
              }}
            >
              <p
                style={{
                  margin: 0,
                  fontSize: 11,
                  color: "#475569",
                  textTransform: "uppercase",
                  letterSpacing: "0.5px",
                }}
              >
                {label}
              </p>
              <p
                style={{
                  margin: "6px 0 0",
                  fontSize: tv ? 34 : 26,
                  fontWeight: 700,
                  color: accent,
                  letterSpacing: "-0.5px",
                }}
              >
                {value}
              </p>
            </div>
          ))}
        </div>
      )}

      {/* Controles de ordenação + legenda */}
      {!loading && stats.length > 0 && (
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: 8,
            marginBottom: 16,
            flexWrap: "wrap",
          }}
        >
          {!tv && (
            <>
              <span style={{ fontSize: 12, color: "#475569" }}>
                Ordenar por:
              </span>
              {(["pontos", "atividades"] as const).map((v) => (
                <button
                  key={v}
                  onClick={() => setSortBy(v)}
                  style={{
                    padding: "4px 12px",
                    borderRadius: 20,
                    fontSize: 12,
                    cursor: "pointer",
                    border:
                      sortBy === v
                        ? "1px solid #3B82F6"
                        : "1px solid #1E293B",
                    background: sortBy === v ? "#1E3A5F" : "transparent",
                    color: sortBy === v ? "#93C5FD" : "#475569",
                  }}
                >
                  {v === "pontos" ? "Pontos" : "Atividades"}
                </button>
              ))}
            </>
          )}
          <div
            style={{
              marginLeft: tv ? 0 : "auto",
              display: "flex",
              gap: 12,
              flexWrap: "wrap",
            }}
          >
            {(Object.keys(CORES) as Array<keyof typeof CORES>)
              .filter((t) => t !== "outros" || stats.some((s) => s.outros > 0))
              .map((t) => (
                <div
                  key={t}
                  style={{ display: "flex", alignItems: "center", gap: 5 }}
                >
                  <span
                    style={{
                      width: 8,
                      height: 8,
                      borderRadius: 2,
                      background: CORES[t],
                      flexShrink: 0,
                    }}
                  />
                  <span style={{ fontSize: 11, color: "#475569" }}>
                    {LABELS[t]}
                  </span>
                </div>
              ))}
          </div>
        </div>
      )}

      {/* Loading */}
      {loading && (
        <div
          style={{
            height: 280,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            color: "#334155",
            fontSize: 14,
          }}
        >
          Carregando atividades...
        </div>
      )}

      {/* Erro */}
      {error && (
        <div
          style={{
            background: "#1A0A0A",
            border: "1px solid #7F1D1D",
            borderRadius: 10,
            padding: "14px 18px",
            color: "#FCA5A5",
            fontSize: 13,
            marginBottom: 20,
          }}
        >
          <strong>Erro:</strong> {error}
          {!tv && (
            <button
              onClick={fetchAll}
              style={{
                marginLeft: 10,
                background: "transparent",
                border: "1px solid #7F1D1D",
                color: "#FCA5A5",
                borderRadius: 6,
                padding: "2px 10px",
                cursor: "pointer",
                fontSize: 11,
              }}
            >
              Tentar novamente
            </button>
          )}
        </div>
      )}

      {/* Gráfico */}
      {!loading && sorted.length > 0 && (
        <div
          style={{
            background: "#131720",
            border: "1px solid #1E293B",
            borderRadius: 12,
            padding: tv ? "28px 24px 16px" : "24px 20px 12px",
            marginBottom: 20,
            overflowX: "auto",
          }}
        >
          <div
            style={{
              display: "flex",
              alignItems: "flex-end",
              gap: tv ? 8 : 6,
              minWidth: sorted.length * (tv ? 64 : 52),
              height: chartH,
            }}
          >
            {sorted.map((s) => {
              const val =
                sortBy === "pontos" ? s.totalPontos : s.totalAtividades;
              const h = Math.max(
                Math.round((val / maxVal) * barH),
                val > 0 ? 4 : 0
              );
              const isHovered = hoveredId === s.userId;

              return (
                <div
                  key={s.userId}
                  style={{
                    display: "flex",
                    flexDirection: "column",
                    alignItems: "center",
                    flex: `1 0 ${tv ? "56px" : "44px"}`,
                    maxWidth: tv ? 90 : 70,
                    cursor: tv ? "default" : "pointer",
                  }}
                  onMouseEnter={
                    tv
                      ? undefined
                      : (e) => {
                          setHoveredId(s.userId);
                          setTooltip({
                            x: e.clientX,
                            y: e.clientY,
                            data: s,
                          });
                        }
                  }
                  onMouseMove={
                    tv
                      ? undefined
                      : (e) =>
                          setTooltip((p) =>
                            p ? { ...p, x: e.clientX, y: e.clientY } : null
                          )
                  }
                  onMouseLeave={
                    tv
                      ? undefined
                      : () => {
                          setHoveredId(null);
                          setTooltip(null);
                        }
                  }
                >
                  <span
                    style={{
                      fontSize: tv ? 14 : 11,
                      fontWeight: 700,
                      color: isHovered ? "#F8FAFC" : "#334155",
                      marginBottom: 4,
                      transition: "color 0.1s",
                    }}
                  >
                    {val}
                  </span>
                  <div
                    style={{
                      width: "100%",
                      height: h,
                      display: "flex",
                      flexDirection: "column-reverse",
                      borderRadius: "5px 5px 0 0",
                      overflow: "hidden",
                      opacity:
                        !tv && hoveredId !== null && !isHovered ? 0.3 : 1,
                      transition: "opacity 0.15s",
                    }}
                  >
                    {sortBy === "atividades" ? (
                      STACK_ORDER.map((t) => {
                        const cnt = s[t as keyof AssessorStats] as number;
                        if (!cnt) return null;
                        return (
                          <div
                            key={t}
                            style={{
                              width: "100%",
                              height: Math.max(
                                Math.round((cnt / maxVal) * barH),
                                2
                              ),
                              minHeight: 2,
                              background: CORES[t],
                              flexShrink: 0,
                            }}
                          />
                        );
                      })
                    ) : (
                      <div
                        style={{
                          width: "100%",
                          height: "100%",
                          background: isHovered ? "#5BADFF" : "#3B82F6",
                          transition: "background 0.15s",
                        }}
                      />
                    )}
                  </div>
                  <span
                    style={{
                      fontSize: tv ? 13 : 10,
                      color: isHovered ? "#CBD5E1" : "#475569",
                      marginTop: 8,
                      textAlign: "center",
                      lineHeight: 1.2,
                      maxWidth: tv ? 72 : 54,
                      overflow: "hidden",
                      textOverflow: "ellipsis",
                      whiteSpace: "nowrap",
                      transition: "color 0.1s",
                    }}
                  >
                    {firstName(s.nome)}
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Tabela */}
      {!loading && sorted.length > 0 && (
        <div
          style={{
            background: "#131720",
            border: "1px solid #1E293B",
            borderRadius: 12,
            overflow: "hidden",
          }}
        >
          <div style={{ overflowX: "auto" }}>
            <table
              style={{
                width: "100%",
                borderCollapse: "collapse",
                fontSize: tv ? 14 : 12,
              }}
            >
              <thead>
                <tr style={{ background: "#0D0F14" }}>
                  {[
                    "#",
                    "Assessor",
                    "R1",
                    "R2",
                    "R3",
                    "R2x1",
                    "Lig. Prosp.",
                    "Lig. Rel.",
                    "Presencial",
                    "Atividades",
                    "Pontos",
                  ].map((h) => (
                    <th
                      key={h}
                      style={{
                        padding: tv ? "14px 18px" : "10px 14px",
                        textAlign:
                          h === "Assessor" || h === "#" ? "left" : "center",
                        fontSize: tv ? 12 : 11,
                        fontWeight: 600,
                        color: "#334155",
                        textTransform: "uppercase",
                        letterSpacing: "0.4px",
                        whiteSpace: "nowrap",
                        borderBottom: "1px solid #1E293B",
                      }}
                    >
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {sorted.map((s, i) => (
                  <tr
                    key={s.userId}
                    style={{
                      borderTop: "1px solid #0D0F14",
                      background:
                        i % 2 === 0 ? "transparent" : "#0D0F1466",
                    }}
                  >
                    <td
                      style={{
                        padding: tv ? "12px 18px" : "9px 14px",
                        color: "#334155",
                        fontSize: tv ? 13 : 11,
                      }}
                    >
                      {i + 1}
                    </td>
                    <td
                      style={{
                        padding: tv ? "12px 18px" : "9px 14px",
                        fontWeight: 500,
                        color: "#CBD5E1",
                        whiteSpace: "nowrap",
                      }}
                    >
                      {s.nome}
                    </td>
                    {(
                      [
                        "r1",
                        "r2",
                        "r3",
                        "r2x1",
                        "ligProspeccao",
                        "ligRelacionamento",
                        "presencial",
                      ] as const
                    ).map((campo) => (
                      <td
                        key={campo}
                        style={{
                          padding: tv ? "12px 18px" : "9px 14px",
                          textAlign: "center",
                          whiteSpace: "nowrap",
                        }}
                      >
                        {(s[campo] as number) > 0 ? (
                          <span
                            style={{
                              color: CORES[campo as keyof typeof CORES],
                              fontWeight: 600,
                            }}
                          >
                            {s[campo] as number}
                          </span>
                        ) : (
                          <span style={{ color: "#1E293B" }}>–</span>
                        )}
                      </td>
                    ))}
                    <td
                      style={{
                        padding: tv ? "12px 18px" : "9px 14px",
                        textAlign: "center",
                        color: "#64748B",
                      }}
                    >
                      {s.totalAtividades}
                    </td>
                    <td
                      style={{
                        padding: tv ? "12px 18px" : "9px 14px",
                        textAlign: "center",
                        fontWeight: 700,
                        color: "#3B82F6",
                        fontSize: tv ? 16 : 12,
                      }}
                    >
                      {s.totalPontos}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {!loading && sorted.length === 0 && !error && (
        <div
          style={{
            textAlign: "center",
            padding: "80px 20px",
            color: "#334155",
            fontSize: 13,
          }}
        >
          Nenhuma atividade pontuada no período.
        </div>
      )}

      {/* Tooltip */}
      {!tv && tooltip && (
        <div
          ref={tooltipRef}
          style={{
            position: "fixed",
            left: tooltip.x + 14,
            top: tooltip.y - 14,
            background: "#1E293B",
            border: "1px solid #334155",
            borderRadius: 10,
            padding: "12px 16px",
            fontSize: 12,
            color: "#CBD5E1",
            zIndex: 9999,
            pointerEvents: "none",
            minWidth: 200,
            boxShadow: "0 8px 32px rgba(0,0,0,0.5)",
          }}
        >
          <p
            style={{
              margin: "0 0 10px",
              fontWeight: 700,
              fontSize: 13,
              color: "#F8FAFC",
            }}
          >
            {tooltip.data.nome}
          </p>
          {(
            [
              ["R1 (3pts)", "r1", 3],
              ["R2 (3pts)", "r2", 3],
              ["R3 (3pts)", "r3", 3],
              ["R2x1 (2pts)", "r2x1", 2],
              ["Lig. Prospecção (1pt)", "ligProspeccao", 1],
              ["Lig. Relacionamento (1pt)", "ligRelacionamento", 1],
              ["Presencial (5pts)", "presencial", 5],
            ] as [string, keyof AssessorStats, number][]
          ).map(([label, campo, pts]) => {
            const cnt = tooltip.data[campo] as number;
            if (!cnt) return null;
            return (
              <div
                key={campo}
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  gap: 16,
                  marginBottom: 4,
                }}
              >
                <span style={{ color: "#64748B" }}>{label}</span>
                <span
                  style={{
                    color: CORES[campo as keyof typeof CORES],
                    fontWeight: 600,
                  }}
                >
                  {cnt} × {pts} = {cnt * pts}
                </span>
              </div>
            );
          })}
          <div
            style={{
              borderTop: "1px solid #1E293B",
              marginTop: 10,
              paddingTop: 10,
              display: "flex",
              justifyContent: "space-between",
            }}
          >
            <span style={{ color: "#94A3B8" }}>Total de pontos</span>
            <span
              style={{ fontWeight: 700, color: "#3B82F6", fontSize: 14 }}
            >
              {tooltip.data.totalPontos}
            </span>
          </div>
        </div>
      )}
    </div>
  );
}