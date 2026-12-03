import { state } from '../state/store.js';
import { supabaseClient } from '../services/supabase.js';
import { registrarLog } from '../services/logger.js';
import { toast } from '../utils/icons.js';

export const BIOMETRIC_STORAGE_KEY = "granjaViana_bio_v1";
export const BIOMETRIC_UNLOCKED_KEY = "granjaViana_bio_unlocked";
const AUTO_LOCK_INACTIVE_MS = 15 * 60 * 1000; // Bloqueia após 15 min de inatividade

let lastActivityTimestamp = Date.now();
let inactivityLockTimer = null;
let isVerifyingBiometric = false;

function bufferToBase64Url(buffer) {
    const bytes = new Uint8Array(buffer);
    let binary = "";
    for (let i = 0; i < bytes.byteLength; i++) {
        binary += String.fromCharCode(bytes[i]);
    }
    return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function base64UrlToUint8Array(base64Url) {
    const padding = "=".repeat((4 - (base64Url.length % 4)) % 4);
    const base64 = (base64Url + padding).replace(/-/g, "+").replace(/_/g, "/");
    const raw = atob(base64);
    const out = new Uint8Array(raw.length);
    for (let i = 0; i < raw.length; i++) {
        out[i] = raw.charCodeAt(i);
    }
    return out;
}

export function getBiometricConfig() {
    try {
        const raw = localStorage.getItem(BIOMETRIC_STORAGE_KEY);
        if (!raw) return null;
        const parsed = JSON.parse(raw);
        if (parsed && parsed.enabled && parsed.credentialId) {
            return parsed;
        }
    } catch (_) {}
    return null;
}

function saveBiometricConfig(cfg) {
    localStorage.setItem(BIOMETRIC_STORAGE_KEY, JSON.stringify(cfg));
}

export function clearBiometricSessionFlag() {
    try {
        sessionStorage.removeItem(BIOMETRIC_UNLOCKED_KEY);
    } catch (_) {}
}

export function markBiometricUnlockedForSession() {
    try {
        sessionStorage.setItem(BIOMETRIC_UNLOCKED_KEY, "1");
    } catch (_) {}
}

export async function isBiometricSupported() {
    if (!window.isSecureContext) return false;
    if (!window.PublicKeyCredential || !navigator.credentials) return false;
    try {
        if (typeof PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable === "function") {
            return await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable();
        }
    } catch (_) {}
    return false;
}

export function updateBiometricMenuUI() {
    const btnToggle = document.getElementById("dropdownBiometricBtn");
    const btnLock = document.getElementById("dropdownLockNowBtn");
    const cfg = getBiometricConfig();
    const isEnabled = Boolean(cfg && cfg.enabled);

    if (btnToggle) {
        btnToggle.innerHTML = isEnabled
            ? `<i class="fas fa-fingerprint" style="color: var(--green);"></i> Digital: <strong style="color: var(--green);">Ativa</strong>`
            : `<i class="fas fa-fingerprint"></i> Ativar Digital`;
    }
    if (btnLock) {
        btnLock.style.display = isEnabled ? "flex" : "none";
    }
}

export async function toggleBiometricLock() {
    document.getElementById("user-dropdown")?.classList.remove("show");
    const existing = getBiometricConfig();

    if (existing && existing.enabled) {
        if (!confirm("Deseja desativar o desbloqueio por impressão digital neste aparelho?")) return;
        localStorage.removeItem(BIOMETRIC_STORAGE_KEY);
        clearBiometricSessionFlag();
        updateBiometricMenuUI();
        registrarLog({
            acao: "CONFIGURACAO",
            modulo: "ACESSO",
            resumo: "Desbloqueio por impressão digital desativado neste aparelho",
            detalhes: { email: state.currentUser?.email || "" }
        });
        toast("Desbloqueio por digital desativado.");
        return;
    }

    if (!window.isSecureContext) {
        return toast("A biometria exige acesso seguro (HTTPS). Abra o app pelo link oficial instalado.");
    }

    const supported = await isBiometricSupported();
    if (!supported) {
        return toast("Este dispositivo ou navegador não possui leitor biométrico disponível para o app.");
    }

    const user = state.currentUser;
    if (!user) return toast("Faça login primeiro para ativar a biometria.");

    const userName = user.user_metadata?.full_name || user.email || "Usuário";
    const userIdBytes = new TextEncoder().encode(String(user.id || user.email || "granja-user")).slice(0, 64);
    const challenge = new Uint8Array(32);
    crypto.getRandomValues(challenge);

    try {
        toast("Encoste o dedo no sensor biométrico para cadastrar...");
        const credential = await navigator.credentials.create({
            publicKey: {
                challenge,
                rp: {
                    name: "Granja Rancho do Viana",
                    id: window.location.hostname
                },
                user: {
                    id: userIdBytes,
                    name: user.email || userName,
                    displayName: userName
                },
                pubKeyCredParams: [
                    { type: "public-key", alg: -7 },   // ES256
                    { type: "public-key", alg: -257 }  // RS256
                ],
                authenticatorSelection: {
                    authenticatorAttachment: "platform",
                    userVerification: "required",
                    residentKey: "preferred"
                },
                timeout: 60000,
                attestation: "none"
            }
        });

        if (!credential || !credential.rawId) {
            return toast("Não foi possível registrar a impressão digital.");
        }

        saveBiometricConfig({
            enabled: true,
            credentialId: bufferToBase64Url(credential.rawId),
            userId: user.id || "",
            email: user.email || "",
            name: userName,
            createdAt: Date.now()
        });
        markBiometricUnlockedForSession();
        resetInactivityLockTimer();
        updateBiometricMenuUI();

        registrarLog({
            acao: "CONFIGURACAO",
            modulo: "ACESSO",
            resumo: "Desbloqueio por impressão digital ativado neste aparelho",
            detalhes: { email: user.email || "", dispositivo: navigator.userAgent.slice(0, 80) }
        });
        toast("✅ Desbloqueio por impressão digital ativado!");
    } catch (err) {
        console.warn("Erro ao registrar biometria:", err);
        if (err?.name === "NotAllowedError") {
            toast("Cadastro biométrico cancelado.");
        } else {
            toast("Falha ao ativar biometria: " + (err?.message || "tente novamente"));
        }
    }
}

export function showBiometricLockScreen(autoPrompt = true) {
    const cfg = getBiometricConfig();
    if (!cfg) return;

    const lockEl = document.getElementById("biometric-lock-screen");
    const appEl = document.getElementById("app-content");
    const nameEl = document.getElementById("bioLockUserName");
    const msgEl = document.getElementById("bioLockStatusMsg");

    if (nameEl) nameEl.textContent = cfg.name || cfg.email || "Bem-vindo de volta";
    if (msgEl) msgEl.textContent = "Use sua impressão digital para continuar";
    if (appEl) appEl.style.display = "none";
    if (lockEl) lockEl.style.display = "flex";

    if (autoPrompt) {
        setTimeout(() => {
            verifyBiometricUnlock();
        }, 280);
    }
}

export function lockAppNow() {
    document.getElementById("user-dropdown")?.classList.remove("show");
    clearBiometricSessionFlag();
    showBiometricLockScreen(true);
}

export async function verifyBiometricUnlock() {
    if (isVerifyingBiometric) return;
    const cfg = getBiometricConfig();
    const lockEl = document.getElementById("biometric-lock-screen");
    const appEl = document.getElementById("app-content");
    const msgEl = document.getElementById("bioLockStatusMsg");
    const btnEl = document.getElementById("btnBioUnlock");

    if (!cfg || !cfg.credentialId) {
        if (lockEl) lockEl.style.display = "none";
        if (appEl) appEl.style.display = "block";
        return;
    }

    isVerifyingBiometric = true;
    if (btnEl) {
        btnEl.disabled = true;
        btnEl.innerHTML = `<i class="fas fa-spinner fa-spin"></i> Verificando digital...`;
    }
    if (msgEl) msgEl.textContent = "Encoste o dedo no sensor do aparelho...";

    try {
        const challenge = new Uint8Array(32);
        crypto.getRandomValues(challenge);

        const assertion = await navigator.credentials.get({
            publicKey: {
                challenge,
                rpId: window.location.hostname,
                allowCredentials: [
                    {
                        id: base64UrlToUint8Array(cfg.credentialId),
                        type: "public-key",
                        transports: ["internal"]
                    }
                ],
                userVerification: "required",
                timeout: 60000
            }
        });

        if (assertion) {
            markBiometricUnlockedForSession();
            resetInactivityLockTimer();
            if (lockEl) lockEl.style.display = "none";
            if (appEl) appEl.style.display = "block";
            toast("🔓 Acesso liberado!");
        }
    } catch (err) {
        console.warn("Verificação biométrica não concluída:", err);
        if (msgEl) {
            msgEl.textContent = "Toque no botão abaixo para validar sua digital.";
        }
    } finally {
        isVerifyingBiometric = false;
        if (btnEl) {
            btnEl.disabled = false;
            btnEl.innerHTML = `<i class="fas fa-fingerprint"></i> Desbloquear com Digital`;
        }
    }
}

export async function usePasswordFallbackFromBiometric() {
    localStorage.removeItem(BIOMETRIC_STORAGE_KEY);
    clearBiometricSessionFlag();
    const lockEl = document.getElementById("biometric-lock-screen");
    if (lockEl) lockEl.style.display = "none";
    try {
        await supabaseClient?.auth.signOut();
    } catch (_) {}
    location.reload();
}

function triggerInactivityLockIfNeeded() {
    const activeCfg = getBiometricConfig();
    if (!activeCfg || !activeCfg.enabled) return;
    const lockEl = document.getElementById("biometric-lock-screen");
    const alreadyLocked = lockEl && lockEl.style.display === "flex";
    if (alreadyLocked) return;

    if (Date.now() - lastActivityTimestamp >= AUTO_LOCK_INACTIVE_MS) {
        clearBiometricSessionFlag();
        showBiometricLockScreen(true);
    }
}

function resetInactivityLockTimer() {
    lastActivityTimestamp = Date.now();
    if (inactivityLockTimer) clearTimeout(inactivityLockTimer);

    const activeCfg = getBiometricConfig();
    if (!activeCfg || !activeCfg.enabled) return;

    inactivityLockTimer = setTimeout(() => {
        triggerInactivityLockIfNeeded();
    }, AUTO_LOCK_INACTIVE_MS);
}

export function initBiometricGuard() {
    updateBiometricMenuUI();

    const lockEl = document.getElementById("biometric-lock-screen");
    const cfg = getBiometricConfig();
    const alreadyUnlocked = sessionStorage.getItem(BIOMETRIC_UNLOCKED_KEY) === "1";

    if (cfg && cfg.enabled && !alreadyUnlocked && lockEl && lockEl.style.display === "flex") {
        showBiometricLockScreen(true);
    } else if (cfg && cfg.enabled) {
        resetInactivityLockTimer();
    }

    // Monitora interações do usuário (com throttle de 5s) para contar 15 min de inatividade
    let lastThrottle = 0;
    const onUserActivity = () => {
        const now = Date.now();
        if (now - lastThrottle < 5000) return;
        lastThrottle = now;
        resetInactivityLockTimer();
    };
    ["pointerdown", "keydown", "touchstart", "click", "scroll"].forEach(evt => {
        window.addEventListener(evt, onUserActivity, { passive: true });
    });

    document.addEventListener("visibilitychange", () => {
        const activeCfg = getBiometricConfig();
        if (!activeCfg || !activeCfg.enabled) return;

        if (document.visibilityState === "visible") {
            if (Date.now() - lastActivityTimestamp >= AUTO_LOCK_INACTIVE_MS) {
                triggerInactivityLockIfNeeded();
            } else {
                resetInactivityLockTimer();
            }
        }
    });
}
