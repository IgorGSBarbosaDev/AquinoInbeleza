import { useEffect, useState } from "react";
import { Card, CardHeader, CardContent, CardDescription } from "./components/ui/card.jsx";
import "./public-pages.css";

// Página pública acessada pelo link próprio do barbeiro.
const GAS_URL = import.meta.env.VITE_GAS_URL || "";
const currency = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });
const months = new Intl.DateTimeFormat("pt-BR", { month: "long", year: "numeric", timeZone: "UTC" });

function periodLabel(period) {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(period)) return period;
  return months.format(new Date(period + "-01T12:00:00Z"));
}

export default function BarberView() {
  const token = new URLSearchParams(window.location.search).get("b");
  const [view, setView] = useState({ status: "loading" });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!GAS_URL || !token) return;
    const request = new AbortController();
    const params = new URLSearchParams({ action: "metaBarbeiro", b: token });
    fetch(GAS_URL + "?" + params, { signal: request.signal })
      .then((response) => {
        if (!response.ok) throw new Error("Falha de conexão");
        return response.json();
      })
      .then((data) => {
        if (request.signal.aborted) return;
        setView(data?.success ? { status: "ready", data } : { status: "invalid" });
      })
      .catch(() => { if (!request.signal.aborted) setView({ status: "failed" }); });
    return () => request.abort();
  }, [attempt, token]);

  const status = !GAS_URL ? "unconfigured" : !token ? "invalid" : view.status;
  const data = view.data;
  const states = {
    unconfigured: ["Painel indisponível", "A barbearia ainda não configurou este painel."],
    invalid: ["Link indisponível", "Peça um novo link à administração da barbearia."],
    loading: ["Carregando seu painel", "Buscando o resultado do mês."],
    failed: ["Falha de conexão", "Não foi possível carregar o resultado do mês."],
  };

  return (
    <main className="aq-barber" aria-busy={status === "loading"}>
      <div className="aq-barber-inner">
        <header className="aq-barber-header">
          <div className="aq-barber-brand">
            <img src="/logo-a.png" alt="" width="44" height="44" />
            <div><strong>{data?.barbearia || "AQUINO"}</strong><span>Painel do barbeiro</span></div>
          </div>
          {status === "ready" && <span className="aq-barber-period">{periodLabel(data.mes)}</span>}
        </header>
        {status === "ready" ? <BarberSummary data={data} /> : (
          <Card className="aq-barber-state" role="status">
            <CardHeader>
              <h1>{states[status][0]}</h1>
              <CardDescription>{states[status][1]}</CardDescription>
            </CardHeader>
            {status === "failed" && <CardContent>
              <button type="button" className="aq-barber-retry" onClick={() => {
                setView({ status: "loading" });
                setAttempt((value) => value + 1);
              }}>Tentar novamente</button>
            </CardContent>}
          </Card>
        )}
      </div>
    </main>
  );
}

function BarberSummary({ data }) {
  const pct = Number(data.pct) || 0;
  const levels = Array.isArray(data.niveis) ? [...data.niveis].sort((a, b) => a.pct - b.pct) : [];
  return (
    <>
      <h1 className="aq-barber-name">{data.barbeiro}</h1>
      <div className="aq-barber-grid">
        <Card>
          <CardHeader>
            <h2>Faturamento do mês</h2>
            {data.nivel && <span className="aq-barber-level">Nível {data.nivel}</span>}
          </CardHeader>
          <CardContent>
            <div className="aq-barber-revenue">
              <strong>{currency.format(data.faturado)}</strong>
              <span>{data.meta ? "Meta de " + currency.format(data.meta) : "Meta ainda não definida"}</span>
            </div>
            {data.meta > 0 && <div className="aq-barber-progress">
              <progress aria-label="Progresso da meta do mês" max="100" value={Math.min(100, Math.max(0, pct))} />
              <span>{pct}% da meta</span>
            </div>}
            <dl className="aq-barber-stats">
              <div><dt>Atendimentos</dt><dd>{data.atendimentos}</dd></div>
              <div><dt>Posição</dt><dd>{data.posicao}ª de {data.totalBarbeiros}</dd></div>
            </dl>
            {data.mensagem && <p className="aq-barber-message">{data.mensagem}</p>}
          </CardContent>
        </Card>
        {levels.length > 0 && <Card>
          <CardHeader>
            <h2>Níveis e prêmios</h2>
          </CardHeader>
          <CardContent>
            <ul className="aq-barber-levels">
              {levels.map((level) => (
                <li key={level.nome} data-current={level.nome === data.nivel || undefined}>
                  <span><strong>{level.nome}</strong><small>{level.pct}% da meta</small></span>
                  <span>{data.premios?.[level.nome] || "—"}</span>
                </li>
              ))}
            </ul>
            {data.proximoNivel && <p className="aq-barber-next">
              Faltam <strong>{currency.format(data.proximoNivel.faltaR)}</strong> para o nível {data.proximoNivel.nome}.
            </p>}
          </CardContent>
        </Card>}
      </div>
    </>
  );
}
