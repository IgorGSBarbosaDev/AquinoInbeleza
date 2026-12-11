# AGENTS.md

## Projeto

AQUINO Barbearia & Estética é um sistema de operação de barbearia: gestão administrativa, agendamento do cliente e visão pública do barbeiro. A intenção do produto é apoiar o acompanhamento da operação como um todo. Confirme regras de negócio no código e na documentação antes de alterá-las; não trate funcionalidades descritas como prontas sem verificar sua implementação.

## Mapa do repositório

- `src/main.jsx`: escolhe a tela pela rota (`/` administração, `/agendar` cliente, `/barbeiro` barbeiro).
- `src/App.jsx`: painel administrativo.
- `src/BookingPortal.jsx`: portal de agendamento do cliente.
- `src/BarberView.jsx`: visão pública do barbeiro.
- `backend/Codigo.gs`: backend Google Apps Script e integração com Google Sheets.
- `docs/ANALISE-GERAL.md`: auditoria do estado revisado e plano de correções; revalide os achados no código antes de executar mudanças.
- `docs/SETUP-BACKEND.md`, `docs/Guia_Meta_WhatsApp.md` e `docs/NOVIDADES-Portal-e-Barbeiros.md`: configuração e contexto das integrações e telas.
- `legal/` e `public/legal/`: documentos legais e cópias servidas pelo site; revise a origem antes de editar para manter as versões alinhadas.

## Comandos

- Instalar dependências: `npm ci`.
- Desenvolvimento local: `npm run dev`.
- Build de produção: `npm run build`.
- Pré-visualização do build: `npm run preview`.
- `package.json` atualmente não define scripts de teste ou lint. Não presuma que eles existem; confira o manifesto antes de usá-los.

## Regras de trabalho

- Leia a documentação da área afetada e confira o comportamento no código antes de mudar contratos ou regras de negócio. Diferencie comportamento confirmado de intenção/documentação.
- Preserve alterações locais existentes e mantenha mudanças focadas. `src/App.jsx` concentra grande parte do painel; avalie impacto nos fluxos conectados antes de mexer em lógica compartilhada.
- Trate `VITE_*` como valores públicos enviados ao navegador. Nunca coloque `ADMIN_KEY`, credenciais da Meta, Mercado Pago ou segredos do backend no frontend; segredos do Apps Script devem permanecer nas Script Properties.
- Não envie dados reais nem faça chamadas que alterem serviços externos durante uma verificação local sem autorização explícita. Prefira o modo de demonstração quando o backend não estiver configurado.
- Ao revisar ou alterar interface, avalie separadamente administração, portal do cliente e visão do barbeiro, em desktop e celular. Preserve a identidade visual existente salvo pedido de redesign; considere teclado, foco, contraste, estados vazios e erros.
- Dados de clientes, agendamentos e pagamentos são sensíveis. Minimize sua exposição em logs, telas e relatórios.
- Os documentos em `legal/` são modelos do projeto, não validação jurídica. Não os apresente como aconselhamento ou conformidade legal confirmada.
- Execute verificações adequadas ao escopo e informe claramente o que foi executado e o que continua sem cobertura.
