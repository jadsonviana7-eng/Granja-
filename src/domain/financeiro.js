import { LOW_SUPPLY_THRESHOLD } from '../config/constants.js';
import { state, save, isCurrentUserAdmin } from '../state/store.js';
import { supabaseClient } from '../services/supabase.js';
import { registrarLog } from '../services/logger.js';
import { autoSendPaidReceiptWhatsApp, autoSendNewSaleReceiptWhatsApp } from '../ui/reports.js';
import {
    dateToISO,
    formatarDataBR,
    esc,
    money,
    formatNumber,
    getInsumoUnit,
    isRacao,
    getPhaseLabel,
    getProductUnit,
    parseSaleItemsMetadata,
    encodeSaleItemsMetadata,
    calculateOverdueCharges,
    getClientPendingOverdueCharges,
    findAssignedOverdueTarget,
    addDaysISO,
    getValueFromMask,
    getTodayISO,
    setDefaultDates
} from '../utils/formatters.js';
import { toast } from '../utils/icons.js';

export function renderFinance() {
    const { db, periodoInicio, periodoFim } = state;

    const noperiodo = db.historico.filter(h => {
        const d = dateToISO(h.data);
        return d >= periodoInicio && d <= periodoFim;
    });

    const vendas = noperiodo.filter(h => h.tipo === "VENDA").reduce((acc, h) => acc + (Number(h.valor) || 0), 0);
    const pendentes = noperiodo.filter(h => h.tipo === "VENDA" && h.status === "pendente").reduce((acc, h) => acc + (Number(h.valor) || 0), 0);
    const saidas = noperiodo.filter(h => h.tipo === "SAIDA").reduce((acc, h) => acc + (Number(h.valor) || 0), 0);

    const formatResumo = (val) => money(val).replace("R$", "").trim();
    const elVendas = document.getElementById("vendasMes");
    const elPendentes = document.getElementById("pendentesMes");
    const elDespesas = document.getElementById("despesasMes");
    const elSaldo = document.getElementById("saldoMes");

    if (elVendas) elVendas.textContent = formatResumo(vendas);
    if (elPendentes) elPendentes.textContent = formatResumo(pendentes);
    if (elDespesas) elDespesas.textContent = formatResumo(saidas);
    if (elSaldo) elSaldo.textContent = formatResumo(vendas - saidas);
}

export function renderExtract() {
    const extractElement = document.getElementById("extractList");
    if (!extractElement) return;

    const { db, extratoInicio: start, extratoFim: end } = state;
    const type = document.getElementById("filterType")?.value || "TODOS";

    const itensNoPeriodo = db.historico.filter(item => {
        const itemDataISO = dateToISO(item.data);
        const matchDate = (!start || itemDataISO >= start) && (!end || itemDataISO <= end);
        return matchDate && (item.tipo === "VENDA" || item.tipo === "SAIDA");
    });

    const sumEntradas = itensNoPeriodo.filter(h => h.tipo === "VENDA").reduce((acc, h) => acc + (Number(h.valor) || 0), 0);
    const sumSaidas = itensNoPeriodo.filter(h => h.tipo === "SAIDA").reduce((acc, h) => acc + (Number(h.valor) || 0), 0);
    const sumPendentes = itensNoPeriodo.filter(h => h.tipo === "VENDA" && String(h.status || "").toLowerCase() === "pendente").reduce((acc, h) => acc + (Number(h.valor) || 0), 0);
    const sumSaldo = sumEntradas - sumSaidas;

    const elEntradas = document.getElementById("vendaSumEntradas");
    const elSaidas = document.getElementById("vendaSumSaidas");
    const elSaldo = document.getElementById("vendaSumSaldo");
    const elPendentes = document.getElementById("vendaSumPendentes");

    if (elEntradas) elEntradas.textContent = money(sumEntradas);
    if (elSaidas) elSaidas.textContent = money(sumSaidas);
    if (elSaldo) {
        elSaldo.textContent = money(sumSaldo);
        elSaldo.style.color = sumSaldo >= 0 ? "var(--green)" : "var(--red)";
    }
    if (elPendentes) elPendentes.textContent = money(sumPendentes);

    const filtrado = itensNoPeriodo.filter(item => {
        return type === "TODOS" || item.tipo === type;
    });

    filtrado.sort((a, b) => {
        const dateA = dateToISO(a.data);
        const dateB = dateToISO(b.data);
        if (dateB !== dateA) {
            return dateB.localeCompare(dateA);
        }
        return (b.id || 0) - (a.id || 0);
    });

    const count = document.getElementById("extractCount");
    if (count) count.textContent = `${filtrado.length} registros`;

    extractElement.innerHTML = filtrado.map(h => {
        const parsedMeta = parseSaleItemsMetadata(h.descricao);
        const itensLista = (Array.isArray(h.itens) && h.itens.length > 0) ? h.itens : parsedMeta.itens;
        const isMultiItems = Array.isArray(itensLista) && itensLista.length > 1;
        const descLimpa = parsedMeta.obsLimpa;

        const qtd = Number(h.qtd ?? h.quantidade) || 0;
        const valorTotal = Number(h.valor) || 0;
        const valorUnitario = Number(h.valorUnitario) || (qtd > 0 ? valorTotal / qtd : 0);
        const corLinha = h.tipo === "VENDA" ? "var(--green)" : "var(--red)";
        const tituloTopo = h.tipo === "VENDA" ? (h.cliente || "Consumidor Geral") : (h.insumo || descLimpa || "Despesa");
        const nomeSubtitulo = h.tipo === "VENDA"
            ? (isMultiItems ? itensLista.map(it => `${formatNumber(it.qtd)}× ${it.nome}`).join(" · ") : (h.produto || "Produto não informado"))
            : (h.insumo ? descLimpa : h.categoria || "Geral");
        const unidade = h.unidade ? ` ${h.unidade}` : "";
        const obsText = (descLimpa && descLimpa !== tituloTopo && descLimpa !== nomeSubtitulo) ? descLimpa : "";

        const statusAtual = String(h.status || "pago").toLowerCase();
        const isVenda = h.tipo === "VENDA";
        const dataVenc = isVenda ? (h.dataVencimento || parsedMeta.dataVencimento || "") : "";
        const encAnteriores = isVenda
            ? ((Array.isArray(h.encargosAnteriores) && h.encargosAnteriores.length > 0) ? h.encargosAnteriores : (parsedMeta.encargosAnteriores || []))
            : [];
        const totalEncAnteriores = encAnteriores.reduce((acc, c) => acc + (Number(c.total) || 0), 0);
        const valorBaseAtraso = Math.max(0, valorTotal - totalEncAnteriores);
        const assignedTarget = (isVenda && statusAtual === "pendente") ? findAssignedOverdueTarget(db.historico, h.id) : null;
        const overdueInfo = (isVenda && statusAtual === "pendente" && dataVenc && !assignedTarget)
            ? calculateOverdueCharges(valorBaseAtraso, dataVenc, statusAtual)
            : null;
        const dataPagamentoHtml = (statusAtual === "pago" && h.dataPagamento)
            ? `<div style="font-size: 0.65rem; color: var(--muted); margin-top: 2px; font-weight: 600;">pago em ${formatarDataBR(h.dataPagamento)}</div>`
            : (assignedTarget
                ? `<div style="font-size: 0.64rem; color: #0369a1; margin-top: 2px; font-weight: 700;">encargos no Recibo #${esc(assignedTarget.numRecibo)}</div>`
                : (overdueInfo?.isOverdue
                    ? `<div style="font-size: 0.65rem; color: #dc2626; margin-top: 2px; font-weight: 800;">vencido há ${overdueInfo.diasAtraso}d · ${money(totalEncAnteriores + overdueInfo.valorAtualizado)}</div>`
                    : (statusAtual === "pendente" && dataVenc
                        ? `<div style="font-size: 0.65rem; color: #b45309; margin-top: 2px; font-weight: 700;">vence em ${formatarDataBR(dataVenc)}</div>`
                        : "")));
        const encargosTag = totalEncAnteriores > 0
            ? `<span class="badge amber" style="font-size:0.62rem; min-height:18px; padding:0 6px; width:fit-content;">+ ${money(totalEncAnteriores)} encargos</span>`
            : "";
        const iconBg = isVenda ? "var(--green-soft)" : "var(--red-soft)";
        const iconColor = isVenda ? "var(--green)" : "var(--red)";
        const iconArrow = isVenda
            ? `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><line x1="7" y1="17" x2="17" y2="7"></line><polyline points="7 7 17 7 17 17"></polyline></svg>`
            : `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><line x1="17" y1="7" x2="7" y2="17"></line><polyline points="17 17 7 17 7 7"></polyline></svg>`;

        const unitDisplay = isMultiItems
            ? `<span class="badge blue" style="font-size:0.62rem; min-height:18px; padding:0 6px; width:fit-content;">${itensLista.length} produtos</span>`
            : `<span><strong>Qtd:</strong> ${formatNumber(qtd)}${unidade}</span>
               <span><strong>Un:</strong> ${money(valorUnitario)}</span>`;

        return `
            <div class="item" style="border-left-color: ${corLinha}; cursor:pointer;" onclick="openEditModal(${h.id})">
                <div class="item-row">
                    <div class="extract-left-wrap">
                        <div class="extract-arrow-icon extract-icon-desktop" style="background: ${iconBg}; color: ${iconColor};">
                            ${iconArrow}
                        </div>
                        <div class="item-left">
                            <span style="font-size: 0.75rem; color: var(--muted); font-weight: 700; text-transform: uppercase; letter-spacing: 0.03em;">${formatarDataBR(h.data)}</span>
                            <div style="margin: 1px 0;"><b style="font-size: 1.02rem; color: var(--ink);">${esc(tituloTopo)}</b></div>
                            <div class="item-data-line" style="margin-top: 3px;">
                                <span><strong>${isVenda ? (isMultiItems ? 'Produtos' : 'Produto') : 'Item'}:</strong> ${esc(nomeSubtitulo || "-")}</span>
                                ${unitDisplay}
                                ${encargosTag}
                                ${obsText ? `<span><strong>Obs:</strong> ${esc(obsText)}</span>` : ''}
                            </div>
                        </div>
                    </div>
                    <div class="item-right">
                        <div class="extract-arrow-icon extract-icon-mobile" style="background: ${iconBg}; color: ${iconColor};">
                            ${iconArrow}
                        </div>
                        <b style="color: ${corLinha}; font-size: 1.15rem; font-weight: 800;">${isVenda ? '+' : '-'} ${money(valorTotal)}</b>
                        <div style="display: flex; flex-direction: column; align-items: flex-end; gap: 4px;">
                            <div class="extract-status-actions">
                                ${isVenda ? `<button type="button" class="btn-receipt-mini" onclick="openSaleReceipt(${h.id}, event)" title="Emitir Recibo"><i class="fas fa-file-invoice-dollar"></i> Recibo</button>` : ""}
                                <span class="badge ${statusAtual === "pendente" ? "amber" : "green"}" style="font-size: 0.65rem; padding: 2px 9px;">${statusAtual.toUpperCase()}</span>
                            </div>
                            ${dataPagamentoHtml}
                        </div>
                    </div>
                </div>
            </div>`;
    }).join("");
}

let saleCartItems = [];

export function renderSaleCart() {
    const container = document.getElementById("saleCartContainer");
    const list = document.getElementById("saleCartList");
    const countEl = document.getElementById("saleCartCount");
    if (!container || !list) return;

    if (saleCartItems.length === 0) {
        container.style.display = "none";
        list.innerHTML = "";
        if (countEl) countEl.textContent = "0 itens";
        return;
    }

    container.style.display = "block";
    if (countEl) {
        countEl.textContent = `${saleCartItems.length} ${saleCartItems.length === 1 ? "item" : "itens"}`;
    }

    list.innerHTML = saleCartItems.map((it, idx) => `
        <div class="sale-cart-item">
            <div class="sale-cart-item-info">
                <strong>${esc(it.nome)}</strong>
                <small>${formatNumber(it.qtd)} ${esc(it.unidade)} × ${money(it.valorUnitario)}</small>
            </div>
            <div class="sale-cart-item-right">
                <span class="sale-cart-item-sub">${money(it.qtd * it.valorUnitario)}</span>
                <button type="button" class="sale-cart-remove" onclick="removeProductFromSaleCart(${idx})" title="Remover item">
                    <i class="fas fa-times"></i>
                </button>
            </div>
        </div>
    `).join("");
}

export function addProductToSaleCart() {
    const prodSelect = document.getElementById("saleProduct");
    const qtyInput = document.getElementById("saleQty");
    const unitInput = document.getElementById("saleUnitValue");

    const prodId = prodSelect?.value;
    const prod = state.db.produtos.find(p => String(p.id) === String(prodId));
    if (!prod) return toast("Selecione um produto para adicionar!");

    const qtd = parseFloat(qtyInput?.value) || 0;
    if (qtd <= 0) return toast("Informe uma quantidade válida!");

    const valorUnitario = getValueFromMask("saleUnitValue");
    const unidade = getProductUnit(prod);

    const existing = saleCartItems.find(it => String(it.produtoId) === String(prod.id) && Math.abs(it.valorUnitario - valorUnitario) < 0.001);
    if (existing) {
        existing.qtd += qtd;
    } else {
        saleCartItems.push({
            produtoId: prod.id,
            nome: prod.nome,
            qtd,
            valorUnitario,
            unidade
        });
    }

    if (prodSelect) prodSelect.value = "";
    if (qtyInput) qtyInput.value = "1";
    if (unitInput) unitInput.value = money(0);

    renderSaleCart();
    calculateSaleTotal();
    toast(`${prod.nome} adicionado à venda!`);
}

export function removeProductFromSaleCart(index) {
    if (index < 0 || index >= saleCartItems.length) return;
    saleCartItems.splice(index, 1);
    renderSaleCart();
    calculateSaleTotal();
}

const AUTO_OBS_PENDENTE = "Aguardando Pagamento...";
const AUTO_OBS_PIX = "Pago via Pix";
const AUTO_OBS_CASH = "Pago em Dinheiro";
const AUTO_OBS_BOTH = "Pago via Pix e em Dinheiro";
const AUTO_OBS_LEGACY = "Pago em dinheiro ou via pix";

function buildPaidObsFromFlags(isPix, isCash) {
    if (isPix && isCash) return AUTO_OBS_BOTH;
    if (isPix) return AUTO_OBS_PIX;
    if (isCash) return AUTO_OBS_CASH;
    return "";
}

function isAutoGeneratedSaleObs(text) {
    const clean = String(text || "").trim().toLowerCase();
    if (!clean) return true;
    return (
        clean === AUTO_OBS_PENDENTE.toLowerCase() ||
        clean === "aguardando pagamento" ||
        clean === AUTO_OBS_PIX.toLowerCase() ||
        clean === AUTO_OBS_CASH.toLowerCase() ||
        clean === AUTO_OBS_BOTH.toLowerCase() ||
        clean === AUTO_OBS_LEGACY.toLowerCase()
    );
}

export function syncSalePaymentMethodsObs(mode = "sale") {
    const isEdit = mode === "edit";
    const pixEl = document.getElementById(isEdit ? "editPayPix" : "salePayPix");
    const cashEl = document.getElementById(isEdit ? "editPayCash" : "salePayCash");
    const obsEl = document.getElementById(isEdit ? "editObs" : "saleObs");
    if (!obsEl) return;

    const generated = buildPaidObsFromFlags(Boolean(pixEl?.checked), Boolean(cashEl?.checked));
    if (isAutoGeneratedSaleObs(obsEl.value)) {
        obsEl.value = generated;
    } else if (generated) {
        obsEl.value = generated;
    }
}

export function setSaleDueDateOffset(days, mode = "sale") {
    const isEdit = mode === "edit";
    const baseEl = document.getElementById(isEdit ? "editDate" : "saleDate");
    const dueEl = document.getElementById(isEdit ? "editDueDate" : "saleDueDate");
    if (!dueEl) return;
    dueEl.value = addDaysISO(baseEl?.value || getTodayISO(), days);
}

export function syncSaleObsByStatus() {
    const statusEl = document.getElementById("saleStatus");
    const obsEl = document.getElementById("saleObs");
    const wrapEl = document.getElementById("salePaymentMethodsWrap");
    const dueWrapEl = document.getElementById("saleDueDateWrap");
    const dueInputEl = document.getElementById("saleDueDate");
    const pixEl = document.getElementById("salePayPix");
    const cashEl = document.getElementById("salePayCash");
    if (!statusEl || !obsEl) return;

    const isPendente = String(statusEl.value || "").toLowerCase() === "pendente";
    if (wrapEl) wrapEl.style.display = isPendente ? "none" : "flex";
    if (dueWrapEl) dueWrapEl.style.display = isPendente ? "block" : "none";

    if (isPendente) {
        if (pixEl) pixEl.checked = false;
        if (cashEl) cashEl.checked = false;
        if (dueInputEl && !dueInputEl.value) {
            const baseDate = document.getElementById("saleDate")?.value || getTodayISO();
            dueInputEl.value = addDaysISO(baseDate, 7);
        }
        if (isAutoGeneratedSaleObs(obsEl.value)) {
            obsEl.value = AUTO_OBS_PENDENTE;
        }
    } else {
        if (dueInputEl) dueInputEl.value = "";
        const generated = buildPaidObsFromFlags(Boolean(pixEl?.checked), Boolean(cashEl?.checked));
        if (isAutoGeneratedSaleObs(obsEl.value)) {
            obsEl.value = generated;
        }
    }
}

let salePendingCharges = { itens: [], totalMulta: 0, totalJuros: 0, totalEncargos: 0 };

export function updateSaleClientOverdueCharges() {
    const clienteNome = document.getElementById("saleClient")?.value || "";
    const saleDate = dateToISO(document.getElementById("saleDate")?.value) || getTodayISO();
    const clienteObj = (state.db.clientes || []).find(c => c.nome === clienteNome);

    salePendingCharges = getClientPendingOverdueCharges(
        state.db.historico,
        clienteNome,
        clienteObj ? clienteObj.id : null,
        saleDate
    );

    const box = document.getElementById("saleOverdueChargesBox");
    const listEl = document.getElementById("saleOverdueChargesList");
    const badgeEl = document.getElementById("saleOverdueChargesTotalBadge");
    const chkEl = document.getElementById("saleApplyOverdueCharges");

    if (box && listEl && badgeEl) {
        if (salePendingCharges.itens.length > 0) {
            box.style.display = "block";
            if (chkEl) chkEl.checked = true;
            badgeEl.textContent = `+ ${money(salePendingCharges.totalEncargos)}`;
            listEl.innerHTML = salePendingCharges.itens.map(c => `
                <div style="display:flex; justify-content:space-between; align-items:center; gap:8px; background:rgba(255,255,255,0.75); padding:5px 8px; border-radius:6px; border:1px solid #fecaca;">
                    <span>
                        <strong>Recibo Nº ${esc(c.numRecibo)}</strong> (${formatarDataBR(c.dataVenda)}) · Venc. <strong>${formatarDataBR(c.dataVencimento)}</strong> (${c.diasAtraso}d atraso)
                        <br><small style="color:#991b1b;">Base ${money(c.valorOriginal)} · Multa 2%: ${money(c.multa)} · Juros 1% a.m.: ${money(c.jurosMora)}</small>
                    </span>
                    <strong style="white-space:nowrap; color:#b91c1c;">+ ${money(c.total)}</strong>
                </div>
            `).join("");
        } else {
            box.style.display = "none";
            listEl.innerHTML = "";
        }
    }

    calculateSaleTotal();
}

export function openSaleModal() {
    saleCartItems = [];
    renderSaleCart();
    const pixEl = document.getElementById("salePayPix");
    const cashEl = document.getElementById("salePayCash");
    const dueEl = document.getElementById("saleDueDate");
    if (pixEl) pixEl.checked = false;
    if (cashEl) cashEl.checked = false;
    if (dueEl) dueEl.value = "";
    const modal = document.getElementById("saleModal");
    if (modal) modal.style.display = "flex";
    syncSaleObsByStatus();
    updateSaleClientOverdueCharges();
}

export function closeSaleModal() {
    saleCartItems = [];
    salePendingCharges = { itens: [], totalMulta: 0, totalJuros: 0, totalEncargos: 0 };
    renderSaleCart();
    const modal = document.getElementById("saleModal");
    if (modal) modal.style.display = "none";
}

export function openExpenseModal() {
    const modal = document.getElementById("expenseModal");
    if (modal) modal.style.display = "flex";
}

export function closeExpenseModal() {
    const modal = document.getElementById("expenseModal");
    if (modal) modal.style.display = "none";
}

export function updateExpenseInsumoFields() {
    const mode = document.getElementById("expenseMode")?.value || "FINANCEIRO";
    const field = document.getElementById("expenseInsumoField");
    const select = document.getElementById("expenseInsumo");
    const qtyLabel = document.getElementById("expenseQtyLabel");
    const info = document.getElementById("expenseStockInfo");
    const insumo = state.db.insumos.find(item => String(item.id) === String(select?.value));

    if (field) field.style.display = mode === "ESTOQUE" ? "block" : "none";
    if (qtyLabel) qtyLabel.textContent = mode === "ESTOQUE" && insumo ? `Qtd (${getInsumoUnit(insumo)})` : "Qtd";
    if (info) {
        if (mode !== "ESTOQUE") {
            info.textContent = "Esta despesa não altera o estoque.";
        } else if (!insumo) {
            info.textContent = "Selecione o insumo comprado.";
        } else {
            const detalhe = isRacao(insumo) ? `ração da fase ${getPhaseLabel(insumo.tipoConsumo)}` : "insumo geral";
            info.textContent = `Entrada em ${getInsumoUnit(insumo)} para ${detalhe}. Estoque atual: ${formatNumber(insumo.qtd)} ${getInsumoUnit(insumo)}.`;
        }
    }
}

export function calculateSaleTotal() {
    const cartSubtotal = saleCartItems.reduce((acc, it) => acc + ((Number(it.qtd) || 0) * (Number(it.valorUnitario) || 0)), 0);
    const prodId = document.getElementById("saleProduct")?.value;
    const qty = parseFloat(document.getElementById("saleQty")?.value) || 0;
    const unit = getValueFromMask("saleUnitValue");
    const currentItemSubtotal = prodId && qty > 0 ? (qty * unit) : 0;

    const applyCharges = Boolean(document.getElementById("saleApplyOverdueCharges")?.checked) && salePendingCharges.itens.length > 0;
    const overdueExtra = applyCharges ? (Number(salePendingCharges.totalEncargos) || 0) : 0;

    const disc = getValueFromMask("saleDiscount");
    const totalField = document.getElementById("saleTotal");
    if (totalField) totalField.value = money(Math.max(0, (cartSubtotal + currentItemSubtotal) - disc + overdueExtra));
}

export function updateProductPrice() {
    const productId = document.getElementById("saleProduct")?.value;
    const produto = state.db.produtos.find(p => String(p.id) === String(productId));
    const field = document.getElementById("saleUnitValue");
    if (field) field.value = produto ? money(produto.preco) : "";
    calculateSaleTotal();
}

export function calculateExpenseTotal() {
    const qty = parseFloat(document.getElementById("expenseQty")?.value) || 0;
    const unit = getValueFromMask("expenseUnitValue");
    const installments = parseInt(document.getElementById("expenseInstallments")?.value, 10) || 1;
    const total = qty * unit;
    const totalField = document.getElementById("expenseValue");
    const installmentField = document.getElementById("expenseInstallmentValue");

    if (totalField) totalField.value = money(total);
    if (installmentField) installmentField.value = money(installments > 0 ? total / installments : total);
}

export function toggleExpenseInstallments() {
    const method = document.getElementById("expensePaymentMethod")?.value;
    const section = document.getElementById("expenseInstallmentSection");
    if (section) section.style.display = method === "Cartão de Crédito" ? "block" : "none";
    calculateExpenseTotal();
}

export async function handleSale(e) {
    e.preventDefault();
    const { db } = state;
    const today = getTodayISO();

    // Monta lista final de itens: todos do carrinho + eventual produto ainda selecionado no topo
    const itensVenda = saleCartItems.map(it => ({ ...it }));
    const prodIdAtual = document.getElementById("saleProduct")?.value;
    const qtyAtual = parseFloat(document.getElementById("saleQty")?.value) || 0;
    if (prodIdAtual && qtyAtual > 0) {
        const prodAtual = db.produtos.find(p => String(p.id) === String(prodIdAtual));
        if (prodAtual) {
            const vuAtual = getValueFromMask("saleUnitValue");
            const unAtual = getProductUnit(prodAtual);
            const existente = itensVenda.find(it => String(it.produtoId) === String(prodAtual.id) && Math.abs(it.valorUnitario - vuAtual) < 0.001);
            if (existente) {
                existente.qtd += qtyAtual;
            } else {
                itensVenda.push({
                    produtoId: prodAtual.id,
                    nome: prodAtual.nome,
                    qtd: qtyAtual,
                    valorUnitario: vuAtual,
                    unidade: unAtual
                });
            }
        }
    }

    if (itensVenda.length === 0) return toast("Selecione ou adicione pelo menos um produto!");

    const isMulti = itensVenda.length > 1;
    const firstItem = itensVenda[0];
    const subtotalBruto = itensVenda.reduce((acc, it) => acc + (it.qtd * it.valorUnitario), 0);
    const totalQtd = itensVenda.reduce((acc, it) => acc + it.qtd, 0);
    const disc = getValueFromMask("saleDiscount");
    const applyCharges = Boolean(document.getElementById("saleApplyOverdueCharges")?.checked) && salePendingCharges.itens.length > 0;
    const encargosAnteriores = applyCharges ? salePendingCharges.itens.map(c => ({ ...c })) : null;
    const totalEncargosAnteriores = applyCharges ? (Number(salePendingCharges.totalEncargos) || 0) : 0;
    const total = Math.max(0, subtotalBruto - disc + totalEncargosAnteriores);
    const unitMedio = totalQtd > 0 ? (subtotalBruto / totalQtd) : firstItem.valorUnitario;

    const clienteNome = document.getElementById("saleClient").value || "Consumidor Geral";
    const clienteObj = db.clientes.find(c => c.nome === clienteNome);
    const statusVenda = document.getElementById("saleStatus").value;
    const dataVencimento = statusVenda === "pendente"
        ? (dateToISO(document.getElementById("saleDueDate")?.value) || "")
        : "";
    const obsLimpa = (document.getElementById("saleObs")?.value || "").trim();
    const descricaoBanco = encodeSaleItemsMetadata(obsLimpa, itensVenda, dataVencimento, encargosAnteriores);

    const transacaoId = Date.now();
    const payload = {
        id: transacaoId,
        data_transacao: document.getElementById("saleDate").value || today,
        tipo: "VENDA",
        cliente_id: clienteObj ? clienteObj.id : null,
        produto_id: firstItem.produtoId,
        quantidade: totalQtd,
        valor_unitario: isMulti ? unitMedio : firstItem.valorUnitario,
        desconto: disc || 0,
        valor_total: total,
        descricao: descricaoBanco,
        status: statusVenda,
        data_pagamento: statusVenda === "pago" ? today : null
    };

    if (supabaseClient) {
        const { error } = await supabaseClient.from('transacoes').insert(payload);
        if (error) return toast("Erro ao salvar no banco: " + error.message);
    }

    const insumoUpdatesMap = new Map();
    const alertasInsumos = [];

    itensVenda.forEach(it => {
        const prod = db.produtos.find(p => String(p.id) === String(it.produtoId) || p.nome === it.nome);
        if (!prod) return;

        if (prod.tipoOvo && db.estoque[prod.tipoOvo] !== undefined) {
            db.estoque[prod.tipoOvo] -= (prod.ovosPorItem || 0) * it.qtd;
        }

        (prod.composicao || []).forEach(itemComp => {
            const insumo = db.insumos.find(i => String(i.id) === String(itemComp.insumoId));
            if (insumo) {
                insumo.qtd = Math.max(0, (Number(insumo.qtd) || 0) - ((Number(itemComp.qtdNecessaria) || 0) * it.qtd));
                insumoUpdatesMap.set(insumo.id, insumo);
            }
        });
    });

    insumoUpdatesMap.forEach(insumo => {
        if (!isRacao(insumo)) {
            if (insumo.qtd < 1) {
                alertasInsumos.push(`${insumo.nome} esgotou`);
            } else if (insumo.qtd <= LOW_SUPPLY_THRESHOLD) {
                alertasInsumos.push(`${insumo.nome} acabando (${formatNumber(insumo.qtd)} un)`);
            }
        }
        if (supabaseClient) {
            supabaseClient.from('insumos').update({ qtd: insumo.qtd }).eq('id', insumo.id);
        }
    });

    const resumoProduto = isMulti
        ? itensVenda.map(it => `${it.qtd}x ${it.nome}`).join(" + ")
        : firstItem.nome;

    const novaVenda = {
        ...payload,
        id: transacaoId,
        data: payload.data_transacao,
        qtd: payload.quantidade,
        valorUnitario: payload.valor_unitario,
        valor: payload.valor_total,
        descricao: obsLimpa,
        cliente: clienteNome,
        produto: resumoProduto,
        unidade: isMulti ? "itens" : firstItem.unidade,
        itens: isMulti ? itensVenda : null,
        encargosAnteriores,
        dataPagamento: payload.data_pagamento || "",
        dataVencimento
    };
    db.historico.push(novaVenda);

    save();
    registrarLog({
        acao: "INCLUSAO",
        modulo: "VENDAS",
        resumo: `Venda registrada para ${clienteNome} — ${resumoProduto} (${money(total)})`,
        detalhes: {
            id: transacaoId,
            data: payload.data_transacao,
            cliente: clienteNome,
            produto: resumoProduto,
            itens: itensVenda,
            quantidade: totalQtd,
            desconto: money(disc || 0),
            valorTotal: money(total),
            status: payload.status
        }
    });
    saleCartItems = [];
    renderSaleCart();
    e.target.reset();
    setDefaultDates();
    document.getElementById("saleQty").value = "1";
    document.getElementById("saleDiscount").value = money(0);
    syncSaleObsByStatus();
    calculateSaleTotal();
    closeSaleModal();
    autoSendNewSaleReceiptWhatsApp(novaVenda, alertasInsumos);
}

export async function handleExpense(e) {
    e.preventDefault();
    const { db } = state;
    const today = getTodayISO();
    const mode = document.getElementById("expenseMode").value;
    const insumoId = document.getElementById("expenseInsumo").value;
    const insumo = db.insumos.find(i => String(i.id) === String(insumoId));
    const qtd = parseFloat(document.getElementById("expenseQty").value) || 0;
    const unit = getValueFromMask("expenseUnitValue");
    const valorTotal = qtd * unit;
    const valorUnitario = unit;

    if (mode === "ESTOQUE") {
        if (!insumo) return toast("Selecione o insumo comprado.");
        insumo.qtd = (Number(insumo.qtd) || 0) + qtd;
        if (supabaseClient) {
            const { error: errEst } = await supabaseClient.from('insumos').update({ qtd: insumo.qtd }).eq('id', insumo.id);
            if (errEst) console.warn("Erro ao atualizar estoque do insumo:", errEst.message);
        }
    }

    const transacaoId = Date.now();
    const payload = {
        id: transacaoId,
        data_transacao: document.getElementById("expenseDate").value || today,
        tipo: "SAIDA",
        quantidade: qtd,
        valor_unitario: valorUnitario,
        valor_total: valorTotal,
        descricao: document.getElementById("expenseDesc").value || (insumo ? `Compra de ${insumo.nome}` : "Despesa"),
        status: "pago",
        data_pagamento: today
    };

    if (supabaseClient) {
        const { error } = await supabaseClient.from('transacoes').insert(payload);
        if (error) return toast("Erro no banco: " + error.message);
    }

    db.historico.push({
        ...payload,
        id: transacaoId,
        data: payload.data_transacao,
        qtd: payload.quantidade,
        valorUnitario: payload.valor_unitario,
        valor: payload.valor_total,
        categoria: mode === "ESTOQUE" ? "INSUMO" : "DESPESA",
        insumo: mode === "ESTOQUE" && insumo ? insumo.nome : "",
        insumoId: mode === "ESTOQUE" && insumo ? insumo.id : "",
        unidade: mode === "ESTOQUE" && insumo ? getInsumoUnit(insumo) : "",
        formaPagamento: document.getElementById("expensePaymentMethod").value,
        parcelas: parseInt(document.getElementById("expenseInstallments")?.value, 10) || 1,
        vencimentoDia: document.getElementById("expenseDueDay")?.value || "",
        dataPagamento: today
    });

    save();
    registrarLog({
        acao: "INCLUSAO",
        modulo: "DESPESAS",
        resumo: `Despesa registrada: ${payload.descricao} (${money(valorTotal)})`,
        detalhes: {
            id: transacaoId,
            data: payload.data_transacao,
            modalidade: mode,
            insumo: insumo ? insumo.nome : "-",
            descricao: payload.descricao,
            quantidade: qtd,
            valorUnitario: money(valorUnitario),
            valorTotal: money(valorTotal),
            formaPagamento: document.getElementById("expensePaymentMethod")?.value || ""
        }
    });
    e.target.reset();
    setDefaultDates();
    document.getElementById("expenseQty").value = "1";
    document.getElementById("expenseUnitValue").value = money(0);
    calculateExpenseTotal();
    updateExpenseInsumoFields();
    closeExpenseModal();
    toast(mode === "ESTOQUE" ? "Despesa registrada e estoque atualizado!" : "Despesa registrada!");
}

export async function deleteItem(collection, id) {
    if (!isCurrentUserAdmin()) return toast("Acesso restrito: apenas administradores podem excluir registros.");
    const { db } = state;
    if (!Array.isArray(db[collection])) return;

    const itemParaExcluir = db[collection].find(item => item.id === id);
    if (!itemParaExcluir) return;

    if (!confirm("Excluir este item? O estoque será ajustado automaticamente.")) return toast("Operação cancelada.");

    if (supabaseClient) {
        const tableMap = {
            historico: 'transacoes',
            coletas: 'producao_diaria',
            clientes: 'clientes',
            produtos: 'produtos',
            insumos: 'insumos'
        };
        const table = tableMap[collection];
        const { error } = await supabaseClient.from(table).delete().eq('id', id);
        if (error) return toast("Erro ao excluir no banco: " + error.message);
    }

    if (collection === 'coletas') {
        const tipoOvo = itemParaExcluir.tipo;
        const qtdLiquida = Number(itemParaExcluir.liquido) || 0;

        if (db.estoque[tipoOvo] !== undefined) {
            db.estoque[tipoOvo] = (Number(db.estoque[tipoOvo]) || 0) - qtdLiquida;
            if (db.estoque[tipoOvo] < 0) db.estoque[tipoOvo] = 0;
        }
    }

    db[collection] = db[collection].filter(item => item.id !== id);
    save();
    const mapModulo = {
        historico: "VENDAS",
        coletas: "PRODUCAO",
        clientes: "CLIENTES",
        produtos: "PRODUTOS",
        insumos: "INSUMOS"
    };
    const nomeItem = itemParaExcluir.nome || itemParaExcluir.cliente || itemParaExcluir.descricao || `Coleta ${formatarDataBR(itemParaExcluir.data)} (${itemParaExcluir.tipo || ""})`;
    registrarLog({
        acao: "EXCLUSAO",
        modulo: mapModulo[collection] || "SISTEMA",
        resumo: `Registro excluído em ${collection}: ${nomeItem}`,
        detalhes: itemParaExcluir
    });
    toast("Item excluído e estoque atualizado.");
}

let editSaleItems = [];
let editSaleOriginalItems = [];
let editSaleCharges = [];

function parseCurrencyString(val) {
    if (typeof val === "number") return val;
    const raw = String(val || "").trim();
    if (!raw) return 0;
    const cleaned = raw.replace(/[^\d,.-]/g, "");
    if (cleaned.includes(",")) {
        return parseFloat(cleaned.replace(/\./g, "").replace(",", ".")) || 0;
    }
    return parseFloat(cleaned) || 0;
}

export function renderEditSaleItems() {
    const list = document.getElementById("editSaleItemsList");
    const countEl = document.getElementById("editSaleItemsCount");
    if (!list) return;

    if (countEl) {
        countEl.textContent = `${editSaleItems.length} ${editSaleItems.length === 1 ? "produto" : "produtos"}`;
    }

    if (editSaleItems.length === 0) {
        list.innerHTML = `<div style="text-align:center; font-size:0.8rem; color:var(--muted); padding:10px;">Nenhum produto na venda. Adicione abaixo.</div>`;
        return;
    }

    list.innerHTML = editSaleItems.map((it, idx) => {
        const sub = (Number(it.qtd) || 0) * (Number(it.valorUnitario) || 0);
        return `
            <div class="edit-sale-item-row">
                <div class="edit-sale-item-top">
                    <div class="edit-sale-item-title">
                        <span>${esc(it.nome)}</span>
                        <span class="badge blue" style="font-size:0.62rem; min-height:18px; padding:0 6px;">${esc(it.unidade || "un")}</span>
                    </div>
                    <button type="button" class="sale-cart-remove" onclick="removeProductFromEditSale(${idx})" title="Remover produto">
                        <i class="fas fa-times"></i>
                    </button>
                </div>
                <div class="edit-sale-item-controls">
                    <div class="mini-field">
                        <label>Qtd (${esc(it.unidade || "un")})</label>
                        <input type="number" step="1" min="0" value="${it.qtd}" oninput="updateEditSaleItemField(${idx}, 'qtd', this.value)">
                    </div>
                    <div class="mini-field">
                        <label>V. Unitário (R$)</label>
                        <input type="text" inputmode="decimal" value="${money(it.valorUnitario)}" onchange="updateEditSaleItemField(${idx}, 'valorUnitario', this.value)">
                    </div>
                    <div class="edit-sale-item-sub" id="editSaleItemSub_${idx}">${money(sub)}</div>
                </div>
            </div>
        `;
    }).join("");
}

export function updateEditSaleItemField(index, field, value) {
    const it = editSaleItems[index];
    if (!it) return;
    if (field === "qtd") {
        it.qtd = Math.max(0, parseFloat(value) || 0);
    } else if (field === "valorUnitario") {
        it.valorUnitario = Math.max(0, parseCurrencyString(value));
    }
    const subEl = document.getElementById(`editSaleItemSub_${index}`);
    if (subEl) subEl.textContent = money((Number(it.qtd) || 0) * (Number(it.valorUnitario) || 0));
    calcEditTotal();
}

export function removeProductFromEditSale(index) {
    if (index < 0 || index >= editSaleItems.length) return;
    editSaleItems.splice(index, 1);
    renderEditSaleItems();
    calcEditTotal();
}

export function addProductToEditSale() {
    const sel = document.getElementById("editAddProductSelect");
    const prodId = sel?.value;
    if (!prodId) return toast("Selecione um produto para adicionar!");

    const prod = state.db.produtos.find(p => String(p.id) === String(prodId));
    if (!prod) return;

    const existing = editSaleItems.find(it => String(it.produtoId) === String(prod.id));
    if (existing) {
        existing.qtd = (Number(existing.qtd) || 0) + 1;
    } else {
        editSaleItems.push({
            produtoId: prod.id,
            nome: prod.nome,
            qtd: 1,
            valorUnitario: Number(prod.preco) || 0,
            unidade: getProductUnit(prod)
        });
    }

    if (sel) sel.value = "";
    renderEditSaleItems();
    calcEditTotal();
}

export function openEditModal(id) {
    if (!isCurrentUserAdmin()) {
        const item = state.db.historico.find(h => h.id === id);
        if (item && item.tipo === "VENDA" && typeof window.openSaleReceipt === "function") {
            return window.openSaleReceipt(id);
        }
        return toast("Apenas administradores podem editar ou excluir lançamentos.");
    }
    const item = state.db.historico.find(h => h.id === id);
    if (!item) return;

    const isVenda = item.tipo === "VENDA";
    const parsedMeta = parseSaleItemsMetadata(item.descricao);
    const descLimpa = parsedMeta.obsLimpa;

    document.getElementById("editId").value = item.id;
    document.getElementById("editDate").value = dateToISO(item.data);
    document.getElementById("editCliente").value = item.cliente || descLimpa || item.insumo || "";
    document.getElementById("editQty").value = item.qtd ?? item.quantidade ?? 0;
    document.getElementById("editUnit").value = money(item.valorUnitario || 0);
    document.getElementById("editDisc").value = money(item.desconto || 0);
    document.getElementById("editTotal").value = money(item.valor || 0);
    document.getElementById("editStatus").value = item.status || "pago";
    document.getElementById("editObs").value = descLimpa || "";
    document.getElementById("editPaymentDate").value = item.dataPagamento || "";
    const editDueInput = document.getElementById("editDueDate");
    if (editDueInput) {
        editDueInput.value = isVenda ? (dateToISO(item.dataVencimento || parsedMeta.dataVencimento) || "") : "";
    }

    const productsSection = document.getElementById("editSaleProductsSection");
    const singleQtyUnitRow = document.getElementById("editSingleQtyUnitRow");
    const addProdSel = document.getElementById("editAddProductSelect");

    if (isVenda) {
        editSaleCharges = (Array.isArray(item.encargosAnteriores) && item.encargosAnteriores.length > 0)
            ? item.encargosAnteriores.map(c => ({ ...c }))
            : (Array.isArray(parsedMeta.encargosAnteriores) ? parsedMeta.encargosAnteriores.map(c => ({ ...c })) : []);

        const resolvedItems = (Array.isArray(item.itens) && item.itens.length > 0)
            ? item.itens
            : parsedMeta.itens;

        if (Array.isArray(resolvedItems) && resolvedItems.length > 0) {
            editSaleItems = resolvedItems.map(it => {
                const pCad = state.db.produtos.find(p => String(p.id) === String(it.produtoId) || p.nome === it.nome);
                return {
                    produtoId: it.produtoId ?? pCad?.id ?? null,
                    nome: it.nome || pCad?.nome || "Produto",
                    qtd: Number(it.qtd) || 0,
                    valorUnitario: Number(it.valorUnitario) || 0,
                    unidade: it.unidade || (pCad ? getProductUnit(pCad) : "un")
                };
            });
        } else {
            const pCad = state.db.produtos.find(p => String(p.id) === String(item.produto_id) || p.nome === item.produto);
            const qtdSingle = Number(item.qtd ?? item.quantidade) || 1;
            const totalEnc = editSaleCharges.reduce((acc, c) => acc + (Number(c.total) || 0), 0);
            const vuSingle = Number(item.valorUnitario) || (qtdSingle > 0 ? Math.max(0, (Number(item.valor) || 0) - totalEnc) / qtdSingle : 0);
            editSaleItems = [{
                produtoId: item.produto_id ?? pCad?.id ?? null,
                nome: item.produto || pCad?.nome || "Produto",
                qtd: qtdSingle,
                valorUnitario: vuSingle,
                unidade: item.unidade || (pCad ? getProductUnit(pCad) : "un")
            }];
        }
        editSaleOriginalItems = editSaleItems.map(it => ({ ...it }));

        if (addProdSel) {
            addProdSel.innerHTML = '<option value="">+ Adicionar outro produto...</option>' +
                (state.db.produtos || []).map(p => `<option value="${p.id}">${esc(p.nome)} (${money(p.preco)})</option>`).join("");
        }
        if (productsSection) productsSection.style.display = "block";
        if (singleQtyUnitRow) singleQtyUnitRow.style.display = "none";
        renderEditSaleItems();
        calcEditTotal();
    } else {
        editSaleItems = [];
        editSaleOriginalItems = [];
        editSaleCharges = [];
        if (productsSection) productsSection.style.display = "none";
        if (singleQtyUnitRow) singleQtyUnitRow.style.display = "grid";
    }

    const editChargesInfo = document.getElementById("editOverdueChargesInfo");
    const editChargesList = document.getElementById("editOverdueChargesList");
    const editChargesBadge = document.getElementById("editOverdueChargesBadge");
    if (editChargesInfo && editChargesList && editChargesBadge) {
        if (isVenda && editSaleCharges.length > 0) {
            const totalEnc = editSaleCharges.reduce((acc, c) => acc + (Number(c.total) || 0), 0);
            editChargesInfo.style.display = "block";
            editChargesBadge.textContent = `+ ${money(totalEnc)}`;
            editChargesList.innerHTML = editSaleCharges.map(c =>
                `<div>Recibo Nº ${esc(c.numRecibo)} (venc. ${formatarDataBR(c.dataVencimento)}, ${c.diasAtraso}d): Multa ${money(c.multa)} + Juros ${money(c.jurosMora)} = <strong>${money(c.total)}</strong></div>`
            ).join("");
        } else {
            editChargesInfo.style.display = "none";
            editChargesList.innerHTML = "";
        }
    }

    const obsLower = String(descLimpa || "").toLowerCase();
    const editPixEl = document.getElementById("editPayPix");
    const editCashEl = document.getElementById("editPayCash");
    if (editPixEl) editPixEl.checked = isVenda && obsLower.includes("pix");
    if (editCashEl) editCashEl.checked = isVenda && obsLower.includes("dinheiro");

    const btnReceipt = document.getElementById("btnEditModalReceipt");
    if (btnReceipt) {
        btnReceipt.style.display = isVenda ? "inline-flex" : "none";
    }
    togglePaymentDateField(false);
    document.getElementById("editModal").style.display = "flex";
}

export function closeEditModal() {
    editSaleItems = [];
    editSaleOriginalItems = [];
    editSaleCharges = [];
    document.getElementById("editModal").style.display = "none";
}

export function togglePaymentDateField(autoFillObs = false) {
    const statusSelect = document.getElementById("editStatus");
    const paymentDateField = document.getElementById("editPaymentDate");
    if (!statusSelect || !paymentDateField) return;

    const isPago = statusSelect.value === "pago";
    const field = paymentDateField.closest('.field');
    if (field) {
        field.style.display = isPago ? "block" : "none";
    }

    const id = parseFloat(document.getElementById("editId")?.value);
    const item = state.db.historico.find(h => h.id === id);
    const isVenda = item && item.tipo === "VENDA";

    const dueField = document.getElementById("editDueDateField");
    const dueInput = document.getElementById("editDueDate");
    if (dueField) {
        dueField.style.display = (isVenda && !isPago) ? "block" : "none";
    }

    const payWrap = document.getElementById("editPaymentMethodsWrap");
    const editPixEl = document.getElementById("editPayPix");
    const editCashEl = document.getElementById("editPayCash");
    if (payWrap) {
        payWrap.style.display = (isVenda && isPago) ? "flex" : "none";
    }

    if (autoFillObs && isVenda) {
        const obsEl = document.getElementById("editObs");
        if (!isPago && dueInput && !dueInput.value) {
            const baseDate = document.getElementById("editDate")?.value || getTodayISO();
            dueInput.value = addDaysISO(baseDate, 7);
        }
        if (!obsEl) return;
        if (!isPago) {
            if (editPixEl) editPixEl.checked = false;
            if (editCashEl) editCashEl.checked = false;
            if (isAutoGeneratedSaleObs(obsEl.value)) {
                obsEl.value = AUTO_OBS_PENDENTE;
            }
        } else {
            const generated = buildPaidObsFromFlags(Boolean(editPixEl?.checked), Boolean(editCashEl?.checked));
            if (isAutoGeneratedSaleObs(obsEl.value)) {
                obsEl.value = generated;
            }
        }
    }
}

export function calcEditTotal() {
    const d = getValueFromMask("editDisc");
    const extraCharges = editSaleCharges.reduce((acc, c) => acc + (Number(c.total) || 0), 0);
    if (editSaleItems.length > 0) {
        const subtotal = editSaleItems.reduce((acc, it) => acc + ((Number(it.qtd) || 0) * (Number(it.valorUnitario) || 0)), 0);
        document.getElementById("editTotal").value = money(Math.max(0, subtotal - d + extraCharges));
        return;
    }
    const q = parseFloat(document.getElementById("editQty").value) || 0;
    const u = getValueFromMask("editUnit");
    document.getElementById("editTotal").value = money(Math.max(0, (q * u) - d + extraCharges));
}

export async function handleEdit(e) {
    e.preventDefault();
    if (!isCurrentUserAdmin()) return toast("Acesso restrito: apenas administradores podem editar lançamentos.");
    const { db } = state;
    const id = parseFloat(document.getElementById("editId").value);
    const item = db.historico.find(h => h.id === id);
    if (!item) return;

    const today = getTodayISO();
    const oldStatus = String(item.status || "pago").toLowerCase();
    const newStatus = document.getElementById("editStatus").value;
    const mudancaParaPago = item.tipo === "VENDA" && oldStatus === "pendente" && String(newStatus).toLowerCase() === "pago";
    let newPaymentDate = document.getElementById("editPaymentDate").value;

    if (newStatus === "pago" && !newPaymentDate) newPaymentDate = today;
    else if (newStatus !== "pago") newPaymentDate = "";

    item.dataPagamento = newPaymentDate;
    item.data = document.getElementById("editDate").value;
    item.desconto = getValueFromMask("editDisc");
    item.status = newStatus;
    item.descricao = (document.getElementById("editObs").value || "").trim();
    item.dataVencimento = (item.tipo === "VENDA" && String(newStatus).toLowerCase() === "pendente")
        ? (dateToISO(document.getElementById("editDueDate")?.value) || "")
        : "";

    if (item.tipo === "VENDA") {
        const validItems = editSaleItems.filter(it => (Number(it.qtd) || 0) > 0);
        if (validItems.length === 0) {
            return toast("Adicione pelo menos um produto com quantidade maior que zero!");
        }

        // Reconcilia diferença de estoque (ovos e insumos) entre itens antigos e novos
        const touchedInsumos = new Map();
        const applyStockDelta = (itemsArr, direction) => {
            // direction: +1 devolve ao estoque, -1 desconta do estoque
            itemsArr.forEach(it => {
                const prod = db.produtos.find(p => String(p.id) === String(it.produtoId) || p.nome === it.nome);
                const q = Number(it.qtd) || 0;
                if (!prod || q <= 0) return;
                if (prod.tipoOvo && db.estoque[prod.tipoOvo] !== undefined) {
                    db.estoque[prod.tipoOvo] += direction * ((Number(prod.ovosPorItem) || 0) * q);
                }
                (prod.composicao || []).forEach(comp => {
                    const ins = db.insumos.find(i => String(i.id) === String(comp.insumoId));
                    if (ins) {
                        ins.qtd = Math.max(0, (Number(ins.qtd) || 0) + direction * ((Number(comp.qtdNecessaria) || 0) * q));
                        touchedInsumos.set(ins.id, ins);
                    }
                });
            });
        };
        applyStockDelta(editSaleOriginalItems, +1);
        applyStockDelta(validItems, -1);
        if (supabaseClient && touchedInsumos.size > 0) {
            touchedInsumos.forEach(ins => {
                supabaseClient.from('insumos').update({ qtd: ins.qtd }).eq('id', ins.id);
            });
        }

        const isMulti = validItems.length > 1;
        const firstIt = validItems[0];
        const subtotalBruto = validItems.reduce((acc, it) => acc + (it.qtd * it.valorUnitario), 0);
        const totalQtd = validItems.reduce((acc, it) => acc + it.qtd, 0);

        item.cliente = document.getElementById("editCliente").value;
        item.produto_id = firstIt.produtoId ?? item.produto_id;
        item.produto = isMulti
            ? validItems.map(it => `${it.qtd}x ${it.nome}`).join(" + ")
            : firstIt.nome;
        item.unidade = isMulti ? "itens" : (firstIt.unidade || "un");
        item.itens = isMulti ? validItems : null;
        item.encargosAnteriores = editSaleCharges.length > 0 ? editSaleCharges.map(c => ({ ...c })) : null;
        const totalEncEdit = editSaleCharges.reduce((acc, c) => acc + (Number(c.total) || 0), 0);
        item.qtd = totalQtd;
        item.valorUnitario = isMulti ? (totalQtd > 0 ? subtotalBruto / totalQtd : 0) : firstIt.valorUnitario;
        item.valor = Math.max(0, subtotalBruto - item.desconto + totalEncEdit);
    } else {
        item.qtd = parseFloat(document.getElementById("editQty").value) || 0;
        item.valorUnitario = getValueFromMask("editUnit");
        item.valor = getValueFromMask("editTotal");
        if (item.tipo === "SAIDA" && !item.insumo) item.descricao = document.getElementById("editCliente").value;
    }

    if (supabaseClient) {
        const updatePayload = {
            data_transacao: item.data,
            quantidade: item.qtd,
            valor_unitario: item.valorUnitario,
            desconto: item.desconto,
            valor_total: item.valor,
            status: item.status,
            descricao: encodeSaleItemsMetadata(item.descricao, item.itens, item.dataVencimento, item.encargosAnteriores),
            data_pagamento: item.dataPagamento || null
        };
        if (item.tipo === "VENDA" && item.produto_id) {
            updatePayload.produto_id = item.produto_id;
        }
        await supabaseClient.from('transacoes').update(updatePayload).eq('id', id);
    }

    save();
    registrarLog({
        acao: "EDICAO",
        modulo: item.tipo === "VENDA" ? "VENDAS" : "DESPESAS",
        resumo: `Lançamento #${id} editado (${item.cliente || item.descricao || item.produto} — ${money(item.valor)})`,
        detalhes: {
            id,
            tipo: item.tipo,
            data: item.data,
            clienteOuDescricao: item.cliente || item.descricao,
            quantidade: item.qtd,
            valorTotal: money(item.valor),
            status: item.status
        }
    });
    closeEditModal();
    if (mudancaParaPago) {
        autoSendPaidReceiptWhatsApp(item);
    } else {
        toast("Alterações salvas!");
    }
}

export function deleteCurrentItem() {
    if (!isCurrentUserAdmin()) return toast("Acesso restrito: apenas administradores podem excluir registros.");
    const { db } = state;
    const id = parseFloat(document.getElementById("editId").value);
    const item = db.historico.find(h => h.id === id);

    if (!item) return;

    const isVenda = item.tipo === "VENDA";
    const heading = document.getElementById("deleteTxHeading");
    const summaryBox = document.getElementById("deleteTxSummaryBox");
    const stockNotice = document.getElementById("deleteTxStockNotice");
    const confirmBtn = document.getElementById("btnConfirmDeleteTx");

    if (heading) {
        heading.textContent = isVenda
            ? "Excluir permanentemente esta venda?"
            : "Excluir permanentemente esta saída / despesa?";
    }

    const qtd = Number(item.qtd ?? item.quantidade) || 0;
    const un = item.unidade || "un";
    const titulo = isVenda ? (item.cliente || "Consumidor Geral") : (item.descricao || item.insumo || "Despesa");
    const sub = isVenda ? (item.produto || "Produto") : (item.insumo || item.categoria || "Saída Financeira");

    if (summaryBox) {
        summaryBox.innerHTML = `
            <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:6px;">
                <span class="badge ${isVenda ? 'green' : 'red'}" style="font-size:0.65rem;">${isVenda ? 'VENDA' : 'SAÍDA / DESPESA'}</span>
                <span style="font-size:0.76rem; color:var(--muted); font-weight:700;">${formatarDataBR(item.data)}</span>
            </div>
            <div style="font-weight:800; font-size:0.95rem; color:var(--ink);">${esc(titulo)}</div>
            <div style="display:flex; justify-content:space-between; align-items:center; margin-top:4px; color:var(--ink-soft); font-size:0.82rem;">
                <span>${esc(sub)} (${formatNumber(qtd)} ${esc(un)})</span>
                <strong style="color:${isVenda ? 'var(--green)' : 'var(--red)'}; font-size:0.95rem;">${money(item.valor)}</strong>
            </div>
        `;
    }

    const estornos = [];
    if (isVenda) {
        const itensEstorno = Array.isArray(item.itens) && item.itens.length > 0
            ? item.itens
            : [{ produtoId: item.produto_id, nome: item.produto, qtd }];

        itensEstorno.forEach(it => {
            const produto = db.produtos.find(p => String(p.id) === String(it.produtoId) || p.nome === it.nome);
            const qtdIt = Number(it.qtd) || 0;
            if (produto && qtdIt > 0) {
                if (produto.tipoOvo && db.estoque[produto.tipoOvo] !== undefined) {
                    const ovosDevolver = (Number(produto.ovosPorItem) || 0) * qtdIt;
                    if (ovosDevolver > 0) {
                        estornos.push(`<li>🥚 <strong>+${ovosDevolver.toLocaleString('pt-BR')} Ovos (${esc(produto.tipoOvo)})</strong> retornarão ao estoque de ovos.</li>`);
                    }
                }
                if (Array.isArray(produto.composicao)) {
                    produto.composicao.forEach(comp => {
                        const insumoNoBanco = db.insumos.find(i => String(i.id) === String(comp.insumoId));
                        if (insumoNoBanco) {
                            const qtdInsumo = (Number(comp.qtdNecessaria) || 0) * qtdIt;
                            if (qtdInsumo > 0) {
                                estornos.push(`<li>📦 <strong>+${formatNumber(qtdInsumo)} ${esc(getInsumoUnit(insumoNoBanco))} de ${esc(insumoNoBanco.nome)}</strong> retornará ao estoque de insumos.</li>`);
                            }
                        }
                    });
                }
            }
        });
    } else if (item.tipo === "SAIDA" && item.categoria === "INSUMO" && item.insumoId) {
        const insumoNoBanco = db.insumos.find(i => String(i.id) === String(item.insumoId));
        if (insumoNoBanco && qtd > 0) {
            estornos.push(`<li>📦 <strong>-${formatNumber(qtd)} ${esc(getInsumoUnit(insumoNoBanco))} de ${esc(insumoNoBanco.nome)}</strong> será deduzido (estornado) do estoque de insumos.</li>`);
        }
    }

    if (stockNotice) {
        if (estornos.length > 0) {
            stockNotice.style.display = "block";
            stockNotice.innerHTML = `
                <div style="font-weight:800; margin-bottom:4px; display:flex; align-items:center; gap:6px;">
                    <i class="fas fa-boxes"></i> Estorno Automático de Estoque:
                </div>
                <ul style="margin:0; padding-left:18px; display:flex; flex-direction:column; gap:3px;">
                    ${estornos.join("")}
                </ul>
            `;
        } else {
            stockNotice.style.display = "block";
            stockNotice.innerHTML = `
                <div style="font-weight:700; display:flex; align-items:center; gap:6px;">
                    <i class="fas fa-info-circle"></i> Este lançamento será removido do extrato financeiro (sem impacto no estoque físico).
                </div>
            `;
        }
    }

    if (confirmBtn) {
        confirmBtn.innerHTML = `<i class="fas fa-trash-alt"></i> ${estornos.length > 0 ? "Excluir e Estornar" : "Sim, Excluir"}`;
    }

    const modal = document.getElementById("deleteTransactionModal");
    if (modal) modal.style.display = "flex";
}

export function closeDeleteTransactionModal() {
    const modal = document.getElementById("deleteTransactionModal");
    if (modal) modal.style.display = "none";
}

export async function confirmDeleteCurrentItem() {
    if (!isCurrentUserAdmin()) return toast("Acesso restrito: apenas administradores podem excluir registros.");
    const { db } = state;
    const id = parseFloat(document.getElementById("editId").value);
    const item = db.historico.find(h => h.id === id);

    if (!item) {
        closeDeleteTransactionModal();
        return;
    }

    const confirmBtn = document.getElementById("btnConfirmDeleteTx");
    const originalHtml = confirmBtn ? confirmBtn.innerHTML : "";
    if (confirmBtn) {
        confirmBtn.disabled = true;
        confirmBtn.innerHTML = `<i class="fas fa-spinner fa-spin"></i> Excluindo...`;
    }

    try {
        if (supabaseClient) {
            const { error } = await supabaseClient.from('transacoes').delete().eq('id', id);
            if (error) {
                toast("Erro ao excluir no banco!");
                return;
            }
        }

        if (item.tipo === "VENDA") {
            const itensDevolver = Array.isArray(item.itens) && item.itens.length > 0
                ? item.itens
                : [{ produtoId: item.produto_id, nome: item.produto, qtd: Number(item.qtd) || 0 }];

            itensDevolver.forEach(it => {
                const produto = db.produtos.find(p => String(p.id) === String(it.produtoId) || p.nome === it.nome);
                const qtdVendida = Number(it.qtd) || 0;
                if (produto && qtdVendida > 0) {
                    if (produto.tipoOvo && db.estoque[produto.tipoOvo] !== undefined) {
                        const ovosParaDevolver = (Number(produto.ovosPorItem) || 0) * qtdVendida;
                        db.estoque[produto.tipoOvo] += ovosParaDevolver;
                    }

                    if (Array.isArray(produto.composicao)) {
                        produto.composicao.forEach(comp => {
                            const insumoNoBanco = db.insumos.find(i => String(i.id) === String(comp.insumoId));
                            if (insumoNoBanco) {
                                const qtdInsumoParaDevolver = (Number(comp.qtdNecessaria) || 0) * qtdVendida;
                                insumoNoBanco.qtd = (Number(insumoNoBanco.qtd) || 0) + qtdInsumoParaDevolver;
                                if (supabaseClient) supabaseClient.from('insumos').update({ qtd: insumoNoBanco.qtd }).eq('id', insumoNoBanco.id);
                            }
                        });
                    }
                }
            });
        }

        if (item.tipo === "SAIDA" && item.categoria === "INSUMO" && item.insumoId) {
            const insumoNoBanco = db.insumos.find(i => String(i.id) === String(item.insumoId));
            if (insumoNoBanco) {
                insumoNoBanco.qtd = (Number(insumoNoBanco.qtd) || 0) - (Number(item.qtd) || 0);
                if (insumoNoBanco.qtd < 0) insumoNoBanco.qtd = 0;
                if (supabaseClient) supabaseClient.from('insumos').update({ qtd: insumoNoBanco.qtd }).eq('id', insumoNoBanco.id);
            }
        }

        db.historico = db.historico.filter(h => h.id !== id);

        save();
        registrarLog({
            acao: "EXCLUSAO",
            modulo: item.tipo === "VENDA" ? "VENDAS" : "DESPESAS",
            resumo: `${item.tipo === "VENDA" ? "Venda" : "Despesa"} excluída: ${item.cliente || item.descricao || item.produto} (${money(item.valor)})`,
            detalhes: {
                id: item.id,
                tipo: item.tipo,
                data: item.data,
                cliente: item.cliente || "-",
                produto: item.produto || item.insumo || "-",
                quantidade: item.qtd,
                valorTotal: money(item.valor)
            }
        });
        closeDeleteTransactionModal();
        closeEditModal();
        toast(item.tipo === "VENDA" ? "Venda excluída e estoques estornados!" : "Saída excluída e estoque atualizado!");
    } finally {
        if (confirmBtn) {
            confirmBtn.disabled = false;
            confirmBtn.innerHTML = originalHtml;
        }
    }
}

