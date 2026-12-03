import { LOW_SUPPLY_THRESHOLD } from '../config/constants.js';
import { state, save, isCurrentUserAdmin } from '../state/store.js';
import { supabaseClient } from '../services/supabase.js';
import { registrarLog } from '../services/logger.js';
import {
    esc,
    money,
    formatNumber,
    getInsumoUnit,
    isRacao,
    getPhaseLabel,
    normalizeEggType,
    isEggProduct,
    getProductSegment,
    getValueFromMask
} from '../utils/formatters.js';
import { iconSvg, deleteIcon, toast } from '../utils/icons.js';

function getClientesOrdenados() {
    return [...(state.db?.clientes || [])].sort((a, b) =>
        String(a?.nome || "").trim().localeCompare(String(b?.nome || "").trim(), "pt-BR", { sensitivity: "base" })
    );
}

export function renderSelects() {
    const { db } = state;
    const clientesOrdenados = getClientesOrdenados();

    const clients = document.getElementById("saleClient");
    if (clients) {
        clients.innerHTML = '<option value="">Consumidor Geral</option>' +
            clientesOrdenados.map(c => `<option value="${esc(c.nome)}">${esc(c.nome)}</option>`).join("");
    }

    const products = document.getElementById("saleProduct");
    if (products) {
        products.innerHTML = '<option value="">Selecione um produto...</option>' +
            db.produtos.map(p => `<option value="${p.id}">${esc(p.nome)}</option>`).join("");
    }

    atualizarSelectInsumosDespesa();
}

export function atualizarSelectInsumosDespesa() {
    const select = document.getElementById("expenseInsumo");
    if (!select) return;

    select.innerHTML = '<option value="">Selecione...</option>' + state.db.insumos.map(ins => `
        <option value="${ins.id}">${esc(ins.nome)} (${getInsumoUnit(ins)})</option>
    `).join("");
}

export function renderLists() {
    renderClients();
    renderProducts();
    renderInsumos();
}

export function renderClients() {
    const list = document.getElementById("clientList");
    if (!list) return;
    const countEl = document.getElementById("clientListCount");
    const term = (document.getElementById("searchClientInput")?.value || "").trim().toLowerCase();

    const todos = getClientesOrdenados();
    const filtrados = term
        ? todos.filter(c =>
            String(c.nome || "").toLowerCase().includes(term) ||
            String(c.cidade || "").toLowerCase().includes(term) ||
            String(c.telefone || "").toLowerCase().includes(term)
        )
        : todos;

    if (countEl) {
        countEl.textContent = `${filtrados.length} ${filtrados.length === 1 ? "cliente" : "clientes"}`;
    }

    if (filtrados.length === 0) {
        list.innerHTML = `<div class="cadastro-empty-list"><i class="fas fa-user-slash"></i><span>${term ? "Nenhum cliente encontrado para a busca." : "Nenhum cliente cadastrado ainda."}</span></div>`;
        return;
    }

    list.innerHTML = filtrados.map(c => `
        <div class="item">
            <div style="display: flex; flex-direction: column; align-items: flex-start;">
                <b style="font-size: 1.05rem;">${esc(c.nome)}</b>
                <small style="color: var(--muted); margin-top: 2px;">
                    ${esc([c.telefone, c.cidade].filter(Boolean).join(" · ") || "Sem telefone/cidade")}
                </small>
            </div>
            <div style="display: flex; gap: 8px;">
                <button class="icon-btn blue" type="button" onclick="openClientEditModal(${c.id})" title="Editar cliente">
                    ${iconSvg('editar')}
                </button>
                <button class="icon-btn danger" type="button" onclick="deleteItem('clientes', ${c.id})" title="Excluir cliente">
                    ${deleteIcon()}
                </button>
            </div>
        </div>
    `).join("");
}

export function toggleProductSegmentFields() {
    const seg = document.getElementById("productSegment")?.value || "OVOS";
    const eggTypeField = document.getElementById("productEggTypeField");
    const eggsField = document.getElementById("productEggsField");
    const laranjaField = document.getElementById("productLaranjaField");
    const nameInput = document.getElementById("productName");
    const priceLabel = document.getElementById("productPriceLabel");

    if (seg === "LARANJA") {
        if (eggTypeField) eggTypeField.style.display = "none";
        if (eggsField) eggsField.style.display = "none";
        if (laranjaField) laranjaField.style.display = "block";
        if (nameInput) nameInput.placeholder = "Ex: Caixa Laranja Lima";
        if (priceLabel) priceLabel.textContent = "Preço por Caixa (R$)";
    } else if (seg === "OUTROS") {
        if (eggTypeField) eggTypeField.style.display = "none";
        if (eggsField) eggsField.style.display = "none";
        if (laranjaField) laranjaField.style.display = "none";
        if (nameInput) nameInput.placeholder = "Ex: Adubo Orgânico 20kg";
        if (priceLabel) priceLabel.textContent = "Preço R$";
    } else {
        if (eggTypeField) eggTypeField.style.display = "block";
        if (eggsField) eggsField.style.display = "block";
        if (laranjaField) laranjaField.style.display = "none";
        if (nameInput) nameInput.placeholder = "Ex: Bandeja 30 G";
        if (priceLabel) priceLabel.textContent = "Preço R$";
    }
}

export function toggleEditProductSegmentFields() {
    const seg = document.getElementById("editProdSegment")?.value || "OVOS";
    const eggTypeField = document.getElementById("editProdEggTypeField");
    const eggsField = document.getElementById("editProdEggsField");
    const eggsInput = document.getElementById("editProdEggs");
    const laranjaField = document.getElementById("editProdLaranjaField");
    const priceLabel = document.getElementById("editProdPriceLabel");

    if (seg === "LARANJA") {
        if (eggTypeField) eggTypeField.style.display = "none";
        if (eggsField) eggsField.style.display = "none";
        if (eggsInput) eggsInput.required = false;
        if (laranjaField) laranjaField.style.display = "block";
        if (priceLabel) priceLabel.textContent = "Preço por Caixa (R$)";
    } else if (seg === "OUTROS") {
        if (eggTypeField) eggTypeField.style.display = "none";
        if (eggsField) eggsField.style.display = "none";
        if (eggsInput) eggsInput.required = false;
        if (laranjaField) laranjaField.style.display = "none";
        if (priceLabel) priceLabel.textContent = "Preço R$";
    } else {
        if (eggTypeField) eggTypeField.style.display = "block";
        if (eggsField) eggsField.style.display = "block";
        if (eggsInput) eggsInput.required = true;
        if (laranjaField) laranjaField.style.display = "none";
        if (priceLabel) priceLabel.textContent = "Preço R$";
    }
}

export function renderProducts() {
    const list = document.getElementById("productList");
    if (!list) return;
    const { db } = state;
    const countEl = document.getElementById("productListCount");
    const term = (document.getElementById("searchProductInput")?.value || "").trim().toLowerCase();

    const filtrados = term
        ? (db.produtos || []).filter(p => {
            const seg = getProductSegment(p);
            const segText = seg === "LARANJA" ? "laranja caixa citros" : (seg === "OVOS" ? "ovos ovo" : "outros");
            return String(p.nome || "").toLowerCase().includes(term) ||
                String(p.tipoOvo || "").toLowerCase().includes(term) ||
                segText.includes(term);
        })
        : (db.produtos || []);

    if (countEl) {
        countEl.textContent = `${filtrados.length} ${filtrados.length === 1 ? "produto" : "produtos"}`;
    }

    if (filtrados.length === 0) {
        list.innerHTML = `<div class="cadastro-empty-list"><i class="fas fa-box-open"></i><span>${term ? "Nenhum produto encontrado para a busca." : "Nenhum produto cadastrado ainda."}</span></div>`;
        return;
    }

    list.innerHTML = filtrados.map(p => {
        const seg = getProductSegment(p);
        let compHtml = "";
        if (p.composicao && p.composicao.length > 0) {
            const items = p.composicao.map(c => {
                const ins = db.insumos.find(i => String(i.id) === String(c.insumoId));
                return ins ? `${ins.nome} (${formatNumber(c.qtdNecessaria)})` : null;
            }).filter(Boolean);
            if (items.length > 0) {
                compHtml = `<div style="margin-top:4px; font-size: 0.75rem; color: var(--muted);">
                    <i class="fas fa-layer-group"></i> <b>Composição:</b> ${esc(items.join(", "))}
                </div>`;
            }
        }

        let segmentBadge = "";
        let detailsLine = "";
        if (seg === "LARANJA") {
            segmentBadge = `<span class="badge amber" style="font-size: 0.65rem; min-height: 20px; padding: 0 8px;">🍊 ${esc(p.tipoOvo)}</span>`;
            detailsLine = `Venda por Caixa · Caixa: ${money(p.preco)}`;
        } else if (seg === "OVOS") {
            segmentBadge = `<span class="badge blue" style="font-size: 0.65rem; min-height: 20px; padding: 0 8px;">🥚 Ovos ${esc(p.tipoOvo)}</span>`;
            detailsLine = `${p.ovosPorItem || 0} ovos · Unit.: ${money(p.preco)}`;
        } else {
            segmentBadge = `<span class="badge green" style="font-size: 0.65rem; min-height: 20px; padding: 0 8px;">📦 ${esc(p.tipoOvo || "Outros")}</span>`;
            detailsLine = `Unit.: ${money(p.preco)}`;
        }

        return `
        <div class="item">
            <div style="display: flex; flex-direction: column; align-items: flex-start; width: 100%;">
                <div style="display: flex; align-items: center; gap: 6px; flex-wrap: wrap;">
                    <b style="font-size: 1.05rem;">${esc(p.nome)}</b>
                    ${segmentBadge}
                </div>
                <small style="color: var(--muted); margin-top: 3px;">
                    ${detailsLine}
                </small>
                ${compHtml}
            </div>
            <div style="display: flex; gap: 8px;">
                <button class="icon-btn blue" type="button" onclick="openProductEditModal(${p.id})" title="Editar produto">
                    ${iconSvg('editar')}
                </button>
                <button class="icon-btn danger" type="button" onclick="deleteItem('produtos', ${p.id})" title="Excluir produto">
                    ${deleteIcon()}
                </button>
            </div>
        </div>`;
    }).join("");
}

export function renderInsumos() {
    const list = document.getElementById("insumoList");
    if (!list) return;
    const countEl = document.getElementById("insumoListCount");
    const term = (document.getElementById("searchInsumoInput")?.value || "").trim().toLowerCase();

    const filtrados = term
        ? (state.db.insumos || []).filter(ins =>
            String(ins.nome || "").toLowerCase().includes(term) ||
            String(getPhaseLabel(ins.tipoConsumo) || "").toLowerCase().includes(term)
        )
        : (state.db.insumos || []);

    if (countEl) {
        countEl.textContent = `${filtrados.length} ${filtrados.length === 1 ? "insumo" : "insumos"}`;
    }

    if (filtrados.length === 0) {
        list.innerHTML = `<div class="cadastro-empty-list"><i class="fas fa-warehouse"></i><span>${term ? "Nenhum insumo encontrado para a busca." : "Nenhum insumo cadastrado ainda."}</span></div>`;
        return;
    }

    list.innerHTML = filtrados.map(ins => {
        const qtd = Number(ins.qtd) || 0;
        let statusBadge = "";
        if (!isRacao(ins)) {
            if (qtd < 1) {
                statusBadge = `<span class="badge red" style="font-size: 0.65rem; min-height: 20px; padding: 0 7px;">Sem estoque</span>`;
            } else if (qtd <= LOW_SUPPLY_THRESHOLD) {
                statusBadge = `<span class="badge amber" style="font-size: 0.65rem; min-height: 20px; padding: 0 7px;">⚠️ Acabando</span>`;
            }
        }
        return `
        <div class="item">
            <div style="display: flex; flex-direction: column; align-items: flex-start;">
                <div style="display: flex; align-items: center; gap: 6px; flex-wrap: wrap;">
                    <b style="font-size: 1.05rem;">${esc(ins.nome)}</b>
                    ${statusBadge}
                </div>
                <small style="color: var(--muted); margin-top: 2px;">
                    ${isRacao(ins) ? `Ração ${esc(getPhaseLabel(ins.tipoConsumo))}` : "Insumo geral"} · 
                    ${formatNumber(ins.qtd)} ${getInsumoUnit(ins)}
                </small>
            </div>
            <div style="display: flex; gap: 8px;">
                <button class="icon-btn blue" type="button" onclick="openInsumoEditModal(${ins.id})" title="Editar insumo">
                    ${iconSvg('editar')}
                </button>
                <button class="icon-btn danger" type="button" onclick="deleteItem('insumos', ${ins.id})" title="Excluir insumo">
                    ${deleteIcon()}
                </button>
            </div>
        </div>
    `;
    }).join("");
}

export function renderInsumosNoProduto() {
    const container = document.getElementById("productCompositionList");
    if (!container) return;

    const insumosGerais = (state.db.insumos || []).filter(ins => !isRacao(ins));
    if (insumosGerais.length === 0) {
        container.innerHTML = '<em style="color:var(--muted); font-size:0.8rem;">Cadastre insumos gerais primeiro...</em>';
        return;
    }

    container.innerHTML = insumosGerais.map(ins => `
        <div class="comp-item">
            <span style="font-size: 0.85rem; color: var(--ink);">${esc(ins.nome)}</span>
            <div style="display: flex; align-items: center; gap: 4px;">
                <input type="number" step="1" class="insumo-comp-qty" data-id="${ins.id}" placeholder="0" style="width: 70px; padding: 3px 6px; font-size: 0.85rem; border: 1px solid var(--line); border-radius: 4px;">
                <small style="color: var(--muted); font-size: 0.7rem;">${getInsumoUnit(ins)}</small>
            </div>
        </div>
    `).join("");
}

export function openCompositionModal(context = 'new') {
    if (context === 'new') renderInsumosNoProduto();

    const modal = document.getElementById("compositionModal");
    if (modal) {
        modal.dataset.context = context;
        modal.style.display = "flex";
    }
}

export function closeCompositionModal() {
    const modal = document.getElementById("compositionModal");
    if (modal) modal.style.display = "none";
}

export function updateCompositionSummary() {
    const modal = document.getElementById("compositionModal");
    const context = modal?.dataset.context || 'new';

    const count = Array.from(document.querySelectorAll(".insumo-comp-qty"))
        .filter(input => parseFloat(input.value) > 0).length;

    const summaryId = context === 'edit' ? "compositionSummaryEdit" : "compositionSummary";
    const summary = document.getElementById(summaryId);

    if (summary) {
        summary.textContent = count > 0
            ? `✅ ${count} insumo(s) configurado(s).`
            : "Nenhuma composição definida.";
    }
    closeCompositionModal();
}

export function openProductEditModal(id) {
    if (!isCurrentUserAdmin()) return toast("Apenas administradores podem editar produtos.");
    const prod = state.db.produtos.find(p => p.id === id);
    if (!prod) return;

    const seg = getProductSegment(prod);
    document.getElementById("editProdId").value = prod.id;
    const segEl = document.getElementById("editProdSegment");
    if (segEl) segEl.value = seg;
    document.getElementById("editProdName").value = prod.nome;
    document.getElementById("editProdPrice").value = money(prod.preco);

    if (seg === "LARANJA") {
        const laranjaEl = document.getElementById("editProdLaranjaType");
        if (laranjaEl) laranjaEl.value = prod.tipoOvo === "Laranja Pêra" ? "Laranja Pêra" : "Laranja Lima";
        document.getElementById("editProdEggs").value = 0;
    } else if (seg === "OVOS") {
        document.getElementById("editProdType").value = isEggProduct(prod) ? prod.tipoOvo : "Grande";
        document.getElementById("editProdEggs").value = prod.ovosPorItem;
    } else {
        document.getElementById("editProdEggs").value = 0;
    }
    toggleEditProductSegmentFields();

    renderInsumosNoProduto();
    if (prod.composicao) {
        prod.composicao.forEach(c => {
            const input = document.querySelector(`.insumo-comp-qty[data-id="${c.insumoId}"]`);
            if (input) input.value = c.qtdNecessaria;
        });
    }

    const count = (prod.composicao || []).length;
    document.getElementById("compositionSummaryEdit").textContent = count > 0
        ? `✅ ${count} insumo(s) configurado(s).`
        : "Nenhuma composição definida.";

    document.getElementById("productEditModal").style.display = "flex";
}

export function closeProductEditModal() {
    document.getElementById("productEditModal").style.display = "none";
}

export function openClientEditModal(id) {
    if (!isCurrentUserAdmin()) return toast("Apenas administradores podem editar clientes.");
    const client = state.db.clientes.find(c => c.id === id);
    if (!client) return;

    document.getElementById("editClientId").value = client.id;
    document.getElementById("editClientName").value = client.nome;
    document.getElementById("editClientPhone").value = client.telefone || "";
    document.getElementById("editClientCity").value = client.cidade || "";
    document.getElementById("clientEditModal").style.display = "flex";
}

export function closeClientEditModal() {
    document.getElementById("clientEditModal").style.display = "none";
}

export function openInsumoEditModal(id) {
    if (!isCurrentUserAdmin()) return toast("Apenas administradores podem editar insumos.");
    const insumo = state.db.insumos.find(i => i.id === id);
    if (!insumo) return;

    document.getElementById("editInsumoId").value = insumo.id;
    document.getElementById("editInsumoName").value = insumo.nome;
    document.getElementById("editInsumoTipo").value = insumo.tipoConsumo;
    document.getElementById("editInsumoQty").value = insumo.qtd;

    toggleEditUnitIndicator();
    document.getElementById("insumoEditModal").style.display = "flex";
}

export function closeInsumoEditModal() {
    document.getElementById("insumoEditModal").style.display = "none";
}

export function toggleUnitIndicator() {
    const tipo = document.getElementById("insumoTipoConsumo")?.value || "GERAL";
    const unit = tipo === "GERAL" ? "un" : "kg";
    const indicator = document.getElementById("unitIndicator");
    const label = document.getElementById("insumoQtyLabel");
    if (indicator) indicator.textContent = unit;
    if (label) label.textContent = `Estoque Inicial (${unit})`;
}

export function toggleEditUnitIndicator() {
    const tipo = document.getElementById("editInsumoTipo")?.value || "GERAL";
    const unit = tipo === "GERAL" ? "un" : "kg";
    const indicator = document.getElementById("editUnitIndicator");
    if (indicator) indicator.textContent = unit;
}

export async function handleInsumo(e) {
    e.preventDefault();
    const nome = document.getElementById("insumoName").value.trim();
    const tipoConsumo = document.getElementById("insumoTipoConsumo").value;
    const qtd = parseFloat(document.getElementById("insumoQtyInitial").value) || 0;
    const unidade = tipoConsumo === "GERAL" ? "un" : "kg";

    if (!nome) return toast("Informe o nome do insumo!");

    const id = Date.now();

    if (supabaseClient) {
        const { error } = await supabaseClient.from('insumos').insert({
            id, nome, tipo_consumo: tipoConsumo, qtd, unidade
        });
        if (error) return toast("Erro no banco: " + error.message);
    }

    state.db.insumos.push({ id, nome, qtd, tipoConsumo, unidade });

    save();
    registrarLog({
        acao: "INCLUSAO",
        modulo: "CADASTROS",
        resumo: `Novo insumo cadastrado: ${nome} (${formatNumber(qtd)} ${unidade})`,
        detalhes: { id, nome, tipoConsumo, estoqueInicial: `${formatNumber(qtd)} ${unidade}` }
    });
    e.target.reset();
    toggleUnitIndicator();
    toast(`Insumo cadastrado: ${formatNumber(qtd)} ${unidade}.`);
}

export async function handleInsumoEdit(e) {
    e.preventDefault();
    if (!isCurrentUserAdmin()) return toast("Acesso restrito: apenas administradores podem editar insumos.");
    const { db } = state;
    const id = parseInt(document.getElementById("editInsumoId").value, 10);
    const index = db.insumos.findIndex(i => i.id === id);
    if (index === -1) return;

    const nome = document.getElementById("editInsumoName").value.trim();
    if (!nome) return toast("O nome é obrigatório!");

    const tipoConsumo = document.getElementById("editInsumoTipo").value;
    const qtd = parseFloat(document.getElementById("editInsumoQty").value) || 0;
    const unidade = tipoConsumo === "GERAL" ? "un" : "kg";

    if (supabaseClient) {
        const { error } = await supabaseClient.from('insumos').update({
            nome, tipo_consumo: tipoConsumo, qtd, unidade
        }).eq('id', id);
        if (error) return toast("Erro ao atualizar no banco: " + error.message);
    }

    const oldInsumo = { ...db.insumos[index] };
    db.insumos[index].nome = nome;
    db.insumos[index].tipoConsumo = tipoConsumo;
    db.insumos[index].qtd = qtd;
    db.insumos[index].unidade = unidade;

    save();
    registrarLog({
        acao: "EDICAO",
        modulo: "CADASTROS",
        resumo: `Insumo editado: ${nome} (${formatNumber(qtd)} ${unidade})`,
        detalhes: {
            id,
            nomeAnterior: oldInsumo.nome,
            nomeNovo: nome,
            qtdAnterior: `${formatNumber(oldInsumo.qtd)} ${oldInsumo.unidade}`,
            qtdNova: `${formatNumber(qtd)} ${unidade}`,
            tipoConsumo
        }
    });
    closeInsumoEditModal();
    toast("Insumo atualizado com sucesso!");
}

export async function handleClient(e) {
    e.preventDefault();
    const nome = document.getElementById("clientName").value.trim();
    if (!nome) return toast("Informe o nome do cliente!");

    const telefone = document.getElementById("clientPhone").value.trim();
    const cidade = document.getElementById("clientCity").value.trim();

    let id = Date.now();
    if (supabaseClient) {
        const { data, error } = await supabaseClient.from('clientes').insert({ nome, telefone, cidade }).select();
        if (error) return toast("Erro no banco: " + error.message);
        if (data && data[0]) id = data[0].id;
    }

    state.db.clientes.push({
        id,
        nome,
        telefone,
        cidade
    });

    save();
    registrarLog({
        acao: "INCLUSAO",
        modulo: "CADASTROS",
        resumo: `Novo cliente cadastrado: ${nome}`,
        detalhes: { id, nome, telefone: telefone || "-", cidade: cidade || "-" }
    });
    e.target.reset();
    toast("Cliente salvo!");
}

export async function handleClientEdit(e) {
    e.preventDefault();
    if (!isCurrentUserAdmin()) return toast("Acesso restrito: apenas administradores podem editar clientes.");
    const { db } = state;
    const id = parseInt(document.getElementById("editClientId").value, 10);
    const index = db.clientes.findIndex(c => c.id === id);
    if (index === -1) return;

    const novoNome = document.getElementById("editClientName").value.trim();
    if (!novoNome) return toast("O nome é obrigatório!");

    const novoTelefone = document.getElementById("editClientPhone").value.trim();
    const novaCidade = document.getElementById("editClientCity").value.trim();

    if (supabaseClient) {
        const { error } = await supabaseClient.from('clientes').update({
            nome: novoNome, telefone: novoTelefone, cidade: novaCidade
        }).eq('id', id);
        if (error) return toast("Erro ao atualizar no banco: " + error.message);
    }

    const oldClient = { ...db.clientes[index] };
    db.clientes[index].nome = novoNome;
    db.clientes[index].telefone = novoTelefone;
    db.clientes[index].cidade = novaCidade;

    save();
    registrarLog({
        acao: "EDICAO",
        modulo: "CADASTROS",
        resumo: `Cliente editado: ${novoNome}`,
        detalhes: {
            id,
            nomeAnterior: oldClient.nome,
            nomeNovo: novoNome,
            telefone: novoTelefone || "-",
            cidade: novaCidade || "-"
        }
    });
    closeClientEditModal();
    toast("Cliente atualizado com sucesso!");
}

export async function handleProduct(e) {
    e.preventDefault();
    const nome = document.getElementById("productName").value.trim();
    if (!nome) return toast("Informe o nome do produto!");
    const preco = getValueFromMask("productPrice") || parseFloat(document.getElementById("productPrice").value) || 0;
    const composicao = [];
    document.querySelectorAll(".insumo-comp-qty").forEach(input => {
        const valor = parseFloat(input.value) || 0;
        if (valor > 0) {
            composicao.push({ insumoId: String(input.dataset.id), qtdNecessaria: valor });
        }
    });

    const segmento = document.getElementById("productSegment")?.value || "OVOS";
    let tipoOvo = "Outros";
    let ovosPorItem = 0;
    if (segmento === "OVOS") {
        tipoOvo = normalizeEggType(document.getElementById("productType").value);
        ovosPorItem = parseInt(document.getElementById("productEggs").value, 10) || 0;
    } else if (segmento === "LARANJA") {
        tipoOvo = document.getElementById("productLaranjaType")?.value || "Laranja Lima";
        ovosPorItem = 0;
    }

    let id = Date.now();
    if (supabaseClient) {
        const { data, error } = await supabaseClient.from('produtos').insert({
            nome,
            preco_padrao: preco,
            tipo_ovo: tipoOvo,
            ovos_por_item: ovosPorItem,
            composicao
        }).select();
        if (error) return toast("Erro no banco: " + error.message);
        if (data && data[0]) id = data[0].id;
    }

    state.db.produtos.push({ id, nome, preco, tipoOvo, ovosPorItem, composicao });

    save();
    registrarLog({
        acao: "INCLUSAO",
        modulo: "CADASTROS",
        resumo: `Novo produto cadastrado: ${nome} (${money(preco)})`,
        detalhes: { id, nome, segmento, preco: money(preco), classificacao: tipoOvo, ovosPorItem }
    });
    e.target.reset();
    if (document.getElementById("productSegment")) {
        document.getElementById("productSegment").value = segmento;
    }
    toggleProductSegmentFields();
    document.getElementById("productPrice").value = money(0);
    updateCompositionSummary();
    renderInsumosNoProduto();
    toast("Produto cadastrado com sucesso!");
}

export async function handleProductEdit(e) {
    e.preventDefault();
    if (!isCurrentUserAdmin()) return toast("Acesso restrito: apenas administradores podem editar produtos.");
    const { db } = state;
    const id = parseInt(document.getElementById("editProdId").value, 10);
    const index = db.produtos.findIndex(p => p.id === id);
    if (index === -1) return;

    const composicao = [];
    document.querySelectorAll(".insumo-comp-qty").forEach(input => {
        const valor = parseFloat(input.value) || 0;
        if (valor > 0) {
            composicao.push({ insumoId: String(input.dataset.id), qtdNecessaria: valor });
        }
    });

    const novoNome = document.getElementById("editProdName").value.trim();
    const novoPreco = getValueFromMask("editProdPrice");
    const novoSegmento = document.getElementById("editProdSegment")?.value || "OVOS";
    let novoTipoOvo = "Outros";
    let novosOvos = 0;
    if (novoSegmento === "OVOS") {
        novoTipoOvo = normalizeEggType(document.getElementById("editProdType").value);
        novosOvos = parseInt(document.getElementById("editProdEggs").value, 10) || 0;
    } else if (novoSegmento === "LARANJA") {
        novoTipoOvo = document.getElementById("editProdLaranjaType")?.value || "Laranja Lima";
        novosOvos = 0;
    }

    if (supabaseClient) {
        const { error } = await supabaseClient.from('produtos').update({
            nome: novoNome,
            preco_padrao: novoPreco,
            tipo_ovo: novoTipoOvo,
            ovos_por_item: novosOvos,
            composicao
        }).eq('id', id);
        if (error) return toast("Erro ao atualizar no banco: " + error.message);
    }

    const oldProd = { ...db.produtos[index] };
    db.produtos[index].nome = novoNome;
    db.produtos[index].preco = novoPreco;
    db.produtos[index].tipoOvo = novoTipoOvo;
    db.produtos[index].ovosPorItem = novosOvos;
    db.produtos[index].composicao = composicao;

    save();
    registrarLog({
        acao: "EDICAO",
        modulo: "CADASTROS",
        resumo: `Produto editado: ${novoNome} (${money(novoPreco)})`,
        detalhes: {
            id,
            nomeAnterior: oldProd.nome,
            nomeNovo: novoNome,
            precoAnterior: money(oldProd.preco),
            precoNovo: money(novoPreco),
            tipoOvo: novoTipoOvo,
            ovosPorItem: novosOvos
        }
    });
    closeProductEditModal();
    toast("Produto atualizado com sucesso!");
}

