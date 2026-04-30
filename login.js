const authViews = [...document.querySelectorAll(".auth-form")];
const authButtons = [...document.querySelectorAll("[data-auth-view]")];
const authStatus = document.getElementById("auth-status");

function showAuthView(viewId) {
  authViews.forEach((view) => view.classList.toggle("is-visible", view.id === viewId));
  authButtons.forEach((button) => button.classList.toggle("is-active", button.dataset.authView === viewId));
}

authButtons.forEach((button) => {
  button.addEventListener("click", () => showAuthView(button.dataset.authView));
});

document.getElementById("login-form")?.addEventListener("submit", async (event) => {
  event.preventDefault();
  const formData = Object.fromEntries(new FormData(event.currentTarget).entries());
  try {
    const response = await KatonahAuth.apiFetch("/api/auth/login", {
      method: "POST",
      body: JSON.stringify({
        email: formData.email,
        password: formData.password
      })
    });

    KatonahAuth.setUser(response.user);
    window.location.href = response.user.role === "driver" ? "./chofer.html" : "./index.html";
  } catch (error) {
    authStatus.textContent = error.message;
  }
});

document.getElementById("register-form")?.addEventListener("submit", async (event) => {
  event.preventDefault();
  const formData = Object.fromEntries(new FormData(event.currentTarget).entries());
  try {
    const response = await KatonahAuth.apiFetch("/api/auth/register", {
      method: "POST",
      body: JSON.stringify(formData)
    });

    KatonahAuth.setUser(response.user);
    authStatus.textContent = "Cuenta creada. Redirigiendo a la app...";
    window.location.href = response.user.role === "driver" ? "./chofer.html" : "./index.html";
  } catch (error) {
    authStatus.textContent = error.message;
  }
});
