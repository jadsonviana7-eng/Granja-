import { TABS } from '../config/constants.js';
import { state, isCurrentUserAdmin } from '../state/store.js';
import { renderInsumosNoProduto } from '../domain/cadastros.js';
import { renderPlantel } from '../domain/estoque.js';
import { esc } from '../utils/formatters.js';
import { iconSvg, makeHeaderIcon, toast } from '../utils/icons.js';

function isStandaloneMode() {
    return (
        window.matchMedia("(display-mode: standalone)").matches ||
        window.matchMedia("(display-mode: minimal-ui)").matches ||
        window.navigator.standalone === true
    );
}

window.addEventListener("beforeinstallprompt", (event) => {
    event.preventDefault();
    window.__deferredPwaPrompt = event;
    const installSection = document.getElementById("pwa-install-section");
    if (installSection) installSection.style.display = "block";
    const dropBtn = document.getElementById("dropdownInstallBtn");
    if (dropBtn) dropBtn.style.display = "flex";
});

export function setupPwaInstallButton() {
    if ("serviceWorker" in navigator) {
        navigator.serviceWorker.register("./sw.js").catch(() => {});
    }

    const installButton = document.getElementById("installAppBtn");
    const installSection = document.getElementById("pwa-install-section");
    const dropBtn = document.getElementById("dropdownInstallBtn");

    // Sempre exibe o botão quando aberto no navegador (fora do app instalado)
    if (!isStandaloneMode()) {
        if (installSection) installSection.style.display = "block";
        if (dropBtn) dropBtn.style.display = "flex";
    }

    const triggerInstall = async () => {
        const promptEvent = window.__deferredPwaPrompt;
        if (promptEvent) {
            promptEvent.prompt();
            const choice = await promptEvent.userChoice;
            if (choice && choice.outcome === "accepted") {
                if (installSection) installSection.style.display = "none";
                if (dropBtn) dropBtn.style.display = "none";
                window.__deferredPwaPrompt = null;
            }
            return;
        }

        const ua = navigator.userAgent || "";
        const isIOS = /iPad|iPhone|iPod/.test(ua) && !window.MSStream;
        if (isIOS) {
            toast("No iPhone/iPad: toque em Compartilhar e depois em 'Adicionar à Tela de Início'.");
        } else {
            toast("Abra o menu do navegador (⋮) e selecione 'Instalar aplicativo' ou 'Adicionar à tela inicial'.");
        }
    };

    if (installButton) {
        installButton.addEventListener("click", triggerInstall);
    }
    if (dropBtn) {
        dropBtn.addEventListener("click", triggerInstall);
    }

    window.addEventListener("appinstalled", () => {
        if (installSection) installSection.style.display = "none";
        if (dropBtn) dropBtn.style.display = "none";
        window.__deferredPwaPrompt = null;
        toast("App instalado com sucesso!");
    });
}

export function switchSubCadastro(id, btn) {
    document.querySelectorAll('.sub-page-cadastro').forEach(p => p.classList.remove('active'));
    document.querySelectorAll('#page-cadastro .sub-tab, #page-cadastro .cadastro-side-btn').forEach(b => b.classList.remove('active'));

    document.getElementById(id)?.classList.add('active');
    document.querySelectorAll(`#page-cadastro [data-subtarget="${id}"]`).forEach(el => el.classList.add('active'));
    btn?.classList.add('active');
}

export function switchSubConfig(id, btn) {
    document.querySelectorAll('.sub-page-config').forEach(p => p.classList.remove('active'));
    document.querySelectorAll('.config-sub-tab, .config-side-btn').forEach(b => b.classList.remove('active'));

    document.getElementById(id)?.classList.add('active');
    document.querySelectorAll(`.config-sub-tab[data-target="${id}"], .config-side-btn[data-target="${id}"]`).forEach(el => el.classList.add('active'));
    btn?.classList.add('active');
}

export function switchSubProducao(id, btn) {
    document.querySelectorAll('#page-producao .prod-sub-pane').forEach(p => p.classList.remove('active'));
    document.querySelectorAll('#page-producao .producao-sub-tab').forEach(b => b.classList.remove('active'));

    document.querySelectorAll(`#page-producao [data-prod-pane="${id}"]`).forEach(p => p.classList.add('active'));
    document.querySelectorAll(`#page-producao .producao-sub-tab[data-target="${id}"]`).forEach(el => el.classList.add('active'));
    btn?.classList.add('active');
}

export function renderSubTabsIcons() {
    document.querySelectorAll('.sub-tab').forEach(btn => {
        if (btn.dataset.iconRendered) return;
        const iconName = btn.dataset.icon;
        if (iconName) {
            const label = btn.textContent.trim();
            btn.innerHTML = `${iconSvg(iconName)}<span>${esc(label)}</span>`;
            btn.dataset.iconRendered = "true";
        }
    });

    document.querySelectorAll('#page-cadastro .cadastro-side-btn').forEach(btn => {
        if (btn.dataset.iconRendered) return;
        const iconName = btn.dataset.icon;
        const iconSlot = btn.querySelector('.side-btn-icon');
        if (iconName && iconSlot) {
            iconSlot.innerHTML = iconSvg(iconName);
            btn.dataset.iconRendered = "true";
        }
    });

    const db = state.db;
    if (db) {
        const totalAves = Object.values(db.config?.plantel || {}).reduce((acc, q) => acc + (Number(q) || 0), 0);
        const setCount = (id, val) => {
            const el = document.getElementById(id);
            if (el) el.textContent = val;
        };
        setCount('sideCountPlantel', totalAves);
        setCount('sideCountClientes', (db.clientes || []).length);
        setCount('sideCountProdutos', (db.produtos || []).length);
        setCount('sideCountInsumos', (db.insumos || []).length);
        setCount('sideCountUsuarios', (db.usuarios || []).length);
        setCount('sideCountLogs', (db.logs || []).length);
    }
}

export function decorateCardHeaders() {
    const pairs = [
        ["Nova Venda", "venda"],
        ["Nova Despesa", "despesa"],
        ["Coleta Diária", "producao"],
        ["Histórico de Coletas", "historico"],
        ["Extrato", "extrato"],
        ["Gerenciamento do Plantel", "plantel"],
        ["Novo Cliente", "cliente"],
        ["Novo Produto", "produto"],
        ["Cadastrar Insumo", "insumo"],
        ["Sincronização Nuvem", "dados"],
        ["Editar Lançamento", "editar"],
        ["Editar Cliente", "cliente"],
        ["Editar Usuário", "usuarios"],
        ["Editar Insumo", "insumo"],
        ["Editar Coleta", "producao"],
        ["Nova Coleta", "producao"]
    ];

    document.querySelectorAll(".card-header h2").forEach((title) => {
        if (title.dataset.decorated) return;
        const text = title.textContent.trim();
        const match = pairs.find(([label]) => text.includes(label));
        if (!match) return;
        title.innerHTML = `${makeHeaderIcon(match[1])}<span>${esc(text)}</span>`;
        title.dataset.decorated = "true";
    });
}

export function buildTabs() {
    const html = TABS.map(([id, label, icon]) => (
        `<button class="tab-btn" data-page="${id}" onclick="showPage('${id}')">${iconSvg(icon)}<span>${esc(label)}</span></button>`
    )).join("");

    const top = document.getElementById("topTabs");
    const bottom = document.getElementById("bottomTabs");
    if (top) top.innerHTML = html;
    if (bottom) bottom.innerHTML = html;
}

export function showPage(id) {
    if (id === "page-configuracoes" && !isCurrentUserAdmin()) {
        toast("Acesso restrito a administradores.");
        return;
    }
    document.querySelectorAll(".page").forEach(page => page.classList.remove("active"));
    document.querySelectorAll(".tab-btn").forEach(btn => btn.classList.remove("active"));

    document.getElementById(id)?.classList.add("active");
    document.querySelectorAll(`[data-page="${id}"]`).forEach(btn => btn.classList.add("active"));

    const panel = document.getElementById("stockPanel");
    if (panel && window.innerWidth <= 768) {
        if (id !== "page-venda" && id !== "page-visao-geral") {
            panel.classList.add("is-hidden");
        } else {
            panel.classList.remove("is-hidden");
        }
    }

    if (id === "page-cadastro") {
        renderInsumosNoProduto();
        renderPlantel();
    }
}

export function setupSubTabSwipeNavigation() {
    let touchStartX = 0;
    let touchStartY = 0;
    let touchStartTime = 0;
    let swipeIgnored = false;

    const SUB_TAB_CONFIGS = [
        { pageId: "page-producao", tabSelector: "#page-producao .producao-sub-tab", paneSelector: "#page-producao .prod-sub-pane.active" },
        { pageId: "page-cadastro", tabSelector: "#page-cadastro .sub-tab", paneSelector: "#page-cadastro .sub-page-cadastro.active" },
        { pageId: "page-configuracoes", tabSelector: "#page-configuracoes .config-sub-tab", paneSelector: "#page-configuracoes .sub-page-config.active" }
    ];

    function hasOpenOverlay() {
        const overlays = document.querySelectorAll(".modal-overlay, #biometric-lock-screen, #auth-screen");
        for (const el of overlays) {
            if (getComputedStyle(el).display !== "none") return true;
        }
        return false;
    }

    function isInteractiveOrHorizontallyScrollable(target) {
        if (!target || !(target instanceof Element)) return false;
        if (target.closest("input, textarea, select, canvas, table, .flatpickr-calendar")) return true;

        let cur = target;
        while (cur && cur !== document.body) {
            const style = getComputedStyle(cur);
            const overflowX = style.overflowX;
            if ((overflowX === "auto" || overflowX === "scroll") && cur.scrollWidth > cur.clientWidth + 4) {
                return true;
            }
            cur = cur.parentElement;
        }
        return false;
    }

    document.addEventListener("touchstart", (e) => {
        swipeIgnored = false;
        if (window.innerWidth > 820 || e.touches.length !== 1 || hasOpenOverlay()) {
            swipeIgnored = true;
            return;
        }

        const touch = e.touches[0];
        // Ignora bordas laterais para não conflitar com o gesto "Voltar" do Android/iOS
        if (touch.clientX < 28 || touch.clientX > window.innerWidth - 28) {
            swipeIgnored = true;
            return;
        }

        if (isInteractiveOrHorizontallyScrollable(e.target)) {
            swipeIgnored = true;
            return;
        }

        touchStartX = touch.clientX;
        touchStartY = touch.clientY;
        touchStartTime = Date.now();
    }, { passive: true });

    document.addEventListener("touchend", (e) => {
        if (swipeIgnored || !e.changedTouches || e.changedTouches.length !== 1) return;

        const touch = e.changedTouches[0];
        const dx = touch.clientX - touchStartX;
        const dy = touch.clientY - touchStartY;
        const elapsed = Date.now() - touchStartTime;

        // Exige gesto claramente horizontal e rápido
        if (elapsed > 650 || Math.abs(dx) < 60 || Math.abs(dx) < Math.abs(dy) * 1.5) {
            return;
        }

        const activeConfig = SUB_TAB_CONFIGS.find(cfg => {
            const page = document.getElementById(cfg.pageId);
            return page && page.classList.contains("active");
        });
        if (!activeConfig) return;

        const visibleTabs = Array.from(document.querySelectorAll(activeConfig.tabSelector))
            .filter(btn => getComputedStyle(btn).display !== "none");
        if (visibleTabs.length < 2) return;

        const currentIndex = visibleTabs.findIndex(btn => btn.classList.contains("active"));
        if (currentIndex === -1) return;

        const direction = dx < 0 ? 1 : -1; // Esquerda = próxima aba, Direita = aba anterior
        const nextIndex = currentIndex + direction;
        if (nextIndex < 0 || nextIndex >= visibleTabs.length) return;

        visibleTabs[nextIndex].click();

        // Aplica feedback direcional suave no painel recém-ativado
        const activePane = document.querySelector(activeConfig.paneSelector);
        if (activePane) {
            const animClass = direction > 0 ? "swipe-in-from-right" : "swipe-in-from-left";
            activePane.classList.remove("swipe-in-from-right", "swipe-in-from-left");
            void activePane.offsetWidth;
            activePane.classList.add(animClass);
            setTimeout(() => activePane.classList.remove(animClass), 260);
        }
    }, { passive: true });
}

