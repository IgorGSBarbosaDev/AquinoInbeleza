import { useEffect, useRef, useState } from "react";
import {
  Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle,
} from "./components/ui/card.jsx";

const dias = ["Segunda", "Terça", "Quarta", "Quinta", "Sexta", "Sábado", "Domingo"];

function novoRecurso(horarios) {
  return {
    id:crypto.randomUUID(), versao:0, nome:"", capacidade:1, ativo:true, servicoIds:[],
    horarios:dias.map(dia => {
      const expediente = horarios.find(item => item.dia === dia);
      return {
        dia, fechado:!expediente || !!expediente.fechado,
        abre:/^\d{1,2}:\d{2}$/.test(expediente?.abre) ? expediente.abre.padStart(5, "0") : "",
        fecha:/^\d{1,2}:\d{2}$/.test(expediente?.fecha) ? expediente.fecha.padStart(5, "0") : "",
      };
    }),
  };
}

export default function ResourceSettings({ demo, loadResources, saveResource }) {
  const [catalogo, setCatalogo] = useState(null);
  const [consulta, setConsulta] = useState(0);
  const [erroConsulta, setErroConsulta] = useState("");
  const [form, setForm] = useState(null);
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState("");
  const [mensagem, setMensagem] = useState("");
  const novoButton = useRef(null);
  const isDemo = !!demo;
  const dados = demo || catalogo;

  useEffect(() => {
    if (isDemo) return;
    const controller = new AbortController();
    loadResources(controller.signal).then(response => {
      if (controller.signal.aborted) return;
      if (response?.success) setCatalogo(response);
      else setErroConsulta(response?.error || "Não foi possível carregar os recursos.");
    }).catch(() => {
      if (!controller.signal.aborted) setErroConsulta("Falha ao carregar os recursos. Tente novamente.");
    });
    return () => controller.abort();
  }, [isDemo, loadResources, consulta]);

  const refresh = () => {
    setCatalogo(null);
    setErroConsulta("");
    setMensagem("");
    setConsulta(value => value + 1);
  };
  const editar = recurso => {
    setForm(recurso);
    setErro("");
    setMensagem("");
  };
  const fechar = () => {
    const editButtonId = form.versao ? "editar-recurso-" + form.id : null;
    setForm(null);
    setErro("");
    requestAnimationFrame(() => {
      (document.getElementById(editButtonId || "") || novoButton.current)?.focus();
    });
  };
  const patch = campos => setForm(current => ({ ...current, ...campos }));
  const alterarExpediente = (dia, campos) => setForm(current => ({
    ...current,
    horarios:current.horarios.map(h => h.dia === dia ? { ...h, ...campos } : h),
  }));

  const salvar = async event => {
    event.preventDefault();
    if (salvando) return;
    const nome = form.nome.trim();
    const capacidade = Number(form.capacidade);
    const diaInvalido = form.horarios.find(h => !h.fechado && (!h.abre || !h.fecha || h.abre >= h.fecha));
    if (!nome || !Number.isSafeInteger(capacidade) || capacidade < 1 || diaInvalido) {
      setErro(diaInvalido
        ? diaInvalido.dia + " precisa ter um horário de fechamento posterior à abertura."
        : "Informe o nome e uma capacidade inteira maior que zero.");
      return;
    }

    setSalvando(true);
    setErro("");
    const recurso = {
      ...form, nome, capacidade,
      horarios:form.horarios.map(h => h.fechado ? { ...h, abre:"", fecha:"" } : h),
    };
    try {
      const response = await saveResource(recurso);
      if (!response?.success) {
        setErro(response?.error || "Não foi possível salvar o recurso. Tente novamente.");
        return;
      }
      if (!isDemo) setCatalogo(current => ({
        ...current,
        recursos:[...current.recursos.filter(item => item.id !== recurso.id), response.recurso],
      }));
      setMensagem(isDemo ? "Recurso salvo neste navegador." : "Recurso salvo no servidor.");
      fechar();
    } catch {
      setErro("Não foi possível confirmar o salvamento. Tente novamente.");
    } finally {
      setSalvando(false);
    }
  };

  const recursos = [...(dados?.recursos || [])].sort((a, b) =>
    Number(b.ativo) - Number(a.ativo) || a.nome.localeCompare(b.nome, "pt-BR"));

  return (
    <div className="aq-config-panel aq-resource-settings">
      {!form && <Card className="aq-config-card">
        <CardHeader>
          <div className="aq-config-card-heading">
            <CardTitle>Recursos</CardTitle>
            <CardDescription>Cadastre salas, cadeiras e equipamentos compartilhados.</CardDescription>
          </div>
          <CardAction className="aq-config-inline-actions">
            {!isDemo && <button className="aq-btn" type="button" disabled={!dados && !erroConsulta}
              onClick={refresh}>{erroConsulta ? "Tentar novamente" : "Atualizar lista"}</button>}
            <button className="aq-btn aq-primary" type="button" ref={novoButton} disabled={!dados}
              onClick={() => editar(novoRecurso(dados.horarios))}>Novo recurso</button>
          </CardAction>
        </CardHeader>
        <CardContent className="aq-config-card-content">
          {isDemo && <p className="aq-config-muted">Modo demonstração. O cadastro fica neste navegador. A alocação nas reservas exige conexão com o servidor.</p>}
          {erroConsulta && <p role="alert" className="aq-config-feedback" data-state="error">{erroConsulta}</p>}
          {!dados && !erroConsulta && <p role="status" className="aq-config-muted">Carregando recursos…</p>}
          {mensagem && <p role="status" className="aq-config-feedback" data-state="success">{mensagem}</p>}
          {dados && !recursos.length && <p className="aq-config-empty">Nenhum recurso cadastrado.</p>}
          {recursos.map(recurso => {
            const vinculados = dados.servicos.filter(s => recurso.servicoIds.includes(String(s.id)));
            return (
              <article className="aq-config-block-row aq-resource-row" key={recurso.id}>
                <div className="aq-config-block-copy">
                  <strong>{recurso.nome}</strong>
                  <span className="aq-config-muted">
                    {recurso.capacidade === 1 ? "1 reserva simultânea" : recurso.capacidade + " reservas simultâneas"}
                  </span>
                  <span className="aq-config-muted">{vinculados.map(s => s.nome).join(", ") || "Sem serviços vinculados"}</span>
                </div>
                <span className="aq-config-status" data-active={recurso.ativo}>{recurso.ativo ? "Ativo" : "Inativo"}</span>
                <button type="button" className="aq-btn" id={"editar-recurso-" + recurso.id} aria-label={"Editar " + recurso.nome}
                  onClick={() => editar(recurso)}>Editar</button>
              </article>
            );
          })}
        </CardContent>
      </Card>}

      {form && <Card className="aq-config-card">
        <CardHeader>
          <CardTitle>{form.versao ? "Editar recurso" : "Novo recurso"}</CardTitle>
        </CardHeader>
        <CardContent>
          <form onSubmit={salvar} className="aq-config-card-content">
            <fieldset disabled={salvando} className="aq-config-fieldset">
              <div className="aq-config-form-grid">
                <label className="aq-config-field">
                  <span>Nome</span>
                  <input autoFocus required maxLength={80} value={form.nome} onChange={e => patch({ nome:e.target.value })}/>
                </label>
                <label className="aq-config-field">
                  <span>Capacidade simultânea</span>
                  <input type="number" required min={1} step={1} value={form.capacidade} onChange={e => patch({ capacidade:e.target.value })}/>
                </label>
              </div>
              <label className="aq-config-checkbox">
                <input type="checkbox" checked={form.ativo} onChange={e => patch({ ativo:e.target.checked })}/>
                <span>Recurso ativo</span>
              </label>
              <fieldset className="aq-config-fieldset">
                <legend>Expediente semanal</legend>
                <div>
                  {form.horarios.map(h => (
                    <div className="aq-config-hours-row" key={h.dia}>
                      <strong className="aq-config-day">{h.dia}</strong>
                      <label className="aq-config-checkbox">
                        <input type="checkbox" checked={!h.fechado} aria-label={h.dia + " aberto"}
                          onChange={e => alterarExpediente(h.dia, { fechado:!e.target.checked })}/>
                        <span>{h.fechado ? "Fechado" : "Aberto"}</span>
                      </label>
                      {!h.fechado && <div className="aq-config-time-range">
                        <label className="aq-config-field">
                          <span>Abre</span>
                          <input type="time" required aria-label={h.dia + " abre"} value={h.abre}
                            onChange={e => alterarExpediente(h.dia, { abre:e.target.value })}/>
                        </label>
                        <label className="aq-config-field">
                          <span>Fecha</span>
                          <input type="time" required aria-label={h.dia + " fecha"} value={h.fecha}
                            onChange={e => alterarExpediente(h.dia, { fecha:e.target.value })}/>
                        </label>
                      </div>}
                    </div>
                  ))}
                </div>
              </fieldset>
              <fieldset className="aq-config-fieldset">
                <legend>Serviços compatíveis</legend>
                {!isDemo && <p className="aq-config-muted">A lista mostra os serviços salvos no servidor.</p>}
                {!dados.servicos.length && <p className="aq-config-muted">Cadastre serviços no catálogo para criar vínculos.</p>}
                <div className="aq-config-form-grid">
                  {dados.servicos.map(s => {
                    const id = String(s.id);
                    return (
                      <label className="aq-config-checkbox" key={id}>
                        <input type="checkbox" checked={form.servicoIds.includes(id)}
                          onChange={e => patch({ servicoIds:e.target.checked
                            ? [...form.servicoIds, id]
                            : form.servicoIds.filter(item => item !== id) })}/>
                        <span>{s.nome}{s.ativo === false && " (inativo)"}</span>
                      </label>
                    );
                  })}
                </div>
              </fieldset>
            </fieldset>
            {erro && <p role="alert" className="aq-config-feedback" data-state="error">{erro}</p>}
            <div className="aq-config-action-row">
              <button type="button" className="aq-btn" disabled={salvando} onClick={fechar}>Cancelar</button>
              <button type="submit" className="aq-btn aq-primary" disabled={salvando}>
                {salvando ? "Salvando…" : "Salvar recurso"}
              </button>
            </div>
          </form>
        </CardContent>
      </Card>}
    </div>
  );
}
