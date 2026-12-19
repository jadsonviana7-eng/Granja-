import { FEED_PHASES } from '../config/constants.js';

export const padZero = (n) => String(n).padStart(2, '0');

export function getTodayISO() {
    return new Date().toISOString().slice(0, 10);
}

export function esc(str) {
    return String(str || "")
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;");
}

export function money(value) {
    return new Intl.NumberFormat('pt-BR', {
        style: 'currency',
        currency: 'BRL'
    }).format(Number(value) || 0);
}

export function formatNumber(value, decimals = 2) {
    const number = Number(value) || 0;
    return Number.isInteger(number) ? String(number) : number.toFixed(decimals);
}

export function dateToISO(dataStr) {
    if (!dataStr) return "";
    const clean = String(dataStr).split("T")[0];
    if (/^\d{4}-\d{2}-\d{2}$/.test(clean)) return clean;
    const parts = clean.split("/");
    if (parts.length === 3) return `${parts[2]}-${parts[1]}-${parts[0]}`;
    return clean;
}

export function formatarDataBR(dataStr) {
    const iso = dateToISO(dataStr);
    if (!iso || !iso.includes("-")) return dataStr || "";
    const [ano, mes, dia] = iso.split("-");
    return `${dia}/${mes}/${ano}`;
}

export function getInsumoUnit(insumo) {
    return insumo && insumo.tipoConsumo !== "GERAL" ? "kg" : "un";
}

export function isRacao(insumo) {
    return insumo && insumo.tipoConsumo !== "GERAL";
}

export function getPhaseLabel(fase) {
    return FEED_PHASES[fase]?.label || "Geral";
}

export function normalizeEggType(tipo) {
    return tipo === "Médio" ? "Medio" : (tipo || "Grande");
}

export function isEggProduct(prod) {
    const tipo = String(prod?.tipoOvo || prod?.tipo_ovo || "").trim();
    return tipo === "Grande" || tipo === "Medio" || tipo === "Médio" || tipo === "Pequeno";
}

export function getProductSegment(prod) {
    const tipo = String(prod?.tipoOvo || prod?.tipo_ovo || "").trim().toLowerCase();
    if (tipo.includes("laranja")) return "LARANJA";
    if (isEggProduct(prod)) return "OVOS";
    return "OUTROS";
}

export function getProductUnit(prod) {
    return getProductSegment(prod) === "LARANJA" ? "cx" : "un";
}

const SALE_ITEMS_MARKER = "__ITENS__:";
const SALE_DUE_MARKER = "__VENC__:";
const SALE_CHARGES_MARKER = "__ENCARGOS__:";
const SALE_METADATA_MARKERS = [SALE_ITEMS_MARKER, SALE_DUE_MARKER, SALE_CHARGES_MARKER];

export const LATE_FEE_MULTA_RATE = 0.02; // 2% multa moratória (CDC art. 52 §1º)
export const LATE_FEE_JUROS_MES_RATE = 0.01; // 1% ao mês juros de mora simples (0,0333%/dia)

export function addDaysISO(baseISO, days = 0) {
    const iso = dateToISO(baseISO) || getTodayISO();
    const [y, m, d] = iso.split("-").map(Number);
    if (!y || !m || !d) return getTodayISO();
    const dt = new Date(Date.UTC(y, m - 1, d + (Number(days) || 0)));
    return dt.toISOString().slice(0, 10);
}

export function diffDaysISO(fromISO, toISO) {
    const a = dateToISO(fromISO);
    const b = dateToISO(toISO);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(a) || !/^\d{4}-\d{2}-\d{2}$/.test(b)) return 0;
    const [y1, m1, d1] = a.split("-").map(Number);
    const [y2, m2, d2] = b.split("-").map(Number);
    const ms1 = Date.UTC(y1, m1 - 1, d1);
    const ms2 = Date.UTC(y2, m2 - 1, d2);
    return Math.round((ms2 - ms1) / 86400000);
}

export function calculateOverdueCharges(valorOriginal, dataVencimentoISO, status = "pendente", referenciaISO = getTodayISO()) {
    const orig = Math.max(0, Number(valorOriginal) || 0);
    const dueISO = dateToISO(dataVencimentoISO);
    const isPendente = String(status || "").toLowerCase().includes("pendente");
    const emptyResult = {
        valorOriginal: orig,
        dataVencimento: /^\d{4}-\d{2}-\d{2}$/.test(dueISO) ? dueISO : "",
        isPendente,
        isOverdue: false,
        diasAtraso: 0,
        multaRate: LATE_FEE_MULTA_RATE,
        jurosMesRate: LATE_FEE_JUROS_MES_RATE,
        multa: 0,
        jurosMora: 0,
        encargosTotal: 0,
        valorAtualizado: orig
    };

    if (!isPendente || !emptyResult.dataVencimento || orig <= 0) {
        return emptyResult;
    }

    const refISO = dateToISO(referenciaISO) || getTodayISO();
    const diasAtraso = Math.max(0, diffDaysISO(emptyResult.dataVencimento, refISO));
    if (diasAtraso <= 0) {
        return emptyResult;
    }

    const multa = Number((orig * LATE_FEE_MULTA_RATE).toFixed(2));
    const jurosMora = Number((orig * (LATE_FEE_JUROS_MES_RATE / 30) * diasAtraso).toFixed(2));
    const encargosTotal = Number((multa + jurosMora).toFixed(2));
    const valorAtualizado = Number((orig + encargosTotal).toFixed(2));

    return {
        ...emptyResult,
        isOverdue: true,
        diasAtraso,
        multa,
        jurosMora,
        encargosTotal,
        valorAtualizado
    };
}

function normalizeEncargosList(parsed) {
    if (!Array.isArray(parsed) || parsed.length === 0) return null;
    const list = parsed.map(c => {
        const oid = c.oid ?? c.origemId ?? null;
        const multa = Number(c.m ?? c.multa) || 0;
        const jurosMora = Number(c.j ?? c.jurosMora) || 0;
        const total = Number(c.t ?? c.total) || Number((multa + jurosMora).toFixed(2));
        return {
            origemId: oid,
            numRecibo: String(c.nr ?? c.numRecibo ?? (oid ? String(oid).slice(-6).padStart(6, "0") : "")),
            dataVenda: dateToISO(c.dt ?? c.dataVenda) || "",
            dataVencimento: dateToISO(c.dv ?? c.dataVencimento) || "",
            valorOriginal: Number(c.vo ?? c.valorOriginal) || 0,
            diasAtraso: Math.max(0, Number(c.da ?? c.diasAtraso) || 0),
            multa,
            jurosMora,
            total
        };
    }).filter(c => c.total > 0);
    return list.length > 0 ? list : null;
}

export function parseSaleItemsMetadata(rawDescricao) {
    const raw = String(rawDescricao || "");
    const markers = [];
    for (const marker of SALE_METADATA_MARKERS) {
        const pos = raw.indexOf(marker);
        if (pos !== -1) {
            markers.push({ marker, start: pos, payloadStart: pos + marker.length });
        }
    }

    if (markers.length === 0) {
        return { obsLimpa: raw.trim(), itens: null, dataVencimento: "", encargosAnteriores: null };
    }

    markers.sort((a, b) => a.start - b.start);

    const obsLimpa = raw.slice(0, markers[0].start).trim();
    let dataVencimento = "";
    let itens = null;
    let encargosAnteriores = null;

    for (let i = 0; i < markers.length; i++) {
        const { marker, payloadStart } = markers[i];
        const end = i + 1 < markers.length ? markers[i + 1].start : raw.length;
        const payload = raw.slice(payloadStart, end).trim();

        if (marker === SALE_DUE_MARKER) {
            const m = payload.match(/^(\d{4}-\d{2}-\d{2})/);
            if (m) dataVencimento = m[1];
        } else if (marker === SALE_ITEMS_MARKER) {
            try {
                const parsed = JSON.parse(payload);
                if (Array.isArray(parsed) && parsed.length > 0) {
                    const normalized = parsed.map(it => ({
                        produtoId: it.id ?? it.produtoId ?? null,
                        nome: String(it.n ?? it.nome ?? "Produto"),
                        qtd: Number(it.q ?? it.qtd) || 0,
                        valorUnitario: Number(it.vu ?? it.valorUnitario) || 0,
                        unidade: String(it.u ?? it.unidade ?? "un")
                    })).filter(it => it.qtd > 0);
                    if (normalized.length > 0) itens = normalized;
                }
            } catch (_) {}
        } else if (marker === SALE_CHARGES_MARKER) {
            try {
                const parsed = JSON.parse(payload);
                encargosAnteriores = normalizeEncargosList(parsed);
            } catch (_) {}
        }
    }

    return { obsLimpa, itens, dataVencimento, encargosAnteriores };
}

export function encodeSaleItemsMetadata(obsLimpa, itens, dataVencimento = "", encargosAnteriores = null) {
    let cleanObs = String(obsLimpa || "");
    for (const marker of SALE_METADATA_MARKERS) {
        const pos = cleanObs.indexOf(marker);
        if (pos !== -1) {
            cleanObs = cleanObs.slice(0, pos);
        }
    }
    cleanObs = cleanObs.trim();

    const parts = [];
    if (cleanObs) parts.push(cleanObs);

    const dueISO = dateToISO(dataVencimento);
    if (/^\d{4}-\d{2}-\d{2}$/.test(dueISO)) {
        parts.push(`${SALE_DUE_MARKER}${dueISO}`);
    }

    const normEnc = normalizeEncargosList(encargosAnteriores);
    if (normEnc) {
        const compactEnc = normEnc.map(c => ({
            oid: c.origemId,
            nr: c.numRecibo,
            dt: c.dataVenda,
            dv: c.dataVencimento,
            vo: Number((c.valorOriginal || 0).toFixed(2)),
            da: c.diasAtraso,
            m: Number((c.multa || 0).toFixed(2)),
            j: Number((c.jurosMora || 0).toFixed(2)),
            t: Number((c.total || 0).toFixed(2))
        }));
        parts.push(`${SALE_CHARGES_MARKER}${JSON.stringify(compactEnc)}`);
    }

    if (Array.isArray(itens) && itens.length > 1) {
        const compact = itens.map(it => ({
            id: it.produtoId ?? it.id ?? null,
            n: it.nome ?? it.n ?? "Produto",
            q: Number(it.qtd ?? it.q) || 0,
            vu: Number(it.valorUnitario ?? it.vu) || 0,
            u: it.unidade ?? it.u ?? "un"
        }));
        parts.push(`${SALE_ITEMS_MARKER}${JSON.stringify(compact)}`);
    }

    return parts.join(" ");
}

export function findAssignedOverdueTarget(historico, originSaleId) {
    if (!originSaleId || !Array.isArray(historico)) return null;
    const targetKey = String(originSaleId);
    for (const h of historico) {
        if (!h || h.tipo !== "VENDA" || String(h.id) === targetKey) continue;
        const meta = parseSaleItemsMetadata(h.descricao);
        const encList = (Array.isArray(h.encargosAnteriores) && h.encargosAnteriores.length > 0)
            ? h.encargosAnteriores
            : (meta.encargosAnteriores || []);
        if (encList.some(c => String(c.origemId) === targetKey)) {
            return {
                targetSaleId: h.id,
                numRecibo: String(h.id).slice(-6).padStart(6, "0"),
                data: dateToISO(h.data) || ""
            };
        }
    }
    return null;
}

export function getClientPendingOverdueCharges(historico, clienteNome, clienteId = null, referenciaISO = getTodayISO(), excludeSaleId = null) {
    const empty = { itens: [], totalMulta: 0, totalJuros: 0, totalEncargos: 0 };
    if (!Array.isArray(historico) || historico.length === 0) return empty;

    const normCliente = String(clienteNome || "").trim().toLowerCase();
    const hasClienteId = clienteId !== null && clienteId !== undefined && String(clienteId) !== "";
    if (!hasClienteId && (!normCliente || normCliente === "consumidor geral")) {
        return empty;
    }

    const alreadyChargedIds = new Set();
    for (const h of historico) {
        if (!h || h.tipo !== "VENDA") continue;
        if (excludeSaleId !== null && Number(h.id) === Number(excludeSaleId)) continue;
        const meta = parseSaleItemsMetadata(h.descricao);
        const encList = (Array.isArray(h.encargosAnteriores) && h.encargosAnteriores.length > 0)
            ? h.encargosAnteriores
            : (meta.encargosAnteriores || []);
        for (const c of encList) {
            if (c.origemId !== null && c.origemId !== undefined) {
                alreadyChargedIds.add(String(c.origemId));
            }
        }
    }

    const itens = [];
    for (const h of historico) {
        if (!h || h.tipo !== "VENDA") continue;
        if (excludeSaleId !== null && Number(h.id) === Number(excludeSaleId)) continue;
        if (alreadyChargedIds.has(String(h.id))) continue;

        const sameClient = (hasClienteId && h.cliente_id)
            ? String(h.cliente_id) === String(clienteId)
            : (String(h.cliente || "").trim().toLowerCase() === normCliente);
        if (!sameClient) continue;

        const statusStr = String(h.status || "").toLowerCase();
        if (!statusStr.includes("pendente")) continue;

        const meta = parseSaleItemsMetadata(h.descricao);
        const dataVenc = dateToISO(h.dataVencimento || meta.dataVencimento);
        if (!dataVenc) continue;

        const encProprios = (Array.isArray(h.encargosAnteriores) && h.encargosAnteriores.length > 0)
            ? h.encargosAnteriores
            : (meta.encargosAnteriores || []);
        const somaEncProprios = encProprios.reduce((acc, c) => acc + (Number(c.total) || 0), 0);
        const valorBase = Math.max(0, (Number(h.valor ?? h.valor_total) || 0) - somaEncProprios);

        const overdue = calculateOverdueCharges(valorBase, dataVenc, h.status, referenciaISO);
        if (overdue.isOverdue && overdue.encargosTotal > 0) {
            itens.push({
                origemId: h.id,
                numRecibo: String(h.id).slice(-6).padStart(6, "0"),
                dataVenda: dateToISO(h.data || h.data_transacao) || "",
                dataVencimento: dataVenc,
                valorOriginal: valorBase,
                diasAtraso: overdue.diasAtraso,
                multa: overdue.multa,
                jurosMora: overdue.jurosMora,
                total: overdue.encargosTotal
            });
        }
    }

    itens.sort((a, b) => a.dataVencimento.localeCompare(b.dataVencimento));
    const totalMulta = Number(itens.reduce((acc, it) => acc + it.multa, 0).toFixed(2));
    const totalJuros = Number(itens.reduce((acc, it) => acc + it.jurosMora, 0).toFixed(2));
    const totalEncargos = Number(itens.reduce((acc, it) => acc + it.total, 0).toFixed(2));

    return { itens, totalMulta, totalJuros, totalEncargos };
}

export function formatarCampoMoeda(e) {
    let value = e.target.value.replace(/\D/g, "");
    value = (value / 100).toFixed(2).replace(".", ",");
    value = value.replace(/(\d)(?=(\d{3})+(?!\d))/g, "$1.");
    e.target.value = "R$ " + value;
}

export function formatarCampoTelefone(e) {
    let v = e.target.value.replace(/\D/g, "");
    if (v.length > 11) v = v.substring(0, 11);

    if (v.length > 10) {
        v = v.replace(/^(\d{2})(\d{5})(\d{4})/, "($1) $2-$3");
    } else if (v.length > 6) {
        v = v.replace(/^(\d{2})(\d{4})(\d{0,4})/, "($1) $2-$3");
    } else if (v.length > 2) {
        v = v.replace(/^(\d{2})(\d{0,4})/, "($1) $2");
    } else if (v.length > 0) {
        v = v.replace(/^(\d{0,2})/, "($1");
    }
    e.target.value = v;
}

export function formatarCpfCnpj(valor) {
    let v = String(valor || "").replace(/\D/g, "");
    if (v.length > 14) v = v.substring(0, 14);

    if (v.length <= 11) {
        v = v.replace(/(\d{3})(\d)/, "$1.$2");
        v = v.replace(/(\d{3})(\d)/, "$1.$2");
        v = v.replace(/(\d{3})(\d{1,2})$/, "$1-$2");
    } else {
        v = v.replace(/^(\d{2})(\d)/, "$1.$2");
        v = v.replace(/^(\d{2})\.(\d{3})(\d)/, "$1.$2.$3");
        v = v.replace(/\.(\d{3})(\d)/, ".$1/$2");
        v = v.replace(/(\d{4})(\d)/, "$1-$2");
    }
    return v;
}

export function formatarCampoCpfCnpj(e) {
    e.target.value = formatarCpfCnpj(e.target.value);
}

export function getValueFromMask(idOrElement) {
    const el = typeof idOrElement === 'string' ? document.getElementById(idOrElement) : idOrElement;
    if (!el) return 0;
    const digits = el.value.replace(/\D/g, "");
    if (!digits) return 0;
    return parseFloat(digits) / 100;
}

export function setupCurrencyMasks() {
    const inputs = [
        "productPrice", "saleUnitValue", "saleDiscount",
        "expenseUnitValue", "editProdPrice", "editUnit", "editDisc"
    ];
    inputs.forEach(id => {
        const el = document.getElementById(id);
        if (el) {
            if (!el.value || el.value === "0") el.value = money(0);
            el.addEventListener("input", formatarCampoMoeda);
        }
    });
}

export function setupPhoneMasks() {
    const inputs = ["clientPhone", "editClientPhone", "profile-edit-phone", "companyPhone"];
    inputs.forEach(id => {
        const el = document.getElementById(id);
        if (el) {
            el.addEventListener("input", formatarCampoTelefone);
        }
    });

    const docInputs = ["companyDoc"];
    docInputs.forEach(id => {
        const el = document.getElementById(id);
        if (el) {
            el.addEventListener("input", formatarCampoCpfCnpj);
        }
    });
}

export function setDefaultDates() {
    const today = getTodayISO();
    const saleDate = document.getElementById("saleDate");
    const prodDate = document.getElementById("prodDate");
    const modalProdDate = document.getElementById("modalProdDate");
    const expenseDate = document.getElementById("expenseDate");

    if (saleDate) saleDate.value = today;
    if (prodDate) prodDate.value = today;
    if (modalProdDate) modalProdDate.value = today;
    if (expenseDate) expenseDate.value = today;
}

