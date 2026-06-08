"use client";

import { useState, useEffect, useCallback } from "react";

interface PipeActivity {
  id: number;
  user_id?: number;
  owner_name?: string;
  type: string;
  assigned_to_user_id?: number;
}

interface AssessorStats {
  userId: number;
  nome: string;
  r1: number;
  r2: number;
  r3: number;
  ligProspeccao: number;
  ligRelacionamento: number;
  presencial: number;
  totalAtividades: number;
  totalPontos: number;
  agendamentos: number;
}

type CampoContavel =
  | "r1"
  | "r2"
  | "r3"
  | "ligProspeccao"
  | "ligRelacionamento"
  | "presencial";

const PONTOS: Record<string, number> = {
  meeting: 3,
  r21: 3,
  reuniao_relacionamento: 3,
  call: 1,
  ligacao_de_relacionamento: 1,
  reuniao_presencial: 5,
  presencial___relacionament: 5,
};

const TIPO_CAMPO: Record<string, CampoContavel> = {
  meeting: "r1",
  r21: "r2",
  reuniao_relacionamento: "r3",
  call: "ligProspeccao",
  ligacao_de_relacionamento: "ligRelacionamento",
  reuniao_presencial: "presencial",
  presencial___relacionament: "presencial",
};

const TIPOS_IGNORADOS = new Set(["tentativa_de_ligacao1", "bolo", "task", "r2x1"]);
const AGENDAMENTOS = new Set<CampoContavel>(["r1", "r2"]); // R3 não conta

const GOLD = "#C29B62";
const DARK = "#1A1A1A";
const CARD_BG = "#212121";
const BORDER = "#2C2C2C";
const WHITE = "#FFFFFF";
const GRAY = "#A0A0A0";
const RED = "#C0392B";
const BLUE = "#4A90D9";
const medals = ["🥇", "🥈", "🥉", "4°", "5°"];

function useClock() {
  const [time, setTime] = useState("");

  useEffect(() => {
    const tick = () =>
      setTime(
        new Date().toLocaleTimeString("pt-BR", {
          hour: "2-digit",
          minute: "2-digit",
          second: "2-digit",
        })
      );

    tick();
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, []);

  return time;
}

function shortName(nome: string) {
  const parts = nome.trim().split(" ");
  if (parts.length === 1) return parts[0];
  return `${parts[0]} ${parts[parts.length - 1]}`;
}

function TopCard({
  title,
  subtitle,
  accent,
  list,
  valueKey,
  emptyMsg,
}: {
  title: string;
  subtitle: string;
  accent: string;
  list: AssessorStats[];
  valueKey: "totalPontos" | "agendamentos";
  emptyMsg: string;
}) {
  const max = Math.max(...list.map((s) => s[valueKey]), 1);

  return (
    <div
      style={{
        background: CARD_BG,
        border: `1px solid ${BORDER}`,
        borderRadius: 16,
        padding: "28px 24px",
        flex: 1,
        minWidth: 0,
      }}
    >
      <div style={{ marginBottom: 24 }}>
        <p
          style={{
            margin: 0,
            fontSize: 10,
            color: GRAY,
            textTransform: "uppercase",
            letterSpacing: "2px",
          }}
        >
          {subtitle}
        </p>
        <h2
          style={{
            margin: "6px 0 0",
            fontSize: 20,
            fontWeight: 700,
            color: accent,
            fontFamily: "'Playfair Display', serif",
          }}
        >
          {title}
        </h2>
        <div style={{ width: 32, height: 2, background: accent, borderRadius: 2, marginTop: 10, opacity: 0.5 }} />
      </div>

      {list.length === 0 ? (
        <p style={{ color: GRAY, fontSize: 13, fontStyle: "italic" }}>{emptyMsg}</p>
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
          {list.map((s, i) => {
            const val = s[valueKey];
            const pct = Math.max((val / max) * 100, val > 0 ? 3 : 0);

            return (
              <div key={s.userId}>
                <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 6 }}>
                  <span style={{ fontSize: 13, color: WHITE, display: "flex", alignItems: "center", gap: 8 }}>
                    <span style={{ fontSize: 16 }}>{medals[i]}</span>
                    {shortName(s.nome)}
                  </span>
                  <span style={{ fontSize: 13, fontWeight: 700, color: accent }}>{val}</span>
                </div>
                <div style={{ height: 4, background: "#2C2C2C", borderRadius: 2 }}>
                  <div
                    style={{
                      height: "100%",
                      width: `${pct}%`,
                      background: accent,
                      borderRadius: 2,
                      transition: "width 0.4s ease",
                    }}
                  />
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

export default function TopDashboard() {
  const [stats, setStats] = useState<AssessorStats[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [lastUpdate, setLastUpdate] = useState<Date | null>(null);
  const clock = useClock();

  const fetchAll = useCallback(async () => {
    setLoading(true);
    setError(null);

    try {
      // debug=1 para inspecionar por que vem vazio
      const res = await fetch("/api/pipedrive?refresh=1&debug=1", { cache: "no-store" });
      const json = await res.json();

      // útil para diagnóstico imediato
      console.log("[TopDashboard] /api/pipedrive meta:", json?.meta);
      console.log("[TopDashboard] qtd atividades:", Array.isArray(json?.data) ? json.data.length : 0);

      if (!json?.success && json?.error) {
        throw new Error(json.error);
      }

      const activities: PipeActivity[] = Array.isArray(json?.data) ? json.data : [];
      const map = new Map<number, AssessorStats>();

      for (const act of activities) {
        const uid = act.assigned_to_user_id ?? act.user_id;
        if (!uid) continue;

        if (!map.has(uid)) {
          map.set(uid, {
            userId: uid,
            nome: act.owner_name || `Usuário ${uid}`,
            r1: 0,
            r2: 0,
            r3: 0,
            ligProspeccao: 0,
            ligRelacionamento: 0,
            presencial: 0,
            totalAtividades: 0,
            totalPontos: 0,
            agendamentos: 0,
          });
        }

        const s = map.get(uid)!;
        const campo = TIPO_CAMPO[act.type];
        const pts = PONTOS[act.type] ?? 0;

        if (campo) {
          s[campo] += 1;
          s.totalPontos += pts;
          s.totalAtividades += 1;
          if (AGENDAMENTOS.has(campo)) s.agendamentos += 1;
        } else if (!TIPOS_IGNORADOS.has(act.type)) {
          s.totalAtividades += 1;
        }
      }

      setStats(Array.from(map.values()).filter((s) => s.totalAtividades > 0));
      setLastUpdate(new Date());
    } catch (e) {
      setError(e instanceof Error ? e.message : "Erro desconhecido");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchAll();
    const id = setInterval(fetchAll, 15 * 60 * 1000);
    return () => clearInterval(id);
  }, [fetchAll]);

  const top5Pontos = [...stats].sort((a, b) => b.totalPontos - a.totalPontos).slice(0, 5);
  const top5Agendamentos = [...stats]
    .filter((s) => s.agendamentos > 0)
    .sort((a, b) => b.agendamentos - a.agendamentos)
    .slice(0, 5);
  const top5Pior = [...stats].sort((a, b) => a.totalPontos - b.totalPontos).slice(0, 5);

  const hoje = new Date().toLocaleDateString("pt-BR", {
    weekday: "long",
    day: "2-digit",
    month: "long",
    year: "numeric",
  });

  return (
    <>
      <style>{`
        @import url('https://fonts.googleapis.com/css2?family=Playfair+Display:wght@700&family=Lato:wght@400;500;700&display=swap');
        * { box-sizing: border-box; margin: 0; padding: 0; }
        body { background: #1A1A1A; }
      `}</style>

      <div style={{ fontFamily: "Lato, sans-serif", background: DARK, minHeight: "100vh", color: WHITE, padding: "32px 28px" }}>
        <div style={{ display: "flex", alignItems: "flex-end", justifyContent: "space-between", marginBottom: 24, flexWrap: "wrap", gap: 12 }}>
          <div>
            <p style={{ fontSize: 11, color: GRAY, textTransform: "uppercase", letterSpacing: "2px" }}>
              Aplicação Certa · Resultado do dia
            </p>
            <h1
              style={{
                fontSize: 30,
                fontWeight: 700,
                color: WHITE,
                fontFamily: "'Playfair Display', serif",
                letterSpacing: "-0.5px",
                marginTop: 6,
              }}
            >
              Ranking do Time
            </h1>
          </div>

          <div style={{ textAlign: "right" }}>
            <p style={{ fontSize: 32, fontWeight: 700, color: GOLD, fontFamily: "'Playfair Display', serif", lineHeight: 1 }}>
              {clock}
            </p>
            <p style={{ fontSize: 12, color: GRAY, marginTop: 4 }}>{hoje}</p>
            {lastUpdate && (
              <p style={{ fontSize: 11, color: "#444", marginTop: 2 }}>
                atualizado às {lastUpdate.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}
              </p>
            )}
          </div>
        </div>

        <div style={{ height: 1, background: `linear-gradient(to right, ${GOLD}, transparent)`, marginBottom: 32, opacity: 0.35 }} />

        {loading && stats.length === 0 && (
          <div style={{ textAlign: "center", padding: "80px 0", color: GRAY, fontSize: 14 }}>
            Carregando dados do dia...
          </div>
        )}

        {error && (
          <div
            style={{
              background: "#1E0A0A",
              border: `1px solid ${RED}`,
              borderRadius: 10,
              padding: "14px 18px",
              color: RED,
              fontSize: 13,
              marginBottom: 24,
            }}
          >
            Erro: {error}{" "}
            <button
              onClick={fetchAll}
              style={{
                marginLeft: 10,
                background: "transparent",
                border: `1px solid ${RED}`,
                color: RED,
                borderRadius: 6,
                padding: "2px 10px",
                cursor: "pointer",
                fontSize: 11,
              }}
            >
              Tentar novamente
            </button>
          </div>
        )}

        {!loading && stats.length === 0 && !error && (
          <div style={{ textAlign: "center", padding: "80px 0", color: GRAY, fontSize: 14 }}>
            Nenhuma atividade registrada hoje ainda. Bora começar! 💪
          </div>
        )}

        {stats.length > 0 && (
          <div style={{ display: "flex", gap: 20, flexWrap: "wrap", alignItems: "flex-start" }}>
            <TopCard
              title="TOP 5 Intensidade"
              subtitle="Maior pontuação do dia"
              accent={GOLD}
              list={top5Pontos}
              valueKey="totalPontos"
              emptyMsg="Nenhuma atividade hoje."
            />
            <TopCard
              title="TOP 5 Agendamentos"
              subtitle="R1 · R2 realizados hoje"
              accent={BLUE}
              list={top5Agendamentos}
              valueKey="agendamentos"
              emptyMsg="Nenhum agendamento ainda."
            />
            <TopCard
              title="Precisa Acelerar"
              subtitle="Menor intensidade do dia"
              accent={RED}
              list={top5Pior}
              valueKey="totalPontos"
              emptyMsg="Todos voando hoje!"
            />
          </div>
        )}

        <div
          style={{
            marginTop: 40,
            paddingTop: 20,
            borderTop: `1px solid ${BORDER}`,
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            flexWrap: "wrap",
            gap: 8,
          }}
        >
          <p style={{ fontSize: 11, color: "#3A3A3A" }}>
            Dados via Pipedrive · Atualização automática a cada 15 minutos
          </p>
          <button
            onClick={fetchAll}
            disabled={loading}
            style={{
              background: "transparent",
              border: `1px solid ${BORDER}`,
              color: GRAY,
              borderRadius: 6,
              padding: "5px 14px",
              cursor: loading ? "not-allowed" : "pointer",
              fontSize: 11,
            }}
          >
            {loading ? "..." : "↺ Atualizar agora"}
          </button>
        </div>
      </div>
    </>
  );
}