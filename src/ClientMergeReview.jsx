import { useEffect, useRef, useState } from "react";

const errors = {
  admin_invalido: "A sessão administrativa expirou. Entre novamente para continuar.",
  ocupado: "A base está ocupada. Tente novamente em instantes.",
  rate_limit: "O limite de consultas foi atingido. Aguarde um minuto e tente novamente.",
  par_invalido: "Escolha dois cadastros diferentes.",
  cadastro_indisponivel: "Um dos cadastros foi alterado ou arquivado. Atualize a base e confira o registro de mesclagens.",
  id_cliente_duplicado: "Um ID pertence a mais de um cadastro na planilha. Corrija os IDs antes de prosseguir.",
  previa_desatualizada: "Os cadastros ou vínculos mudaram desde a prévia. Gere uma nova comparação e revise as mudanças.",
  revisao_obrigatoria: "Gere a comparação e confirme que os cadastros são da mesma pessoa.",
  mesclagem_indisponivel: "A mesclagem está indisponível nesta instalação. O serviço avançado Google Sheets precisa estar habilitado.",
  estrutura_clientes_incompativel: "A coluna de arquivamento já está em uso na planilha de clientes.",
  estrutura_vinculos_incompativel: "Uma aba de registros vinculados está com o cabeçalho fora do formato esperado.",
  estrutura_auditoria_incompativel: "A aba de auditoria tem um cabeçalho incompatível.",
  dependentes_excedem_limite: "A lista reunida de dependentes ultrapassa o limite de uma célula da planilha.",
  estrutura_origem_clientes_incompativel: "As colunas de origem ou indicação estão ocupadas. Revise a estrutura da planilha antes de mesclar.",
  resultado_mesclagem_incerto: "O servidor não confirmou o resultado. Use “Verificar e tentar novamente” para retomar a mesma operação.",
};

const fields = [
  ["ID", c => c.id],
  ["Nome", c => c.nome],
  ["Telefone", c => c.telefone.replace(/^55(\d{2})(\d{4,5})(\d{4})$/, "+55 ($1) $2-$3")],
  ["E-mail", c => c.email],
  ["Nascimento", c => c.nascimento],
  ["Dependentes", c => c.dependentes.map(d => [d.nome, d.nascimento].filter(Boolean).join(" · ")).join(", ")],
  ["Foto no cadastro", c => c.foto ? "Sim" : "—"],
  ["Bloqueio", c => c.bloqueado ? "Bloqueado" : "Liberado"],
  ["Pontos", c => c.pontos],
  ["Total de agendamentos", c => c.agendamentos],
  ["Origem do cadastro", c => c.origem],
  ["Atribuição de indicação", c => c.temIndicacao ? "Código válido associado" : "Sem indicação associada"],
  ["Último agendamento", c => c.ultimoAgendamento && c.ultimoAgendamento.split("-").reverse().join("/")],
  ["Intervalo de retorno", c => `${c.intervaloDias} dias`],
];

const linkLabels = {
  Agendamentos: "Agendamentos e histórico de visitas",
  Comandas: "Comandas e vínculos com o caixa",
  FilaEspera: "Registros da fila de espera",
  Feedbacks: "Avaliações",
  Pontos: "Movimentações de pontos",
};

function Comparison({ preview }) {
  return <div className="aq-client-merge-comparison">
    <table>
      <thead><tr><th scope="col">Campo</th><th scope="col">Principal</th><th scope="col">Duplicado</th><th scope="col">Após mesclar</th></tr></thead>
      <tbody>{fields.map(([label, value]) => <tr key={label}>
        <th scope="row">{label}</th>
        {[preview.principal, preview.duplicado, preview.resultado].map((client, col) => {
          const content = value(client);
          return <td key={col}>{content === "" || content == null ? "—" : content}</td>;
        })}
      </tr>)}</tbody>
    </table>
  </div>;
}

export default function ClientMergeReview({ Dialog, clientes, request, onClose, refresh, onOpenClient }) {
  const [list, setList] = useState(null);
  const [loadingList, setLoadingList] = useState(true);
  const [pair, setPair] = useState({ principalId:"", duplicadoId:"" });
  const [preview, setPreview] = useState(null);
  const [receipt, setReceipt] = useState(null);
  const [checked, setChecked] = useState(false);
  const [error, setError] = useState("");
  const [listError, setListError] = useState("");
  const [busy, setBusy] = useState(false);
  const [uncertain, setUncertain] = useState(false);
  const [refreshFailed, setRefreshFailed] = useState(false);
  const heading = useRef(null);

  async function loadList(signal) {
    setLoadingList(true);
    setListError("");
    try {
      const result = await request("clienteMesclagemListar", {}, signal);
      if (!result.success) {
        setListError(errors[result.code] || "Não foi possível consultar as sugestões e o registro.");
        return;
      }
      setList(result);
    } catch {
      if (!signal?.aborted) setListError("Não foi possível consultar as sugestões e o registro.");
    } finally {
      if (!signal?.aborted) setLoadingList(false);
    }
  }

  useEffect(() => {
    const controller = new AbortController();
    void loadList(controller.signal);
    return () => controller.abort();
  }, [request]);

  useEffect(() => { heading.current?.focus(); }, [preview, receipt]);

  function changePair(next) {
    setPair(next);
    setPreview(null);
    setChecked(false);
    setUncertain(false);
    setError("");
  }

  async function review(next = pair) {
    changePair(next);
    setBusy(true);
    try {
      const result = await request("clienteMesclagemPrevia", next);
      if (result.success) setPreview(result);
      else setError(errors[result.code] || "Não foi possível gerar a comparação. Tente novamente.");
    } catch {
      setError("A conexão falhou ao gerar a comparação. Tente novamente.");
    } finally {
      setBusy(false);
    }
  }

  async function updateList() {
    setBusy(true);
    try {
      await refresh();
      setRefreshFailed(false);
    } catch {
      setRefreshFailed(true);
    } finally {
      setBusy(false);
    }
  }

  async function confirm() {
    if (!checked || busy || !preview) return;
    setBusy(true);
    setError("");
    try {
      const result = await request("clienteMesclagemConfirmar", {
        ...pair, confirmado:true, operacaoId:preview.operacaoId, assinatura:preview.assinatura,
      });
      if (result.success) {
        setReceipt(result.registro);
        await updateList();
        return;
      }
      const retry = ["resultado_mesclagem_incerto", "erro_interno", "ocupado", "rate_limit"].includes(result.code);
      setUncertain(retry);
      if (!retry) setChecked(false);
      setError(errors[result.code] || "Não foi possível confirmar o resultado. Consulte o registro de mesclagens antes de iniciar outra.");
      if (result.code === "previa_desatualizada" || result.code === "cadastro_indisponivel") setPreview(null);
    } catch {
      setUncertain(true);
      setError(errors.resultado_mesclagem_incerto);
    } finally {
      setBusy(false);
    }
  }

  return <Dialog title="Revisar duplicatas" variant="aq-client-merge-dialog" onClose={onClose} busy={busy}>
    <div className="aq-dialog-body aq-client-merge-body" aria-busy={busy || loadingList}>
      {receipt ? <>
        <h3 ref={heading} tabIndex={-1}>Mesclagem registrada</h3>
        <p>O cadastro {receipt.principalId} reúne os vínculos de {receipt.duplicadoId}. Operação <code>{receipt.operacaoId}</code>.</p>
        {refreshFailed && <p role="alert">A mesclagem foi concluída. Atualize a lista para abrir a ficha consolidada.</p>}
      </> : preview ? <>
        <h3 ref={heading} tabIndex={-1}>Compare os dados antes de confirmar</h3>
        <Comparison preview={preview}/>
        <section>
          <h3>O que será mantido, migrado e arquivado</h3>
          <ul className="aq-client-merge-plan">
            <li><strong>Manter {preview.principal.id}.</strong> {preview.camposAlterados.length
              ? `Campos atualizados: ${preview.camposAlterados.join(", ")}.` : "Os campos do cadastro principal serão preservados."}</li>
            <li><strong>Preservar a atribuição.</strong> A indicação do principal prevalece; se estiver vazia, a do cadastro arquivado é transferida. Códigos do arquivado continuam vinculados ao principal.</li>
            <li><strong>Migrar os vínculos de {preview.duplicado.id}.</strong>
              <ul>{Object.entries(preview.vinculos).map(([sheet, count]) => <li key={sheet}>{linkLabels[sheet]}: {count}</li>)}</ul>
            </li>
            <li><strong>Arquivar {preview.duplicado.id}.</strong> O cadastro original fica preservado na planilha e sai da lista de clientes ativos.</li>
          </ul>
          <p>Os registros mantêm seus próprios IDs e contatos. Registros sem vínculo explícito por ID ficam como estão.</p>
        </section>
        <label className="aq-client-merge-check">
          <input type="checkbox" checked={checked} onChange={e => setChecked(e.target.checked)} disabled={busy || uncertain}/>
          Conferi os dados e reconheço os dois cadastros como sendo da mesma pessoa.
        </label>
        {uncertain && <p>Operação <code>{preview.operacaoId}</code></p>}
      </> : <>
        <p>Semelhanças ajudam a encontrar candidatos. Confira a identidade antes de reunir os históricos.</p>
        {loadingList && <p role="status">Consultando sugestões…</p>}
        {listError && <div><p role="alert">{listError}</p><button type="button" className="aq-btn" onClick={() => void loadList()}>Recarregar sugestões</button></div>}
        {list && <section>
          <h3>Sugestões para revisar</h3>
          {!list.sugestoes.length ? <p>Nenhuma coincidência de nome, telefone ou e-mail. Você pode escolher os cadastros abaixo.</p> :
            <ul className="aq-client-merge-list">{list.sugestoes.map(({clientes: group, motivo, total}, index) => {
              const [first, second] = group;
              return <li key={index}>
                <div><strong>{first.nome || first.id} e {second.nome || second.id}</strong>
                  <small>{motivo} em comum · {first.id} e {second.id}{total > 2 ? ` · ${total} cadastros no grupo` : ""}</small></div>
                <button className="aq-btn" type="button" disabled={busy}
                  onClick={() => void review({ principalId:first.id, duplicadoId:second.id })}>Comparar</button>
              </li>;
            })}</ul>}
          {list.totalSugestoes > list.sugestoes.length && <p>Mostrando {list.sugestoes.length} de {list.totalSugestoes} grupos. Use os campos abaixo para comparar outros cadastros.</p>}
        </section>}
        <div className="aq-client-merge-select">
          {[["principalId", "Cadastro principal"], ["duplicadoId", "Cadastro a arquivar"]].map(([key, label]) => <label key={key}>
            {label}
            <select className="aq-input" value={pair[key]} disabled={busy} onChange={e => changePair({...pair, [key]:e.target.value})}>
              <option value="">Selecionar cliente</option>
              {clientes.map(c => <option key={c.id} value={c.id}>{c.nome || "Sem nome"} · {c.id}</option>)}
            </select>
          </label>)}
        </div>
        {list?.recentes.length > 0 && <details>
          <summary>Registro de mesclagens recentes</summary>
          <ul className="aq-client-merge-list">{list.recentes.map(r => <li key={r.operacaoId}>
            <div><strong>{r.duplicadoId} arquivado em {r.principalId}</strong>
            <small>{new Date(r.confirmadoEm).toLocaleString("pt-BR")} · {r.perfil} · {r.operacaoId}</small></div>
          </li>)}</ul>
        </details>}
      </>}
      {error && <p className="aq-clients-feedback aq-clients-feedback-error" role="alert">{error}</p>}
    </div>
    <div className="aq-dialog-footer"><div>
      {receipt ? <>
        <button className="aq-btn" type="button" onClick={onClose} disabled={busy}>Fechar revisão</button>
        <button className="aq-btn aq-primary" type="button" disabled={busy}
          onClick={() => refreshFailed ? void updateList() : onOpenClient(receipt.principalId)}>
          {busy ? "Atualizando…" : refreshFailed ? "Atualizar lista" : "Abrir ficha principal"}
        </button>
      </> : preview ? <>
        <button className="aq-btn" type="button" disabled={busy || uncertain} onClick={() => changePair(pair)}>Voltar</button>
        <button className="aq-btn" type="button" disabled={busy || uncertain}
          onClick={() => void review({ principalId:pair.duplicadoId, duplicadoId:pair.principalId })}>Inverter principal</button>
        <button className="aq-btn aq-danger" type="button" disabled={busy || !checked} onClick={() => void confirm()}>
          {busy ? "Verificando…" : uncertain ? "Verificar e tentar novamente" : "Confirmar mesclagem"}
        </button>
      </> : <button className="aq-btn aq-primary" type="button"
        disabled={busy || !pair.principalId || !pair.duplicadoId || pair.principalId === pair.duplicadoId}
        onClick={() => void review()}>{busy ? "Comparando…" : "Comparar cadastros"}</button>}
    </div></div>
  </Dialog>;
}
