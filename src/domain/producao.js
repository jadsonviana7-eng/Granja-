import { NOMES_MESES } from '../config/constants.js';
import { state, save, isCurrentUserAdmin } from '../state/store.js';
import { supabaseClient } from '../services/supabase.js';
import { registrarLog } from '../services/logger.js';
import { dateToISO, formatarDataBR, esc, getTodayISO, setDefaultDates } from '../utils/formatters.js';
import { iconSvg, deleteIcon, toast } from '../utils/icons.js';

export function renderColetas() {
    const lista = document.getElementById("coletaList");
    const listaBaixas = document.getElementById("baixasList");
    if (!lista && !listaBaixas) return;

    const { db, dataPeriodoColeta } = state;
    const anoFiltro = dataPeriodoColeta.getFullYear();
    const mesFiltro = dataPeriodoColeta.getMonth();
    const periodoTexto = `${NOMES_MESES[mesFiltro]} ${anoFiltro}`;

    document.querySelectorAll("#page-producao .periodo-coleta-label").forEach(el => {
        el.textContent = periodoTexto;
    });

    const registrosMes = db.coletas
        .filter(coleta => {
            const iso = dateToISO(coleta.data);
            if (!iso) return false;
            const [ano, mes] = iso.split("-").map(Number);
            return ano === anoFiltro && mes === (mesFiltro + 1);
        })
        .sort((a, b) => dateToISO(b.data).localeCompare(dateToISO(a.data)));

    const isRegistroBaixa = (item) => {
        const obsStr = String(item.observacoes || "");
        return Boolean(item.isDescarte) || Boolean(item.isConsumoProprio) || (Number(item.liquido) || 0) < 0 || obsStr.startsWith("DESCARTE:") || obsStr.startsWith("CONSUMO:");
    };

    const coletasReais = registrosMes.filter(item => !isRegistroBaixa(item));
    const baixasMes = registrosMes.filter(item => isRegistroBaixa(item));

    const totalProduzido = coletasReais.reduce((acc, item) => acc + (Number(item.liquido) || 0), 0);
    const totalEl = document.getElementById("totalColetasMes");
    if (totalEl) totalEl.textContent = `${totalProduzido.toLocaleString('pt-BR')} ovos`;

    const totalBaixas = baixasMes.reduce((acc, item) => acc + Math.abs(Number(item.liquido) || Number(item.perda) || 0), 0);
    const totalBaixasEl = document.getElementById("totalBaixasMes");
    if (totalBaixasEl) {
        totalBaixasEl.textContent = totalBaixas > 0 ? `-${totalBaixas.toLocaleString('pt-BR')} ovos` : "0 ovos";
    }

    if (lista) {
        if (coletasReais.length === 0) {
            lista.innerHTML = '<div style="text-align:center; padding:20px; color:var(--muted);">Nenhuma coleta registrada neste mês.</div>';
        } else {
            lista.innerHTML = coletasReais.map(item => `
                <div class="item">
                    <div style="display: flex; flex-direction: column; align-items: flex-start; cursor: pointer; flex: 1; min-width: 0;" onclick="openColetaEditModal(${item.id})">
                        <span style="font-size: 0.75rem; color: var(--muted); font-weight: bold; text-transform: uppercase;">
                            ${formatarDataBR(item.data)}
                        </span>
                        <b style="font-size: 1.05rem; color: var(--ink); margin: 2px 0;">
                            Ovos ${esc(item.tipo)}
                        </b>
                        <small style="color: var(--muted); font-size: 0.85rem;">
                            <strong>${item.liquido} ovos líquidos</strong> · ${item.bruto} coletados · ${item.perda} perdas
                        </small>
                    </div>
                    
                    <div style="display: flex; gap: 8px;">
                        <button class="icon-btn blue" type="button" onclick="openColetaEditModal(${item.id})" title="Editar coleta">
                            ${iconSvg('editar')}
                        </button>
                        <button class="icon-btn danger" type="button" onclick="deleteItem('coletas', ${item.id})" title="Excluir coleta">
                            ${deleteIcon()}
                        </button>
                    </div>
                </div>
            `).join("");
        }
    }

    if (listaBaixas) {
        if (baixasMes.length === 0) {
            listaBaixas.innerHTML = '<div style="text-align:center; padding:20px; color:var(--muted);">Nenhum descarte ou consumo registrado neste mês.</div>';
        } else {
            listaBaixas.innerHTML = baixasMes.map(item => {
                const obsStr = String(item.observacoes || "");
                const isConsumo = Boolean(item.isConsumoProprio) || obsStr.startsWith("CONSUMO:");
                const qtdDesc = Math.abs(Number(item.liquido) || Number(item.perda) || 0);
                const motivo = obsStr
                    .replace(/^(DESCARTE|CONSUMO):\s*/i, "")
                    .replace(/\s*\|\s*Tipo:.*$/i, "")
                    .trim() || (isConsumo ? "Consumo da família" : "Ovos estragados");
                const borderColor = isConsumo ? "#d97706" : "var(--red)";
                const bgColor = isConsumo ? "#fffbeb" : "#fffafb";
                const badgeClass = isConsumo ? "amber" : "red";
                const badgeText = isConsumo ? "CONSUMO PRÓPRIO" : "DESCARTE";
                const titleColor = isConsumo ? "#b45309" : "var(--red)";

                return `
                <div class="item" style="border-left: 4px solid ${borderColor}; background: ${bgColor};">
                    <div style="display: flex; flex-direction: column; align-items: flex-start; flex: 1; min-width: 0;">
                        <div style="display: flex; align-items: center; gap: 6px; flex-wrap: wrap;">
                            <span style="font-size: 0.75rem; color: var(--muted); font-weight: bold; text-transform: uppercase;">
                                ${formatarDataBR(item.data)}
                            </span>
                            <span class="badge ${badgeClass}" style="font-size: 0.62rem; min-height: 18px; padding: 0 7px;">${badgeText}</span>
                        </div>
                        <b style="font-size: 1.02rem; color: ${titleColor}; margin: 2px 0;">
                            -${qtdDesc} Ovos ${esc(item.tipo)}
                        </b>
                        <small style="color: var(--muted); font-size: 0.82rem; overflow-wrap: anywhere;">
                            <strong>Motivo:</strong> ${esc(motivo)}
                        </small>
                    </div>
                    <div style="display: flex; gap: 8px;">
                        <button class="icon-btn danger" type="button" onclick="deleteItem('coletas', ${item.id})" title="Excluir baixa e devolver ao estoque">
                            ${deleteIcon()}
                        </button>
                    </div>
                </div>`;
            }).join("");
        }
    }
}

export function mudarPeriodoColeta(delta) {
    state.dataPeriodoColeta.setMonth(state.dataPeriodoColeta.getMonth() + delta);
    renderColetas();
}

export function openProductionModal() {
    const modal = document.getElementById("productionModal");
    const dateInput = document.getElementById("modalProdDate");
    if (dateInput) dateInput.value = getTodayISO();
    const lossInput = document.getElementById("modalProdLoss");
    if (lossInput) lossInput.value = "0";
    const collInput = document.getElementById("modalProdCollected");
    if (collInput) collInput.value = "";
    if (modal) modal.style.display = "flex";
}

export function closeProductionModal() {
    const modal = document.getElementById("productionModal");
    if (modal) modal.style.display = "none";
}

export function updateDiscardEggStockInfo() {
    const type = document.getElementById("discardEggType")?.value || "Grande";
    const infoEl = document.getElementById("discardEggStockInfo");
    const atual = Number(state.db?.estoque?.[type]) || 0;
    if (infoEl) {
        const label = type === "Medio" ? "Médio" : type;
        infoEl.innerHTML = `<i class="fas fa-egg"></i> Estoque atual de Ovos ${esc(label)}: <strong>${atual.toLocaleString("pt-BR")} ovos</strong>`;
    }
}

const DISCARD_REASONS_BY_CATEGORY = {
    DESCARTE: [
        "Ovos estragados",
        "Devolução / Reposição de cliente",
        "Ovos trincados / rachados",
        "Ovos quebrados no estoque",
        "Ovos vencidos / passados",
        "Casca mole / defeito de formação"
    ],
    CONSUMO: [
        "Consumo da família",
        "Consumo da equipe / funcionários",
        "Doação / Cortesia",
        "Degustação / Amostra"
    ]
};

export function toggleDiscardCustomReason() {
    const sel = document.getElementById("discardEggReasonSelect");
    const wrap = document.getElementById("discardEggReasonCustomWrap");
    const input = document.getElementById("discardEggReason");
    const isOutro = sel?.value === "OUTRO";
    if (wrap) wrap.style.display = isOutro ? "block" : "none";
    if (input) {
        input.required = isOutro;
        if (isOutro) input.focus();
    }
}

export function updateDiscardCategoryUI() {
    const cat = document.getElementById("discardEggCategory")?.value || "DESCARTE";
    const isConsumo = cat === "CONSUMO";
    const infoEl = document.getElementById("discardEggStockInfo");
    const qtyLabel = document.getElementById("discardEggQtyLabel");
    const reasonLabel = document.getElementById("discardEggReasonLabel");
    const reasonSelect = document.getElementById("discardEggReasonSelect");
    const reasonInput = document.getElementById("discardEggReason");
    const originLabel = document.getElementById("discardEggOriginLabel");
    const originInput = document.getElementById("discardEggOriginOrRecipient");
    const btn = document.getElementById("btnConfirmEggDiscard");

    if (qtyLabel) {
        qtyLabel.textContent = isConsumo ? "Quantidade de Ovos Retirados" : "Quantidade de Ovos Descartados";
    }
    if (reasonLabel) {
        reasonLabel.textContent = isConsumo ? "Destino / Motivo" : "Motivo do Descarte";
    }
    if (originLabel) {
        originLabel.textContent = isConsumo ? "BENEFICIÁRIO (quem recebeu)" : "Origem do Descarte (estoque ou cliente)";
    }
    if (originInput) {
        originInput.placeholder = isConsumo
            ? "Ex: Casa da Mãe, Tio João, Tia Maria..."
            : "Ex: Estoque interno ou nome do cliente que devolveu...";
    }
    if (reasonSelect) {
        const list = DISCARD_REASONS_BY_CATEGORY[isConsumo ? "CONSUMO" : "DESCARTE"];
        reasonSelect.innerHTML = list.map(m => `<option value="${esc(m)}">${esc(m)}</option>`).join("") +
            `<option value="OUTRO">Outro (especificar)...</option>`;
    }
    if (reasonInput) {
        reasonInput.value = "";
        reasonInput.placeholder = isConsumo
            ? "Descreva o destino da retirada..."
            : "Descreva o motivo do descarte...";
    }
    toggleDiscardCustomReason();

    if (infoEl) {
        infoEl.style.background = isConsumo ? "#fffbeb" : "#fef2f2";
        infoEl.style.borderColor = isConsumo ? "#fde68a" : "#fecaca";
        infoEl.style.color = isConsumo ? "#92400e" : "#991b1b";
    }
    if (btn) {
        btn.className = isConsumo ? "btn amber full" : "btn red full";
        btn.innerHTML = isConsumo
            ? `<i class="fas fa-utensils"></i> Confirmar Retirada`
            : `<i class="fas fa-trash-alt"></i> Confirmar Descarte`;
    }
}

export function openEggDiscardModal() {
    const modal = document.getElementById("eggDiscardModal");
    const catSelect = document.getElementById("discardEggCategory");
    const dateInput = document.getElementById("discardEggDate");
    const qtyInput = document.getElementById("discardEggQty");
    const reasonInput = document.getElementById("discardEggReason");
    const originInput = document.getElementById("discardEggOriginOrRecipient");
    const datalist = document.getElementById("discardClientSuggestions");
    if (catSelect) catSelect.value = "DESCARTE";
    if (dateInput) dateInput.value = getTodayISO();
    if (qtyInput) qtyInput.value = "";
    if (reasonInput) reasonInput.value = "";
    if (originInput) originInput.value = "";
    if (datalist) {
        const clientes = [...(state.db?.clientes || [])]
            .sort((a, b) => String(a?.nome || "").localeCompare(String(b?.nome || ""), "pt-BR", { sensitivity: "base" }));
        datalist.innerHTML = `<option value="Estoque interno da granja"></option>` +
            clientes.map(c => `<option value="${esc(c.nome)}"></option>`).join("");
    }
    updateDiscardCategoryUI();
    updateDiscardEggStockInfo();
    if (modal) modal.style.display = "flex";
}

export function closeEggDiscardModal() {
    const modal = document.getElementById("eggDiscardModal");
    if (modal) modal.style.display = "none";
}

export async function handleEggDiscard(e) {
    e.preventDefault();
    const { db } = state;
    const categoria = document.getElementById("discardEggCategory")?.value || "DESCARTE";
    const isConsumo = categoria === "CONSUMO";
    const type = document.getElementById("discardEggType")?.value || "Grande";
    const data = document.getElementById("discardEggDate")?.value || getTodayISO();
    const qtd = parseInt(document.getElementById("discardEggQty")?.value, 10) || 0;
    const defaultReason = isConsumo ? "Consumo da família" : "Ovos estragados";
    const selectedReason = document.getElementById("discardEggReasonSelect")?.value || defaultReason;
    const customReason = (document.getElementById("discardEggReason")?.value || "").trim();
    const motivo = selectedReason === "OUTRO" ? (customReason || defaultReason) : selectedReason;
    const origemOuDestinatario = (document.getElementById("discardEggOriginOrRecipient")?.value || "").trim();

    if (qtd <= 0) return toast("Informe uma quantidade válida!");

    const estoqueAtual = Number(db.estoque?.[type]) || 0;
    if (qtd > estoqueAtual) {
        return toast(`Estoque insuficiente! Você tem ${estoqueAtual} ovos ${type} disponíveis.`);
    }

    const prefixo = isConsumo ? "CONSUMO" : "DESCARTE";
    const extraLabel = origemOuDestinatario
        ? (isConsumo ? ` · Beneficiário: ${origemOuDestinatario}` : ` · Origem: ${origemOuDestinatario}`)
        : "";
    const obsBanco = `${prefixo}: ${motivo}${extraLabel}`;
    const quebradosBanco = isConsumo ? 0 : qtd;
    // Sufixo único no tipo_ovo evita colisão com a constraint UNIQUE (data_coleta, tipo_ovo) da coleta do mesmo dia
    const uniqueSuffix = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`;
    const tipoBancoUnico = `${type}#${prefixo}#${uniqueSuffix}`;
    let insertedId = Date.now();

    if (supabaseClient) {
        const { data: resData, error } = await supabaseClient.from('producao_diaria').insert({
            data_coleta: data,
            tipo_ovo: tipoBancoUnico,
            quantidade_ovos_bons: -qtd,
            quantidade_ovos_quebrados: quebradosBanco,
            observacoes: obsBanco
        }).select();

        if (error) {
            console.error("Erro ao salvar baixa de ovos:", error);
            if (error.message && (error.message.includes("tipo_ovo") || error.code === "PGRST204" || error.code === "42703")) {
                const { data: retryData, error: retryError } = await supabaseClient.from('producao_diaria').insert({
                    data_coleta: data,
                    quantidade_ovos_bons: -qtd,
                    quantidade_ovos_quebrados: quebradosBanco,
                    observacoes: `${prefixo}: ${motivo} | Tipo: ${type}`
                }).select();
                if (retryError) return toast("Erro no banco: " + retryError.message);
                if (retryData && retryData[0]) insertedId = retryData[0].id;
            } else {
                return toast("Erro no banco: " + error.message);
            }
        } else if (resData && resData[0]) {
            insertedId = resData[0].id;
        }
    }

    db.estoque[type] = Math.max(0, estoqueAtual - qtd);
    db.coletas.push({
        id: insertedId,
        data,
        tipo: type,
        bruto: 0,
        perda: quebradosBanco,
        liquido: -qtd,
        observacoes: obsBanco,
        isDescarte: true,
        isConsumoProprio: isConsumo
    });

    save();
    registrarLog({
        acao: isConsumo ? "INCLUSAO" : "EXCLUSAO",
        modulo: "PRODUCAO",
        resumo: `${isConsumo ? "Consumo próprio" : "Descarte de estoque"}: -${qtd} ovos (${type}) — ${motivo}${extraLabel}`,
        detalhes: {
            id: insertedId,
            categoria,
            data,
            tipoOvo: type,
            quantidade: qtd,
            motivo,
            ...(origemOuDestinatario ? { [isConsumo ? "destinatario" : "origem"]: origemOuDestinatario } : {}),
            estoqueRestante: db.estoque[type]
        }
    });

    e.target.reset();
    closeEggDiscardModal();
    toast(`${isConsumo ? "Consumo próprio" : "Descarte"} registrado: -${qtd} ovos (${type}) removidos do estoque.`);
}

async function salvarColetaBancoEAtualizarEstado({ type, data, coll, loss }) {
    const { db } = state;
    const liquido = coll - loss;
    let insertedId = Date.now();

    if (supabaseClient) {
        const { data: resData, error } = await supabaseClient.from('producao_diaria').insert({
            data_coleta: data,
            tipo_ovo: type,
            quantidade_ovos_bons: liquido,
            quantidade_ovos_quebrados: loss
        }).select();

        if (error) {
            console.error("Erro ao salvar coleta no banco:", error);
            if (error.message && (error.message.includes("tipo_ovo") || error.code === "PGRST204" || error.code === "42703")) {
                const { data: retryData, error: retryError } = await supabaseClient.from('producao_diaria').insert({
                    data_coleta: data,
                    quantidade_ovos_bons: liquido,
                    quantidade_ovos_quebrados: loss,
                    observacoes: `Tipo: ${type}`
                }).select();
                if (retryError) {
                    toast("Erro no banco: " + retryError.message);
                    return false;
                }
                if (retryData && retryData[0]) insertedId = retryData[0].id;
            } else {
                toast("Erro no banco: " + error.message);
                return false;
            }
        } else if (resData && resData[0]) {
            insertedId = resData[0].id;
        }
    }

    db.estoque[type] = (Number(db.estoque[type]) || 0) + liquido;
    db.coletas.push({
        id: insertedId,
        data,
        tipo: type,
        bruto: coll,
        perda: loss,
        liquido
    });

    save();
    registrarLog({
        acao: "INCLUSAO",
        modulo: "PRODUCAO",
        resumo: `Coleta registrada: ${liquido} ovos líquidos (${type})`,
        detalhes: {
            id: insertedId,
            data,
            tipoOvo: type,
            coletados: coll,
            perdas: loss,
            liquido
        }
    });
    return true;
}

export async function handleModalProduction(e) {
    e.preventDefault();
    const type = document.getElementById("modalProdType").value;
    const data = document.getElementById("modalProdDate").value || getTodayISO();
    const coll = parseInt(document.getElementById("modalProdCollected").value, 10) || 0;
    const loss = parseInt(document.getElementById("modalProdLoss").value, 10) || 0;

    const ok = await salvarColetaBancoEAtualizarEstado({ type, data, coll, loss });
    if (!ok) return;

    e.target.reset();
    setDefaultDates();
    closeProductionModal();
    toast("Coleta salva com sucesso!");
}

export async function handleProduction(e) {
    e.preventDefault();
    const type = document.getElementById("prodType").value;
    const data = document.getElementById("prodDate").value || getTodayISO();
    const coll = parseInt(document.getElementById("prodCollected").value, 10) || 0;
    const loss = parseInt(document.getElementById("prodLoss").value, 10) || 0;

    const ok = await salvarColetaBancoEAtualizarEstado({ type, data, coll, loss });
    if (!ok) return;

    e.target.reset();
    setDefaultDates();
    document.getElementById("prodLoss").value = "0";
    toast("Coleta salva!");
}

export function openColetaEditModal(id) {
    if (!isCurrentUserAdmin()) return toast("Apenas administradores podem editar registros de coleta.");
    const coleta = state.db.coletas.find(c => c.id === id);
    if (!coleta) return;

    document.getElementById("editColetaId").value = coleta.id;
    document.getElementById("editColetaDate").value = dateToISO(coleta.data);
    document.getElementById("editColetaType").value = coleta.tipo || "Grande";
    document.getElementById("editColetaCollected").value = coleta.bruto || 0;
    document.getElementById("editColetaLoss").value = coleta.perda || 0;
    document.getElementById("editColetaLiquid").value = coleta.liquido || 0;

    document.getElementById("coletaEditModal").style.display = "flex";
}

export function closeColetaEditModal() {
    document.getElementById("coletaEditModal").style.display = "none";
}

export function calcEditColetaLiquid() {
    const coll = parseInt(document.getElementById("editColetaCollected").value, 10) || 0;
    const loss = parseInt(document.getElementById("editColetaLoss").value, 10) || 0;
    const liquido = Math.max(0, coll - loss);
    document.getElementById("editColetaLiquid").value = liquido;
}

export async function handleColetaEdit(e) {
    e.preventDefault();
    if (!isCurrentUserAdmin()) return toast("Acesso restrito: apenas administradores podem editar registros.");
    const { db } = state;
    const id = parseFloat(document.getElementById("editColetaId").value);
    const coleta = db.coletas.find(c => c.id === id);
    if (!coleta) return;

    const data = document.getElementById("editColetaDate").value || getTodayISO();
    const type = document.getElementById("editColetaType").value || "Grande";
    const coll = parseInt(document.getElementById("editColetaCollected").value, 10) || 0;
    const loss = parseInt(document.getElementById("editColetaLoss").value, 10) || 0;
    const liquido = Math.max(0, coll - loss);

    const oldType = coleta.tipo || "Grande";
    const oldLiquido = Number(coleta.liquido) || 0;

    if (supabaseClient) {
        const { error } = await supabaseClient.from('producao_diaria').update({
            data_coleta: data,
            tipo_ovo: type,
            quantidade_ovos_bons: liquido,
            quantidade_ovos_quebrados: loss
        }).eq('id', id);

        if (error) {
            console.error("Erro ao atualizar coleta no Supabase:", error);
            if (error.message && (error.message.includes("tipo_ovo") || error.code === "PGRST204" || error.code === "42703")) {
                await supabaseClient.from('producao_diaria').update({
                    data_coleta: data,
                    quantidade_ovos_bons: liquido,
                    quantidade_ovos_quebrados: loss,
                    observacoes: `Tipo: ${type}`
                }).eq('id', id);
            }
        }
    }

    if (oldType === type) {
        const diff = liquido - oldLiquido;
        db.estoque[type] = (Number(db.estoque[type]) || 0) + diff;
    } else {
        db.estoque[oldType] = (Number(db.estoque[oldType]) || 0) - oldLiquido;
        db.estoque[type] = (Number(db.estoque[type]) || 0) + liquido;
        if (db.estoque[oldType] < 0) db.estoque[oldType] = 0;
    }
    if (db.estoque[type] < 0) db.estoque[type] = 0;

    coleta.data = data;
    coleta.tipo = type;
    coleta.bruto = coll;
    coleta.perda = loss;
    coleta.liquido = liquido;

    save();
    registrarLog({
        acao: "EDICAO",
        modulo: "PRODUCAO",
        resumo: `Coleta #${id} editada: ${liquido} ovos líquidos (${type})`,
        detalhes: {
            id,
            data,
            tipoAnterior: oldType,
            tipoNovo: type,
            liquidoAnterior: oldLiquido,
            coletados: coll,
            perdas: loss,
            liquidoNovo: liquido
        }
    });
    closeColetaEditModal();
    toast("Coleta atualizada e estoque recalculado!");
}

