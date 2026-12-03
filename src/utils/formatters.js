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

export function parseSaleItemsMetadata(rawDescricao) {
    const raw = String(rawDescricao || "");
    const idx = raw.indexOf(SALE_ITEMS_MARKER);
    if (idx === -1) {
        return { obsLimpa: raw.trim(), itens: null };
    }
    const obsLimpa = raw.slice(0, idx).trim();
    const jsonPart = raw.slice(idx + SALE_ITEMS_MARKER.length).trim();
    try {
        const parsed = JSON.parse(jsonPart);
        if (Array.isArray(parsed) && parsed.length > 0) {
            const itens = parsed.map(it => ({
                produtoId: it.id ?? it.produtoId ?? null,
                nome: String(it.n ?? it.nome ?? "Produto"),
                qtd: Number(it.q ?? it.qtd) || 0,
                valorUnitario: Number(it.vu ?? it.valorUnitario) || 0,
                unidade: String(it.u ?? it.unidade ?? "un")
            })).filter(it => it.qtd > 0);
            return { obsLimpa, itens: itens.length > 0 ? itens : null };
        }
    } catch (_) {}
    return { obsLimpa, itens: null };
}

export function encodeSaleItemsMetadata(obsLimpa, itens) {
    const cleanObs = String(obsLimpa || "").trim();
    if (!Array.isArray(itens) || itens.length <= 1) {
        return cleanObs;
    }
    const compact = itens.map(it => ({
        id: it.produtoId ?? it.id ?? null,
        n: it.nome ?? it.n ?? "Produto",
        q: Number(it.qtd ?? it.q) || 0,
        vu: Number(it.valorUnitario ?? it.vu) || 0,
        u: it.unidade ?? it.u ?? "un"
    }));
    const serialized = `${SALE_ITEMS_MARKER}${JSON.stringify(compact)}`;
    return cleanObs ? `${cleanObs} ${serialized}` : serialized;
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

