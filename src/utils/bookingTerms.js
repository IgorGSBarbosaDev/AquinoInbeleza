export function valoresServico(servico, profissionalId) {
  const ajuste = servico.porProfissional?.[profissionalId];
  return {
    ...servico,
    preco: ajuste?.preco ?? servico.preco,
    duracao: ajuste?.duracao ?? servico.duracao,
  };
}

// Usado apenas na demonstração. Com backend, os horários vêm da agenda do servidor.
export function horariosDemo(data, duracao, config) {
  const dia = new Date(data + "T12:00:00").getDay();
  const dias = ["Domingo", "Segunda", "Terça", "Quarta", "Quinta", "Sexta", "Sábado"];
  const expediente = config?.horarios?.find(h => h.dia === dias[dia]) ??
    { abre: "09:00", fecha: "19:00", fechado: dia === 0 };
  if (expediente.fechado) return [];
  const minutos = hora => {
    const [h, m] = hora.split(":").map(Number);
    return h * 60 + m;
  };
  const passo = Math.max(1, Math.trunc(Number(config?.operacao?.slotMin) || 15));
  const slots = [];
  for (let t = minutos(expediente.abre); t + duracao <= minutos(expediente.fecha); t += passo) {
    slots.push(String(Math.floor(t / 60)).padStart(2, "0") + ":" + String(t % 60).padStart(2, "0"));
  }
  return slots;
}
