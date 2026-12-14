import { useEffect, useMemo, useRef, useState } from "react";
import "./flyer-page.css";

const FALLBACK_LOGO = "/logo-a.png";

const FORMATS = [
  { id: "portrait", label: "Feed vertical", ratio: "4:5", width: 1080, height: 1350 },
  { id: "square", label: "Feed quadrado", ratio: "1:1", width: 1080, height: 1080 },
  { id: "story", label: "Story / Status", ratio: "9:16", width: 1080, height: 1920 },
];

const TEMPLATES = [
  { id: "signature", label: "Assinatura", detail: "Carvão e dourado", swatches: ["#141414", "#c9a84c"] },
  { id: "atelier", label: "Ateliê", detail: "Marfim e grafite", swatches: ["#f1eadc", "#27241f"] },
  { id: "noite", label: "Noite", detail: "Preto e bronze", swatches: ["#101112", "#b47a43"] },
];

const money = value => Number(value).toLocaleString("pt-BR", {
  style: "currency", currency: "BRL", maximumFractionDigits: 2,
});

const slug = value => String(value || "arte")
  .normalize("NFD").replace(/[\u0300-\u036f]/g, "")
  .toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 48) || "arte";

const instagramHandle = value => {
  const text = String(value || "").trim();
  if (!text) return "";
  const match = text.match(/(?:instagram\.com\/)?@?([a-z0-9._]{2,})\/?(?:\?.*)?$/i);
  return match ? `@${match[1]}` : "";
};

const wrapText = (ctx, text, maxWidth) => {
  const words = String(text || "").trim().split(/\s+/).filter(Boolean);
  const lines = [];
  let line = "";

  words.forEach(word => {
    const parts = [];
    if (ctx.measureText(word).width <= maxWidth) parts.push(word);
    else {
      let part = "";
      for (const char of word) {
        if (part && ctx.measureText(part + char).width > maxWidth) {
          parts.push(part);
          part = char;
        } else part += char;
      }
      if (part) parts.push(part);
    }
    parts.forEach(part => {
      const next = line ? `${line} ${part}` : part;
      if (line && ctx.measureText(next).width > maxWidth) {
        lines.push(line);
        line = part;
      } else line = next;
    });
  });
  if (line) lines.push(line);
  return lines;
};

const fitText = (ctx, text, { family, weight = 700, maxWidth, maxHeight, startSize, minSize = 24, lineFactor = 1.14 }) => {
  for (let size = startSize; size >= minSize; size -= 2) {
    ctx.font = `${weight} ${size}px ${family}`;
    const lines = wrapText(ctx, text, maxWidth);
    const lineHeight = size * lineFactor;
    if (lines.length * lineHeight <= maxHeight) return { lines, size, lineHeight };
  }
  const size = minSize;
  ctx.font = `${weight} ${size}px ${family}`;
  return { lines: wrapText(ctx, text, maxWidth), size, lineHeight: size * lineFactor };
};

const drawCenteredLines = (ctx, fitted, centerX, topY, color) => {
  ctx.fillStyle = color;
  ctx.textAlign = "center";
  ctx.textBaseline = "top";
  fitted.lines.forEach((line, index) => {
    ctx.fillText(line, centerX, topY + index * fitted.lineHeight);
  });
};

const drawPoster = (canvas, data, logo) => {
  const ctx = canvas?.getContext("2d");
  if (!ctx) throw new Error("canvas_indisponivel");

  const { format, template, service, shopName, phone, instagram, headline } = data;
  const { width, height } = format;
  canvas.width = width;
  canvas.height = height;
  ctx.clearRect(0, 0, width, height);

  const palettes = {
    signature: { base: "#121212", deep: "#090909", paper: "#f3eee4", muted: "#b8ac96", gold: "#c9a84c", panel: "#1d1c1a", dark: true },
    atelier: { base: "#eee8dc", deep: "#e5ddce", paper: "#27231d", muted: "#685f50", gold: "#a77d35", panel: "#f6f1e8", dark: false },
    noite: { base: "#17120f", deep: "#0c0b0a", paper: "#f4e8d2", muted: "#c5a98b", gold: "#b77d48", panel: "#211914", dark: true },
  };
  const colors = palettes[template.id] || palettes.signature;
  const scale = width / 1080;
  const family = "'DM Sans', Arial, sans-serif";
  const brand = String(shopName || "AQUINO").trim() || "AQUINO";
  const name = String(service?.nome || "Serviço").trim();
  const isStartingAt = /a partir de/i.test(name);
  const price = Number(service?.preco);
  const priceLabel = Number.isFinite(price) && price > 0
    ? `${isStartingAt ? "A PARTIR DE  " : ""}${money(price)}`
    : "SOB CONSULTA";

  const bg = ctx.createLinearGradient(0, 0, width * 0.8, height);
  bg.addColorStop(0, colors.base);
  bg.addColorStop(1, colors.deep);
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, width, height);

  if (template.id === "signature") {
    ctx.strokeStyle = colors.gold;
    ctx.globalAlpha = 0.75;
    ctx.lineWidth = 2 * scale;
    ctx.strokeRect(42 * scale, 42 * scale, width - 84 * scale, height - 84 * scale);
    ctx.globalAlpha = 0.28;
    ctx.lineWidth = 1 * scale;
    ctx.strokeRect(56 * scale, 56 * scale, width - 112 * scale, height - 112 * scale);
    ctx.globalAlpha = 1;
    ctx.beginPath();
    ctx.arc(width - 35 * scale, height * 0.29, 112 * scale, 0.3, Math.PI * 1.28);
    ctx.strokeStyle = colors.gold;
    ctx.globalAlpha = 0.25;
    ctx.lineWidth = 3 * scale;
    ctx.stroke();
    ctx.globalAlpha = 1;
  } else if (template.id === "atelier") {
    ctx.fillStyle = colors.gold;
    ctx.fillRect(0, 0, width, height * 0.018);
    ctx.fillRect(0, height * 0.982, width, height * 0.018);
    ctx.strokeStyle = colors.gold;
    ctx.lineWidth = 2 * scale;
    ctx.beginPath();
    ctx.moveTo(width * 0.08, height * 0.23);
    ctx.lineTo(width * 0.92, height * 0.23);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(width * 0.5, height * 0.66, 198 * scale, Math.PI * 1.08, Math.PI * 1.92);
    ctx.stroke();
  } else {
    ctx.fillStyle = colors.gold;
    ctx.globalAlpha = 0.92;
    ctx.fillRect(width * 0.08, height * 0.19, 7 * scale, height * 0.62);
    ctx.globalAlpha = 0.24;
    ctx.lineWidth = 2 * scale;
    ctx.strokeStyle = colors.gold;
    ctx.beginPath();
    ctx.arc(width * 0.96, height * 0.42, 210 * scale, Math.PI * 0.6, Math.PI * 1.5);
    ctx.stroke();
    ctx.globalAlpha = 1;
  }

  const center = width / 2;
  const pad = width * 0.12;
  const maxWidth = width - pad * 2;
  const logoSize = 92 * scale;
  const brandY = height * 0.12;
  const logoX = center - logoSize / 2;

  ctx.fillStyle = colors.panel;
  ctx.beginPath();
  ctx.roundRect(logoX, brandY - logoSize / 2, logoSize, logoSize, 20 * scale);
  ctx.fill();
  ctx.strokeStyle = `${colors.gold}88`;
  ctx.lineWidth = 1.5 * scale;
  ctx.stroke();
  if (logo && logo.complete && logo.naturalWidth > 0) {
    const inset = 12 * scale;
    const inner = logoSize - inset * 2;
    const ratio = Math.min(inner / logo.naturalWidth, inner / logo.naturalHeight);
    const imageWidth = logo.naturalWidth * ratio;
    const imageHeight = logo.naturalHeight * ratio;
    ctx.save();
    ctx.beginPath();
    ctx.roundRect(logoX + inset, brandY - logoSize / 2 + inset, inner, inner, 10 * scale);
    ctx.clip();
    ctx.fillStyle = "#fff";
    ctx.fillRect(logoX + inset, brandY - logoSize / 2 + inset, inner, inner);
    ctx.drawImage(logo, center - imageWidth / 2, brandY - imageHeight / 2, imageWidth, imageHeight);
    ctx.restore();
  }

  const brandFit = fitText(ctx, brand.toUpperCase(), {
    family, weight: 700, maxWidth: maxWidth, maxHeight: 54 * scale,
    startSize: 38 * scale, minSize: 24 * scale, lineFactor: 1.08,
  });
  ctx.font = `700 ${brandFit.size}px ${family}`;
  ctx.fillStyle = colors.paper;
  ctx.textAlign = "center";
  ctx.textBaseline = "top";
  ctx.letterSpacing = `${2.4 * scale}px`;
  ctx.fillText(brandFit.lines.join(" "), center, brandY + logoSize * 0.62, maxWidth);
  ctx.letterSpacing = "0px";

  const eyebrowY = height * 0.278;
  ctx.fillStyle = colors.gold;
  ctx.font = `700 ${16 * scale}px ${family}`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.letterSpacing = `${3 * scale}px`;
  ctx.fillText("SERVIÇO EM DESTAQUE", center, eyebrowY, maxWidth);
  ctx.letterSpacing = "0px";

  const title = name || "Serviço";
  const titleFit = fitText(ctx, title, {
    family, weight: 700, maxWidth, maxHeight: height * 0.205,
    startSize: 82 * scale, minSize: 28 * scale, lineFactor: 1.13,
  });
  const titleTop = height * 0.32;
  drawCenteredLines(ctx, titleFit, center, titleTop, colors.paper);

  const priceWidth = width * 0.72;
  const priceHeight = height * 0.13;
  const priceTop = height * 0.575;
  ctx.fillStyle = colors.panel;
  ctx.beginPath();
  ctx.roundRect(center - priceWidth / 2, priceTop, priceWidth, priceHeight, 22 * scale);
  ctx.fill();
  ctx.strokeStyle = `${colors.gold}80`;
  ctx.lineWidth = 1.5 * scale;
  ctx.stroke();
  ctx.fillStyle = colors.muted;
  ctx.font = `700 ${14 * scale}px ${family}`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.letterSpacing = `${2 * scale}px`;
  ctx.fillText("VALOR DO SERVIÇO", center, priceTop + priceHeight * 0.30);
  ctx.letterSpacing = "0px";
  const priceFit = fitText(ctx, priceLabel, {
    family, weight: 700, maxWidth: priceWidth - 48 * scale,
    maxHeight: priceHeight * 0.47, startSize: 46 * scale, minSize: 25 * scale,
  });
  ctx.font = `700 ${priceFit.size}px ${family}`;
  ctx.fillStyle = colors.gold;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(priceFit.lines.join(" "), center, priceTop + priceHeight * 0.70, priceWidth - 48 * scale);

  const headlineFit = fitText(ctx, headline || "Seu próximo visual começa aqui.", {
    family, weight: 500, maxWidth, maxHeight: height * 0.08,
    startSize: 27 * scale, minSize: 18 * scale, lineFactor: 1.2,
  });
  ctx.font = `500 ${headlineFit.size}px ${family}`;
  ctx.fillStyle = colors.muted;
  ctx.textAlign = "center";
  ctx.textBaseline = "top";
  headlineFit.lines.forEach((line, index) => ctx.fillText(line, center, height * 0.735 + index * headlineFit.lineHeight));

  const cta = phone ? "AGENDE PELO WHATSAPP" : "ENTRE EM CONTATO";
  const ctaWidth = width * 0.62;
  const ctaHeight = height * 0.064;
  const ctaY = height * 0.815;
  ctx.fillStyle = colors.gold;
  ctx.beginPath();
  ctx.roundRect(center - ctaWidth / 2, ctaY, ctaWidth, ctaHeight, ctaHeight / 2);
  ctx.fill();
  ctx.font = `700 ${20 * scale}px ${family}`;
  ctx.fillStyle = colors.dark ? "#15120c" : "#fffaf0";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(cta, center, ctaY + ctaHeight / 2, ctaWidth - 24 * scale);

  const contact = [phone, instagram].filter(Boolean);
  const contactText = contact.length ? contact.join("  ·  ") : "Consulte nosso perfil";
  const contactFit = fitText(ctx, contactText, {
    family, weight: 500, maxWidth, maxHeight: 48 * scale,
    startSize: 20 * scale, minSize: 14 * scale, lineFactor: 1.14,
  });
  ctx.font = `500 ${contactFit.size}px ${family}`;
  ctx.fillStyle = colors.paper;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(contactFit.lines.join(" "), center, height * 0.92, maxWidth);
};

const loadLogo = src => new Promise((resolve, reject) => {
  const image = new Image();
  if (/^https?:\/\//i.test(src) && new URL(src, window.location.href).origin !== window.location.origin) {
    image.crossOrigin = "anonymous";
  }
  image.onload = () => resolve(image);
  image.onerror = () => reject(new Error("logo_indisponivel"));
  image.src = src;
});

export default function FlyerPage({ configStore, fallbackConfig, demo = false, navigate }) {
  const [, refreshConfig] = useState(0);
  useEffect(() => configStore.subscribe(() => refreshConfig(version => version + 1)), [configStore]);
  const config = configStore.get() || fallbackConfig || {};
  const shop = config.barbearia || {};
  const services = useMemo(() => (Array.isArray(config.servicos) ? config.servicos : [])
    .filter(service => service?.ativo !== false && String(service?.nome || "").trim())
    .sort((a, b) => String(a.nome).localeCompare(String(b.nome), "pt-BR")), [config.servicos]);
  const [serviceId, setServiceId] = useState("");
  const [templateId, setTemplateId] = useState("signature");
  const [formatId, setFormatId] = useState("portrait");
  const [headline, setHeadline] = useState("Seu próximo visual começa aqui.");
  const [logoState, setLogoState] = useState({ loading: true, image: null, warning: "" });
  const [renderStatus, setRenderStatus] = useState({ state: "pending", message: "Preparando prévia…" });
  const [exportStatus, setExportStatus] = useState({ state: "idle", message: "" });
  const canvasRef = useRef(null);

  const availableServices = services;
  const validService = availableServices.find(service => String(service.id) === serviceId);
  const selectedService = validService || availableServices[0] || null;
  const template = TEMPLATES.find(item => item.id === templateId) || TEMPLATES[0];
  const format = FORMATS.find(item => item.id === formatId) || FORMATS[0];
  const phone = String(shop.telefone || "").trim();
  const instagram = instagramHandle(shop.instagram);
  const logoUrl = String(shop.logoUrl || "").trim() || FALLBACK_LOGO;

  useEffect(() => {
    if (selectedService && String(selectedService.id) !== serviceId) setServiceId(String(selectedService.id));
  }, [selectedService, serviceId]);

  useEffect(() => {
    let cancelled = false;
    setLogoState({ loading: true, image: null, warning: "" });
    const load = async () => {
      try {
        const image = await loadLogo(logoUrl);
        if (!cancelled) setLogoState({ loading: false, image, warning: "" });
      } catch {
        if (logoUrl !== FALLBACK_LOGO) {
          try {
            const image = await loadLogo(FALLBACK_LOGO);
            if (!cancelled) setLogoState({ loading: false, image, warning: "O logo configurado não pôde ser carregado; usamos o logo local do site." });
            return;
          } catch { /* mantém o nome da barbearia como assinatura visual */ }
        }
        if (!cancelled) setLogoState({ loading: false, image: null, warning: "Não foi possível carregar a imagem do logo; a marca será exibida pelo nome." });
      }
    };
    load();
    return () => { cancelled = true; };
  }, [logoUrl]);

  useEffect(() => {
    let cancelled = false;
    setRenderStatus({ state: "pending", message: "Atualizando prévia…" });
    const draw = async () => {
      try {
        if (document.fonts?.ready) await document.fonts.ready;
        if (cancelled) return;
        drawPoster(canvasRef.current, {
          format, template, service: selectedService,
          shopName: shop.nome, phone, instagram, headline: headline.trim(),
        }, logoState.image);
        if (!cancelled) setRenderStatus({ state: "success", message: "Prévia atualizada." });
      } catch {
        if (!cancelled) setRenderStatus({ state: "error", message: "Não consegui montar a prévia. Escolha outro serviço ou tente novamente." });
      }
    };
    draw();
    return () => { cancelled = true; };
  }, [format, template, selectedService, shop.nome, phone, instagram, headline, logoState.image]);

  useEffect(() => {
    setExportStatus({ state: "idle", message: "" });
  }, [format, template, selectedService, shop.nome, phone, instagram, headline, logoState.image]);

  const exportBusy = exportStatus.state === "pending";

  const download = async () => {
    const canvas = canvasRef.current;
    if (!canvas || renderStatus.state !== "success" || !selectedService) return;
    setExportStatus({ state: "pending", message: "Preparando o arquivo PNG…" });
    try {
      const blob = await new Promise((resolve, reject) => {
        try {
          canvas.toBlob(file => file ? resolve(file) : reject(new Error("png_vazio")), "image/png");
        } catch (error) { reject(error); }
      });
      if (!blob || blob.size === 0) throw new Error("png_vazio");
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = `aquino-${slug(selectedService.nome)}-${format.id}.png`;
      anchor.style.display = "none";
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 30000);
      setExportStatus({ state: "success", message: `PNG baixado · ${format.width} × ${format.height} px.` });
    } catch {
      setExportStatus({ state: "error", message: "Falha ao gerar ou baixar o PNG. Confira o logo e tente novamente." });
    }
  };

  const alt = selectedService
    ? `Arte ${format.label}: ${selectedService.nome}, ${Number(selectedService.preco) > 0 ? money(selectedService.preco) : "sob consulta"}, contato ${phone || instagram || "no perfil"}.`
    : "Prévia da arte de divulgação.";

  return (
    <div className="aq-page aq-flyer-page">
      <div className="aq-page-head aq-flyer-page-head">
        <div>
          <h1>Artes de divulgação</h1>
          <p>Monte uma peça com o catálogo e os dados públicos da barbearia.</p>
        </div>
      </div>

      {demo && <div className="aq-flyer-notice" role="note">
        Modo demonstração: usando dados locais deste navegador. Confira serviço, preço e contato antes de usar o PNG.
      </div>}

      <div className="aq-flyer-layout">
        <section className="aq-flyer-editor" aria-labelledby="aq-flyer-editor-title">
          <div className="aq-flyer-section-heading">
            <div><h2 id="aq-flyer-editor-title">Conteúdo da arte</h2><p>Preço, marca e contato acompanham a configuração atual.</p></div>
          </div>

          {availableServices.length ? <>
            <label className="aq-flyer-field">
              <span>Serviço</span>
              <select value={selectedService ? String(selectedService.id) : ""} disabled={exportBusy} onChange={event => setServiceId(event.target.value)}>
                {availableServices.map(service => <option key={service.id} value={String(service.id)}>{service.nome}</option>)}
              </select>
              <small>{selectedService && Number(selectedService.preco) > 0 ? money(selectedService.preco) : "Preço sob consulta"} · vem de Serviços & Preços</small>
            </label>

            <fieldset className="aq-flyer-template-group">
              <legend>Modelo visual</legend>
              <div className="aq-flyer-templates">
                {TEMPLATES.map(item => <button key={item.id} type="button" className="aq-flyer-template"
                  aria-pressed={template.id === item.id} disabled={exportBusy} onClick={() => setTemplateId(item.id)}>
                  <span className="aq-flyer-swatches" aria-hidden="true">
                    {item.swatches.map(color => <i key={color} style={{ backgroundColor: color }}/>) }
                  </span>
                  <span><strong>{item.label}</strong><small>{item.detail}</small></span>
                </button>)}
              </div>
            </fieldset>

            <label className="aq-flyer-field">
              <span>Formato</span>
              <select value={format.id} disabled={exportBusy} onChange={event => setFormatId(event.target.value)}>
                {FORMATS.map(item => <option key={item.id} value={item.id}>{item.label} · {item.ratio} · {item.width} × {item.height}</option>)}
              </select>
            </label>

            <label className="aq-flyer-field">
              <span>Chamada editável</span>
              <input maxLength={70} value={headline} disabled={exportBusy} onChange={event => setHeadline(event.target.value)} placeholder="Seu próximo visual começa aqui."/>
              <small>{headline.length}/70 · o texto se ajusta ao espaço disponível.</small>
            </label>

            <div className="aq-flyer-source">
              <strong>Dados da barbearia</strong>
              <span>{shop.nome || "Nome não configurado"}</span>
              <span>{phone || "WhatsApp não configurado"}{instagram ? ` · ${instagram}` : ""}</span>
              <button type="button" className="aq-flyer-config-link" disabled={exportBusy} onClick={() => navigate("config")}>Abrir configurações da barbearia</button>
            </div>

          </> : <p className="aq-flyer-empty" role="status">
            Nenhum serviço ativo está configurado. Cadastre um em Configurações → Serviços & Preços para montar a arte.
          </p>}

          {logoState.warning && <p className="aq-flyer-logo-note" role="status">{logoState.warning}</p>}

          <button type="button" className="aq-btn aq-primary aq-flyer-download"
            onClick={download} disabled={!selectedService || logoState.loading || renderStatus.state !== "success" || exportBusy}>
            {exportBusy ? "Preparando PNG…" : "Baixar imagem PNG"}
          </button>
          <div className="aq-flyer-status" data-state={exportStatus.state === "idle" ? renderStatus.state : exportStatus.state}
            role={exportStatus.state === "error" || renderStatus.state === "error" ? "alert" : "status"} aria-live="polite">
            {exportStatus.message || (logoState.loading ? "Carregando o logo…" : renderStatus.message)}
            {exportStatus.state === "error" && <button type="button" className="aq-flyer-retry" onClick={download}>Tentar novamente</button>}
          </div>
        </section>

        <section className="aq-flyer-preview" aria-labelledby="aq-flyer-preview-title">
          <div className="aq-flyer-section-heading aq-flyer-preview-heading">
            <div><h2 id="aq-flyer-preview-title">Prévia</h2><p>{format.label} · {format.ratio} · {format.width} × {format.height} px</p></div>
            <span className="aq-flyer-match">Mesmo conteúdo no PNG</span>
          </div>
          <div className="aq-flyer-canvas-wrap">
            <canvas ref={canvasRef} className="aq-flyer-canvas" role="img" aria-label={alt}>
              Prévia da arte de divulgação para {selectedService?.nome || "serviço"}.
            </canvas>
            {renderStatus.state === "pending" && <span className="aq-flyer-rendering">Atualizando…</span>}
          </div>
          <p className="aq-flyer-preview-foot">A imagem é preparada neste dispositivo e só é salva quando você baixa o PNG.</p>
        </section>
      </div>
    </div>
  );
}
