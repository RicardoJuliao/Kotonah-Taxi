KatonahAuth.requireAuth();
KatonahAuth.renderAccountUI();

const dashboardStats = document.getElementById("kpi-grid");
const bookingList = document.getElementById("booking-list");
const trackingCard = document.getElementById("tracking-card");
const clientStatus = document.getElementById("client-status");
const messageStack = document.getElementById("message-stack");
const trustList = document.getElementById("trust-list");

const trustModules = [
  "Fecha, hora, pickup y finalización visibles para el cliente.",
  "Confirmaciones con identidad oficial de Katonah Taxi en todos los mensajes.",
  "Detalle del viaje para justificar cargos y evitar disputas.",
  "Recordatorios automáticos 24h y 1h antes del servicio cuando aplique."
];

function formatCurrency(value) {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD"
  }).format(Number(value || 0));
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

function renderTrustModules() {
  trustList.innerHTML = trustModules.map((module) => `
    <article class="integration-card">
      <p>${module}</p>
    </article>
  `).join("");
}

function renderEmptyState(container, message) {
  container.innerHTML = `<div class="empty-state"><p>${message}</p></div>`;
}

function renderTimeline(booking) {
  const items = [
    {
      title: "Reserva confirmada",
      detail: booking
        ? `Servicio confirmado para ${formatDateTime(booking.booking_at)}.`
        : "Todavía no hay una reserva activa."
    },
    {
      title: "Chofer asignado",
      detail: booking?.driver_name
        ? `${booking.driver_name} figura como chofer asignado.`
        : "Aparecerá aquí cuando la operación asigne un conductor."
    },
    {
      title: "Vehículo y ruta",
      detail: booking
        ? `${booking.pickup_address} → ${booking.dropoff_address}`
        : "Se mostrará la ruta cuando haya una solicitud registrada."
    },
    {
      title: "Confirmación de llegada",
      detail: "Cuando el chofer marque llegada, el sistema enviará un aviso automático al cliente."
    }
  ];

  clientStatus.innerHTML = items.map((item) => `
    <article class="timeline-item">
      <p class="eyebrow">${item.title}</p>
      <p>${item.detail}</p>
    </article>
  `).join("");
}

async function loadCustomerDashboard() {
  try {
    const user = KatonahAuth.getUser();
    const response = await KatonahAuth.apiFetch(`/api/customers/${user.userId}/dashboard`);
    const activeBooking = response.activeBooking;

    dashboardStats.innerHTML = [
      { label: "Reservas totales", value: String(response.metrics.totalBookings), detail: "Historial del cliente" },
      { label: "Activas", value: String(response.metrics.activeBookings), detail: "Pendientes, confirmadas o asignadas" },
      { label: "Futuras", value: String(response.metrics.futureBookings), detail: "Bookings programados" },
      { label: "Saldo pendiente", value: formatCurrency(response.metrics.outstandingBalance), detail: `${response.metrics.invoicesPending} facturas por cobrar` }
    ].map((item) => `
      <article class="kpi-card slide-up">
        <p class="eyebrow">${item.label}</p>
        <strong>${item.value}</strong>
        <p>${item.detail}</p>
      </article>
    `).join("");

    if (response.bookings.length) {
      bookingList.innerHTML = response.bookings.map((booking) => {
        const vehicleLabel = booking.make && booking.model
          ? `${booking.make} ${booking.model} · ${booking.plate_number || "Sin placa"}`
          : "Vehículo pendiente";

        return `
          <article class="booking-card">
            <div class="booking-card-header">
              <div>
                <p class="eyebrow">${toTitleCase(booking.service_type)}</p>
                <h4>${booking.pickup_address} → ${booking.dropoff_address}</h4>
              </div>
              <span class="tag">${toTitleCase(booking.status)}</span>
            </div>
            <div class="booking-meta">
              <span class="pill">${formatDateTime(booking.booking_at)}</span>
              <span class="pill">${toTitleCase(booking.booking_kind)}</span>
              <span class="pill">${toTitleCase(booking.payment_method)}</span>
            </div>
            <div class="driver-metrics compact-metrics">
              <div><p>Chofer</p><strong>${booking.driver_name || "Pendiente asignación"}</strong></div>
              <div><p>Vehículo</p><strong>${vehicleLabel}</strong></div>
              <div><p>Total estimado</p><strong>${formatCurrency(booking.estimated_total)}</strong></div>
              <div><p>Paradas</p><strong>${booking.stop_count || 0}</strong></div>
            </div>
            <p>${booking.notes || "Sin notas especiales."}</p>
          </article>
        `;
      }).join("");
    } else {
      renderEmptyState(bookingList, "Todavía no tienes viajes registrados. Haz una reserva para empezar.");
    }

    if (activeBooking) {
      const vehicleLabel = activeBooking.make && activeBooking.model
        ? `${activeBooking.make} ${activeBooking.model} · ${activeBooking.plate_number || "Sin placa"}`
        : "Vehículo pendiente";

      trackingCard.innerHTML = `
        <div class="tracking-row"><p>Estado</p><span class="status-chip success">${toTitleCase(activeBooking.status)}</span></div>
        <div class="tracking-row"><p>Chofer</p><strong>${activeBooking.driver_name || "Pendiente asignación"}</strong></div>
        <div class="tracking-row"><p>Vehículo</p><strong>${vehicleLabel}</strong></div>
        <div class="tracking-row"><p>Servicio</p><strong>${toTitleCase(activeBooking.service_type)}</strong></div>
        <div class="tracking-row"><p>Fecha</p><strong>${formatDateTime(activeBooking.booking_at)}</strong></div>
        <div class="tracking-row"><p>Ruta</p><strong>${activeBooking.pickup_address} → ${activeBooking.dropoff_address}</strong></div>
      `;
    } else {
      renderEmptyState(trackingCard, "No hay un viaje activo en este momento.");
    }

    renderTimeline(activeBooking);

    if (response.notifications.length) {
      messageStack.innerHTML = response.notifications.map((message) => `
        <article class="message-card">
          <header>
            <div>
              <p class="eyebrow">${message.channel.toUpperCase()}</p>
              <h4>${toTitleCase(message.template_key)}</h4>
            </div>
            <span class="tag">${toTitleCase(message.status)}</span>
          </header>
          <p class="message-body">${message.message_body}</p>
          <div class="message-footer">
            <span class="pill">${formatDateTime(message.sent_at || message.created_at)}</span>
          </div>
        </article>
      `).join("");
    } else {
      renderEmptyState(messageStack, "Aún no hay mensajes enviados desde la plataforma.");
    }
  } catch (error) {
    renderEmptyState(bookingList, error.message);
    renderEmptyState(trackingCard, "No se pudo cargar el tracking.");
    renderEmptyState(messageStack, "No se pudieron cargar las notificaciones.");
    renderTimeline(null);
  }
}

renderTrustModules();
loadCustomerDashboard();
