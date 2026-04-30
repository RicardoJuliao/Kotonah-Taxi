KatonahAuth.requireRole("driver");
KatonahAuth.renderAccountUI();

const kpiGrid = document.getElementById("kpi-grid");
const driverCards = document.getElementById("driver-cards");
const tripBreakdown = document.getElementById("trip-breakdown");
const invoiceTableBody = document.getElementById("invoice-table-body");
const driverVisibility = document.getElementById("driver-visibility");

const driverVisibilityItems = [
  { title: "Días trabajados", detail: "Consulta diaria o semanal del trabajo realizado." },
  { title: "Viajes realizados", detail: "Lista de servicios con fecha, hora y total generado." },
  { title: "Gastos cargados", detail: "Gasolina, car wash y otros descuentos operativos." },
  { title: "Balance pendiente", detail: "Monto final que debe entregar a la compañía." }
];

function formatCurrency(value) {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD"
  }).format(Number(value || 0));
}

function formatDate(value) {
  if (!value) return "Pendiente";
  return new Date(value).toLocaleDateString("es-VE", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit"
  });
}

function formatDateTime(value) {
  if (!value) return "Pendiente";
  return new Date(value).toLocaleString("es-VE", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit"
  });
}

function toTitleCase(value) {
  return String(value || "")
    .replace(/_/g, " ")
    .replace(/\b\w/g, (letter) => letter.toUpperCase());
}

function renderDriverVisibility() {
  driverVisibility.innerHTML = driverVisibilityItems.map((item) => `
    <article class="payment-card">
      <p class="eyebrow">${item.title}</p>
      <p>${item.detail}</p>
    </article>
  `).join("");
}

function renderEmptyTable(message) {
  invoiceTableBody.innerHTML = `
    <tr>
      <td colspan="5">
        <div class="empty-state"><p>${message}</p></div>
      </td>
    </tr>
  `;
}

async function loadDriverDashboard() {
  try {
    const user = KatonahAuth.getUser();
    const response = await KatonahAuth.apiFetch(`/api/drivers/${user.userId}/dashboard`);
    const latestBalance = response.metrics.latestBalance;
    const activeTrip = response.activeTrip;
    const vehicle = response.vehicle;

    kpiGrid.innerHTML = [
      { label: "Viajes", value: String(response.metrics.totalTrips), detail: `${response.metrics.completedTrips} completados` },
      { label: "Activos", value: String(response.metrics.activeTrips), detail: activeTrip ? toTitleCase(activeTrip.status) : "Sin servicio activo" },
      { label: "Total generado", value: formatCurrency(response.metrics.generatedTotal), detail: "Historial cargado a la cuenta" },
      { label: "Debe a compañía", value: latestBalance ? formatCurrency(latestBalance.net_due_to_company) : formatCurrency(0), detail: latestBalance ? `${latestBalance.period_type} actual` : "Sin balance vigente" }
    ].map((item) => `
      <article class="kpi-card slide-up">
        <p class="eyebrow">${item.label}</p>
        <strong>${item.value}</strong>
        <p>${item.detail}</p>
      </article>
    `).join("");

    const recentExpenses = response.expenses.slice(0, 3).map((expense) => `
      <div class="trip-row">
        <p>${toTitleCase(expense.expense_type)}</p>
        <strong>${formatCurrency(expense.amount)}</strong>
      </div>
    `).join("") || "<p>Sin gastos recientes cargados.</p>";

    driverCards.innerHTML = `
      <article class="driver-card">
        <header>
          <div>
            <p class="eyebrow">Portal individual</p>
            <h4>${response.account.fullName}</h4>
          </div>
          <span class="tag">${toTitleCase(response.account.commissionType)}</span>
        </header>
        <div class="driver-metrics">
          <div><p>Email</p><strong>${response.account.email}</strong></div>
          <div><p>Teléfono</p><strong>${response.account.phone || "-"}</strong></div>
          <div><p>Licencia</p><strong>${response.account.licenseNumber}</strong></div>
          <div><p>Comisión</p><strong>${response.account.commissionType === "percentage" ? `${response.account.commissionValue}%` : formatCurrency(response.account.weeklyFlatFee)}</strong></div>
          <div><p>Vehículo</p><strong>${vehicle ? `${vehicle.make} ${vehicle.model}` : "No asignado"}</strong></div>
          <div><p>Placa</p><strong>${vehicle?.plate_number || "-"}</strong></div>
          <div><p>Balance gross</p><strong>${latestBalance ? formatCurrency(latestBalance.gross_total) : formatCurrency(0)}</strong></div>
          <div><p>Gastos</p><strong>${formatCurrency(response.metrics.expenseTotal)}</strong></div>
        </div>
        <div class="driver-extra">
          <p class="eyebrow">Gastos recientes</p>
          ${recentExpenses}
        </div>
      </article>
    `;

    const detail = response.latestTripDetail;
    tripBreakdown.innerHTML = detail ? [
      ["Estado", toTitleCase(detail.status)],
      ["Pickup", detail.pickup_address],
      ["Destino", detail.dropoff_address],
      ["Costo base", formatCurrency(detail.base_fare)],
      ["Peajes", formatCurrency(detail.tolls)],
      ["Propina", formatCurrency(detail.tip)],
      ["Paradas", formatCurrency(detail.stops_total)],
      ["Impuestos", formatCurrency(detail.taxes)],
      ["Waiting time", formatCurrency(detail.waiting_time_total)],
      ["Otros cargos", formatCurrency(detail.misc_charges)],
      ["Inicio", formatDateTime(detail.start_at)],
      ["Recogida", formatDateTime(detail.pickup_at)],
      ["Finalización", formatDateTime(detail.completed_at)],
      ["Total", formatCurrency(detail.total_detail_amount)]
    ].map(([label, value]) => `
      <div class="trip-row">
        <p>${label}</p>
        <strong>${value}</strong>
      </div>
    `).join("") : `<div class="empty-state"><p>No hay detalle de viaje disponible todavía.</p></div>`;

    if (response.trips.length) {
      invoiceTableBody.innerHTML = response.trips.map((trip) => `
        <tr>
          <td>${formatDate(trip.start_at || trip.pickup_at)}</td>
          <td>${trip.pickup_address} → ${trip.dropoff_address}</td>
          <td>${formatCurrency(trip.total_amount)}</td>
          <td>${latestBalance ? formatCurrency(latestBalance.net_due_to_company) : formatCurrency(0)}</td>
          <td><span class="pill">${toTitleCase(trip.status)}</span></td>
        </tr>
      `).join("");
    } else {
      renderEmptyTable("No hay viajes registrados para este chofer.");
    }
  } catch (error) {
    driverCards.innerHTML = `<div class="empty-state"><p>${error.message}</p></div>`;
    tripBreakdown.innerHTML = `<div class="empty-state"><p>No se pudo cargar el detalle del viaje.</p></div>`;
    renderEmptyTable("No se pudo cargar el historial.");
  }
}

renderDriverVisibility();
loadDriverDashboard();
