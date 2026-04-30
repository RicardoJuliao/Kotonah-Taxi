(function () {
  const toggleButton = document.getElementById("menu-toggle");
  const overlay = document.getElementById("sidebar-overlay");
  const body = document.body;

  if (!toggleButton || !overlay) return;

  function openSidebar() {
    body.classList.add("sidebar-open");
  }

  function closeSidebar() {
    body.classList.remove("sidebar-open");
  }

  toggleButton.addEventListener("click", () => {
    body.classList.toggle("sidebar-open");
  });

  overlay.addEventListener("click", closeSidebar);

  window.addEventListener("keydown", (event) => {
    if (event.key === "Escape") {
      closeSidebar();
    }
  });

  window.addEventListener("resize", () => {
    if (window.innerWidth < 721) {
      closeSidebar();
    }
  });
})();
