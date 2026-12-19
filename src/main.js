import { STORE_KEY } from './config/constants.js';
import { registerRenderCallback, loadDb, save } from './state/store.js';
import {
    toggleAuthMode,
    handleLogin,
    handleSignUp,
    handleLogout,
    closeLogoutModal,
    confirmLogout,
    checkAuthState,
    handlePhotoUpload,
    confirmCrop,
    cancelCrop,
    openUserEditModal,
    closeUserEditModal,
    handleUserEdit,
    renderUsers,
    handleDeleteUser,
    toggleUserDropdown,
    openUserCreateModal,
    closeUserCreateModal,
    handleCreateUser
} from './domain/auth.js';
import {
    renderStock,
    renderPlantel,
    previewPlantelConsumo,
    saveGalinhas,
    processarConsumoRacao
} from './domain/estoque.js';
import {
    renderColetas,
    mudarPeriodoColeta,
    openProductionModal,
    closeProductionModal,
    openEggDiscardModal,
    closeEggDiscardModal,
    updateDiscardCategoryUI,
    toggleDiscardCustomReason,
    updateDiscardEggStockInfo,
    handleEggDiscard,
    handleProduction,
    handleModalProduction,
    openColetaEditModal,
    closeColetaEditModal,
    calcEditColetaLiquid,
    handleColetaEdit
} from './domain/producao.js';
import {
    renderSelects,
    renderLists,
    renderClients,
    renderProducts,
    renderInsumos,
    openCompositionModal,
    closeCompositionModal,
    updateCompositionSummary,
    openProductEditModal,
    closeProductEditModal,
    openClientEditModal,
    closeClientEditModal,
    openInsumoEditModal,
    closeInsumoEditModal,
    toggleUnitIndicator,
    toggleEditUnitIndicator,
    toggleProductSegmentFields,
    toggleEditProductSegmentFields,
    handleInsumo,
    handleInsumoEdit,
    handleClient,
    handleClientEdit,
    handleProduct,
    handleProductEdit
} from './domain/cadastros.js';
import {
    renderFinance,
    renderExtract,
    openSaleModal,
    closeSaleModal,
    openExpenseModal,
    closeExpenseModal,
    updateExpenseInsumoFields,
    calculateSaleTotal,
    updateProductPrice,
    addProductToSaleCart,
    removeProductFromSaleCart,
    syncSaleObsByStatus,
    syncSalePaymentMethodsObs,
    setSaleDueDateOffset,
    updateSaleClientOverdueCharges,
    calculateExpenseTotal,
    toggleExpenseInstallments,
    handleSale,
    handleExpense,
    deleteItem,
    openEditModal,
    closeEditModal,
    updateEditSaleItemField,
    removeProductFromEditSale,
    addProductToEditSale,
    togglePaymentDateField,
    calcEditTotal,
    handleEdit,
    deleteCurrentItem,
    closeDeleteTransactionModal,
    confirmDeleteCurrentItem
} from './domain/financeiro.js';
import {
    renderDashboard,
    mudarPeriodoDashboard,
    setupPeriodoPicker,
    setupExtratoPicker
} from './ui/dashboard.js';
import {
    exportarCSV,
    exportarPDF,
    showFinancialReport,
    closeReportModal,
    printReport,
    showProductionReport,
    closeProductionReportModal,
    printProductionReport,
    renderCompanyConfig,
    toggleWhatsappApiFields,
    checkSelfHostedWhatsappStatus,
    logoutSelfHostedWhatsapp,
    requestSelfHostedPairingCode,
    handleCompanyConfigSave,
    openSaleReceipt,
    openReceiptFromEditModal,
    closeReceiptModal,
    renderReceiptPreview,
    printSaleReceipt,
    sendSaleReceiptWhatsApp,
    checkPublicReceiptView
} from './ui/reports.js';
import {
    buildTabs,
    showPage,
    switchSubCadastro,
    switchSubConfig,
    switchSubProducao,
    renderSubTabsIcons,
    decorateCardHeaders,
    setupPwaInstallButton,
    setupSubTabSwipeNavigation
} from './ui/navigation.js';
import { setDefaultDates, setupCurrencyMasks, setupPhoneMasks } from './utils/formatters.js';
import { renderSystemLogs, exportarLogsCSV, registrarLog } from './services/logger.js';
import { supabaseClient } from './services/supabase.js';
import { exportDatabaseBackupFromBrowser } from './services/backup.js';
import {
    toggleBiometricLock,
    verifyBiometricUnlock,
    lockAppNow,
    usePasswordFallbackFromBiometric,
    initBiometricGuard
} from './domain/biometrics.js';
import { toast } from './utils/icons.js';

export function render() {
    renderStock();
    renderSelects();
    renderLists();
    renderFinance();
    renderExtract();
    renderColetas();
    renderPlantel();
    renderDashboard();
    renderUsers();
    renderCompanyConfig();
    renderSystemLogs();
    renderSubTabsIcons();
    updateExpenseInsumoFields();
    toggleUnitIndicator();
    toggleProductSegmentFields();
}

registerRenderCallback(render);

export async function handleExportBackup(format = 'sql') {
    const btn = document.getElementById(format === 'json' ? 'btnExportBackupJson' : 'btnExportBackupSql');
    const summaryEl = document.getElementById('backupExportSummary');
    const originalHtml = btn ? btn.innerHTML : '';

    if (btn) {
        btn.disabled = true;
        btn.innerHTML = `<i class="fas fa-spinner fa-spin"></i> Exportando banco...`;
    }

    try {
        const snapshot = await exportDatabaseBackupFromBrowser(format, supabaseClient);
        const totalReg = Object.values(snapshot.counts || {}).reduce((acc, n) => acc + (Number(n) || 0), 0);
        const resumo = Object.entries(snapshot.counts || {})
            .map(([tbl, q]) => `${tbl}: ${q}`)
            .join(" · ");

        if (summaryEl) {
            summaryEl.style.display = "block";
            summaryEl.innerHTML = `<i class="fas fa-check-circle"></i> Backup <strong>.${format.toUpperCase()}</strong> gerado com <strong>${totalReg} registros</strong>!<div style="margin-top:4px; font-size:0.76rem; opacity:0.9;">${resumo}</div>`;
        }

        registrarLog({
            acao: "CONFIGURACAO",
            modulo: "EMPRESA",
            resumo: `Backup completo do banco exportado em .${format.toUpperCase()} (${totalReg} registros)`,
            detalhes: snapshot.counts
        });
        toast(`Backup .${format.toUpperCase()} baixado com sucesso (${totalReg} registros)!`);
    } catch (err) {
        console.error("Erro ao gerar backup completo:", err);
        toast("Erro ao exportar backup: " + (err?.message || "tente novamente"));
    } finally {
        if (btn) {
            btn.disabled = false;
            btn.innerHTML = originalHtml;
        }
    }
}

export function resetApp() {
    if (!confirm("Zerar todos os dados locais?")) return;
    localStorage.removeItem(STORE_KEY);
    loadDb();
    save();
    setDefaultDates();
    toast("Dados locais zerados.");
}

function bindForms() {
    document.getElementById("login-form")?.addEventListener("submit", handleLogin);
    document.getElementById("signup-form")?.addEventListener("submit", handleSignUp);

    document.getElementById("saleForm")?.addEventListener("submit", handleSale);
    document.getElementById("productionForm")?.addEventListener("submit", handleProduction);
    document.getElementById("modalProductionForm")?.addEventListener("submit", handleModalProduction);
    document.getElementById("eggDiscardForm")?.addEventListener("submit", handleEggDiscard);
    document.getElementById("expenseForm")?.addEventListener("submit", handleExpense);
    document.getElementById("plantelForm")?.addEventListener("submit", saveGalinhas);
    document.getElementById("insumoForm")?.addEventListener("submit", handleInsumo);
    document.getElementById("insumoEditForm")?.addEventListener("submit", handleInsumoEdit);
    document.getElementById("clientForm")?.addEventListener("submit", handleClient);
    document.getElementById("clientEditForm")?.addEventListener("submit", handleClientEdit);
    document.getElementById("productForm")?.addEventListener("submit", handleProduct);
    document.getElementById("productEditForm")?.addEventListener("submit", handleProductEdit);
    document.getElementById("editForm")?.addEventListener("submit", handleEdit);
    document.getElementById("coletaEditForm")?.addEventListener("submit", handleColetaEdit);
    document.getElementById("userEditForm")?.addEventListener("submit", handleUserEdit);
    document.getElementById("profile-edit-form")?.addEventListener("submit", handleCreateUser);
    document.getElementById("companyConfigForm")?.addEventListener("submit", handleCompanyConfigSave);

    document.getElementById("filterType")?.addEventListener("change", renderExtract);
    document.getElementById("editStatus")?.addEventListener("change", () => togglePaymentDateField(true));

    window.addEventListener("click", () => {
        document.getElementById("user-dropdown")?.classList.remove("show");
    });

    const panel = document.getElementById("stockPanel");
    if (panel) {
        panel.addEventListener("click", () => {
            if (window.innerWidth <= 768) {
                panel.classList.toggle("is-hidden");
            }
        });
    }
}

// Expõe handlers chamados por atributos HTML (retrocompatibilidade limpa)
Object.assign(window, {
    toggleAuthMode,
    handleLogout,
    closeLogoutModal,
    confirmLogout,
    toggleUserDropdown,
    showPage,
    switchSubCadastro,
    switchSubConfig,
    switchSubProducao,
    mudarPeriodoDashboard,
    mudarPeriodoColeta,
    openSaleModal,
    closeSaleModal,
    openExpenseModal,
    closeExpenseModal,
    openProductionModal,
    closeProductionModal,
    openEggDiscardModal,
    closeEggDiscardModal,
    updateDiscardCategoryUI,
    toggleDiscardCustomReason,
    updateDiscardEggStockInfo,
    handleModalProduction,
    openColetaEditModal,
    closeColetaEditModal,
    calcEditColetaLiquid,
    handleColetaEdit,
    openCompositionModal,
    closeCompositionModal,
    updateCompositionSummary,
    renderClients,
    renderProducts,
    renderInsumos,
    openProductEditModal,
    closeProductEditModal,
    openClientEditModal,
    closeClientEditModal,
    openInsumoEditModal,
    closeInsumoEditModal,
    openUserEditModal,
    closeUserEditModal,
    handleUserEdit,
    handleDeleteUser,
    openUserCreateModal,
    closeUserCreateModal,
    handleCreateUser,
    handlePhotoUpload,
    confirmCrop,
    cancelCrop,
    previewPlantelConsumo,
    saveGalinhas,
    toggleUnitIndicator,
    toggleEditUnitIndicator,
    toggleProductSegmentFields,
    toggleEditProductSegmentFields,
    updateProductPrice,
    addProductToSaleCart,
    removeProductFromSaleCart,
    syncSaleObsByStatus,
    syncSalePaymentMethodsObs,
    setSaleDueDateOffset,
    updateSaleClientOverdueCharges,
    calculateSaleTotal,
    updateExpenseInsumoFields,
    calculateExpenseTotal,
    toggleExpenseInstallments,
    openEditModal,
    closeEditModal,
    updateEditSaleItemField,
    removeProductFromEditSale,
    addProductToEditSale,
    calcEditTotal,
    togglePaymentDateField,
    deleteCurrentItem,
    closeDeleteTransactionModal,
    confirmDeleteCurrentItem,
    deleteItem,
    exportarCSV,
    exportarPDF,
    showFinancialReport,
    closeReportModal,
    printReport,
    showProductionReport,
    closeProductionReportModal,
    printProductionReport,
    openSaleReceipt,
    openReceiptFromEditModal,
    closeReceiptModal,
    renderReceiptPreview,
    printSaleReceipt,
    sendSaleReceiptWhatsApp,
    toggleWhatsappApiFields,
    checkSelfHostedWhatsappStatus,
    logoutSelfHostedWhatsapp,
    requestSelfHostedPairingCode,
    renderSystemLogs,
    exportarLogsCSV,
    toggleBiometricLock,
    verifyBiometricUnlock,
    lockAppNow,
    usePasswordFallbackFromBiometric,
    handleExportBackup,
    resetApp
});

async function init() {
    const isPublicReceipt = await checkPublicReceiptView();
    if (isPublicReceipt) return;

    checkAuthState();
    initBiometricGuard();
    buildTabs();
    decorateCardHeaders();
    bindForms();
    setupPwaInstallButton();
    setupSubTabSwipeNavigation();
    setDefaultDates();
    await processarConsumoRacao();
    render();
    setupPeriodoPicker();
    setupExtratoPicker();
    setupCurrencyMasks();
    setupPhoneMasks();
    showPage("page-visao-geral");
}

document.addEventListener("DOMContentLoaded", init);

