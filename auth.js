(function () {
  const STORAGE_KEY = "katonah_user";

  function getUser() {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    try {
      return JSON.parse(raw);
    } catch {
      return null;
    }
  }

  function setUser(user) {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(user));
  }

  function clearUser() {
    localStorage.removeItem(STORAGE_KEY);
  }

  function requireAuth() {
    if (!getUser()) {
      window.location.href = "./login.html";
    }
  }

  function hasRole(roleName) {
    return getUser()?.role === roleName;
  }

  function requireRole(roleName) {
    const user = getUser();
    if (!user) {
      window.location.href = "./login.html";
      return;
    }
    if (user.role !== roleName) {
      window.location.href = "./index.html";
    }
  }

  async function apiFetch(path, options = {}) {
    const response = await fetch(path, {
      headers: {
        "Content-Type": "application/json",
        ...(options.headers || {})
      },
      ...options
    });

    const contentType = response.headers.get("content-type") || "";
    const data = contentType.includes("application/json") ? await response.json() : null;

    if (!response.ok) {
      throw new Error(data?.error || "Request failed.");
    }

    return data;
  }

  function renderAccountUI(options = {}) {
    const user = getUser();
    if (!user) return;

    const {
      accountCardId = "account-card",
      navSelector = ".nav-links",
      logoutContainerId = "logout-container"
    } = options;

    const accountCard = document.getElementById(accountCardId);
    if (accountCard) {
      accountCard.innerHTML = `
        <p class="eyebrow">Cuenta</p>
        <strong>${user.fullName}</strong>
        <p>${user.email}</p>
        <p>${user.phone || ""}</p>
      `;
    }

    const nav = document.querySelector(navSelector);
    if (nav && user.role !== "driver") {
      const driverLink = nav.querySelector('a[href="./chofer.html"]');
      driverLink?.remove();
    }

    const logoutContainer = document.getElementById(logoutContainerId);
    if (logoutContainer) {
      logoutContainer.innerHTML = `<button class="ghost-button logout-button" id="logout-button" type="button">Cerrar sesión</button>`;
      logoutContainer.querySelector("#logout-button")?.addEventListener("click", () => {
        clearUser();
        window.location.href = "./login.html";
      });
    }
  }

  window.KatonahAuth = {
    getUser,
    setUser,
    clearUser,
    requireAuth,
    hasRole,
    requireRole,
    renderAccountUI,
    apiFetch
  };
})();
