KatonahAuth.requireAuth();

const bookingForm = document.getElementById("booking-form");
const estimateCard = document.getElementById("estimate-card");
const mapStatus = document.getElementById("map-status");
const trackingPanel = document.getElementById("tracking-panel");
const trackingCard = document.getElementById("tracking-card");
const clientStatus = document.getElementById("client-status");
const bookingPanel = document.getElementById("booking-panel");
const accountInline = document.getElementById("account-inline");
const pickupModeButton = document.getElementById("pickup-mode");
const dropoffModeButton = document.getElementById("dropoff-mode");
const reservationOnlyFields = [...document.querySelectorAll(".reservation-only")];
const pickupInput = bookingForm?.elements.namedItem("pickup");
const dropoffInput = bookingForm?.elements.namedItem("dropoff");
const submitBookingButton = document.getElementById("submit-booking");

let map;
let selectedMapMode = "pickup";
let pickupMarker;
let dropoffMarker;
let pickupPoint = null;
let dropoffPoint = null;

function toRadians(value) {
  return (value * Math.PI) / 180;
}

function calculateDistanceMiles(startPoint, endPoint) {
  if (!startPoint || !endPoint) return 0;

  const earthRadiusMiles = 3958.8;
  const deltaLat = toRadians(endPoint.lat - startPoint.lat);
  const deltaLng = toRadians(endPoint.lng - startPoint.lng);
  const startLat = toRadians(startPoint.lat);
  const endLat = toRadians(endPoint.lat);

  const a = Math.sin(deltaLat / 2) ** 2
    + Math.cos(startLat) * Math.cos(endLat) * Math.sin(deltaLng / 2) ** 2;
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));

  return Number((earthRadiusMiles * c).toFixed(2));
}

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

function setMapStatus(message, tone = "") {
  if (!mapStatus) return;
  mapStatus.classList.remove("is-error", "is-success");
  if (tone) {
    mapStatus.classList.add(tone);
  }
  mapStatus.textContent = message;
}

function renderAccountSummary() {
  KatonahAuth.renderAccountUI();
  const user = KatonahAuth.getUser();
  if (!user || !accountInline) return;

  accountInline.innerHTML = `
    <p class="eyebrow">Reservando como</p>
    <strong>${user.fullName}</strong>
    <p>${user.phone || "Sin teléfono"} · ${user.email}</p>
  `;
}

function toggleReservationFields() {
  const serviceType = bookingForm?.elements.namedItem("serviceType")?.value;
  const isFutureReservation = serviceType === "Reserved";

  reservationOnlyFields.forEach((field) => {
    field.classList.toggle("is-visible", isFutureReservation);
    const input = field.querySelector("input");
    if (!input) return;
    if (input.type === "date" || input.type === "time") {
      input.required = isFutureReservation;
    }
    if (!isFutureReservation && (input.type === "date" || input.type === "time")) {
      input.value = "";
    }
  });
}

function calculateEstimate(formData) {
  const serviceConfig = {
    Immediate: { base: 12, perMile: 3.2 },
    Reserved: { base: 16, perMile: 3.6 },
    Medical: { base: 22, perMile: 4.1 },
    Airport: { base: 28, perMile: 4.6 }
  };
  const selectedService = serviceConfig[formData.serviceType] || serviceConfig.Immediate;
  const routeMiles = calculateDistanceMiles(pickupPoint, dropoffPoint);
  const minimumMiles = routeMiles > 0 ? routeMiles : 3;
  const base = Number((selectedService.base + minimumMiles * selectedService.perMile).toFixed(2));
  const stops = Number(formData.stops || 0) * 8;
  const waiting = Number(formData.waiting || 0) * 1.5;
  const taxes = Number(((base + stops + waiting) * 0.085).toFixed(2));
  const total = Number((base + stops + waiting + taxes).toFixed(2));

  return {
    base,
    routeMiles,
    stops,
    waiting,
    taxes,
    total
  };
}

function renderEstimate(formValues) {
  if (!estimateCard) return;
  const estimate = calculateEstimate(formValues);

  estimateCard.innerHTML = `
    <div class="estimate-row"><p>Distancia</p><strong>${estimate.routeMiles ? `${estimate.routeMiles} mi` : "Pendiente en mapa"}</strong></div>
    <div class="estimate-row"><p>Costo base</p><strong>${formatCurrency(estimate.base)}</strong></div>
    <div class="estimate-row"><p>Paradas extra</p><strong>${formatCurrency(estimate.stops)}</strong></div>
    <div class="estimate-row"><p>Waiting time</p><strong>${formatCurrency(estimate.waiting)}</strong></div>
    <div class="estimate-row"><p>Impuestos</p><strong>${formatCurrency(estimate.taxes)}</strong></div>
    <div class="estimate-row estimate-total"><p>Total estimado</p><strong>${formatCurrency(estimate.total)}</strong></div>
  `;

  return estimate;
}

function setSelectedMapMode(mode) {
  selectedMapMode = mode;
  pickupModeButton?.classList.toggle("is-active", mode === "pickup");
  dropoffModeButton?.classList.toggle("is-active", mode === "dropoff");
  setMapStatus(
    mode === "pickup"
      ? "Haz clic en el mapa para elegir el pickup o escribe la dirección."
      : "Haz clic en el mapa para elegir el destino o escribe la dirección."
  );
}

function updateMarker(marker, point, title) {
  if (!map || !window.L) return marker;

  if (!marker) {
    return window.L.marker([point.lat, point.lng], { title }).addTo(map);
  }

  marker.setLatLng([point.lat, point.lng]);
  return marker;
}

async function reverseGeocodePosition(point, target) {
  let formattedAddress = `${point.lat.toFixed(5)}, ${point.lng.toFixed(5)}`;

  try {
    const response = await fetch(
      `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${point.lat}&lon=${point.lng}`,
      {
        headers: { Accept: "application/json" }
      }
    );

    if (response.ok) {
      const result = await response.json();
      formattedAddress = result.display_name || formattedAddress;
    }
  } catch (_error) {
    // Keep coordinates as fallback for demo mode.
  }

  if (target === "pickup" && pickupInput) {
    pickupPoint = point;
    pickupInput.value = formattedAddress;
    pickupMarker = updateMarker(pickupMarker, point, "Pickup");
  }

  if (target === "dropoff" && dropoffInput) {
    dropoffPoint = point;
    dropoffInput.value = formattedAddress;
    dropoffMarker = updateMarker(dropoffMarker, point, "Destino");
  }

  setMapStatus(`Dirección seleccionada para ${target === "pickup" ? "pickup" : "destino"}: ${formattedAddress}`);
  if (bookingForm) {
    renderEstimate(Object.fromEntries(new FormData(bookingForm).entries()));
  }
}

async function geocodeAddress(address) {
  if (!address) return null;

  try {
    const response = await fetch(
      `https://nominatim.openstreetmap.org/search?format=jsonv2&limit=1&q=${encodeURIComponent(address)}`,
      {
        headers: { Accept: "application/json" }
      }
    );

    if (!response.ok) return null;

    const results = await response.json();
    const match = results[0];
    if (!match) return null;

    return {
      lat: Number(match.lat),
      lng: Number(match.lon)
    };
  } catch (_error) {
    return null;
  }
}

async function ensureRoutePoints(formData) {
  if (!pickupPoint && formData.pickup) {
    pickupPoint = await geocodeAddress(formData.pickup);
    if (pickupPoint) {
      pickupMarker = updateMarker(pickupMarker, pickupPoint, "Pickup");
    }
  }

  if (!dropoffPoint && formData.dropoff) {
    dropoffPoint = await geocodeAddress(formData.dropoff);
    if (dropoffPoint) {
      dropoffMarker = updateMarker(dropoffMarker, dropoffPoint, "Destino");
    }
  }

  if (map && pickupPoint && dropoffPoint) {
    map.fitBounds(
      [
        [pickupPoint.lat, pickupPoint.lng],
        [dropoffPoint.lat, dropoffPoint.lng]
      ],
      { padding: [40, 40] }
    );
  }
}

function initializeMap() {
  if (!window.L) {
    setMapStatus("No se pudo cargar Leaflet para el mapa.", "is-error");
    return;
  }

  map = window.L.map("map", { zoomControl: true }).setView([41.2587, -73.6857], 11);

  window.L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
    maxZoom: 19,
    attribution: "&copy; OpenStreetMap contributors"
  }).addTo(map);

  map.on("click", async (event) => {
    const point = {
      lat: event.latlng.lat,
      lng: event.latlng.lng
    };
    await reverseGeocodePosition(point, selectedMapMode);
  });

  setSelectedMapMode("pickup");
}

function showTrackingPanel() {
  trackingPanel?.classList.add("is-visible");
  bookingPanel?.classList.remove("span-12");
  bookingPanel?.classList.add("span-8");
}

function renderTrackingState(booking, notificationPreview = null) {
  if (!trackingCard || !clientStatus) return;

  const driverName = booking.driver_name || "Pendiente de asignación";
  const vehicleName = booking.vehicle_label || "Se notificará cuando el chofer quede asignado";
  const route = `${booking.pickup_address} → ${booking.dropoff_address}`;
  const eta = booking.booking_kind === "future" ? "Servicio programado" : "Asignación inmediata";
  const total = booking.estimated_total ? formatCurrency(booking.estimated_total) : "Pendiente";

  trackingCard.innerHTML = `
    <div class="tracking-row"><p>Estado</p><span class="status-chip success">${toTitleCase(booking.status)}</span></div>
    <div class="tracking-row"><p>Servicio</p><strong>${toTitleCase(booking.service_type)}</strong></div>
    <div class="tracking-row"><p>Chofer</p><strong>${driverName}</strong></div>
    <div class="tracking-row"><p>Vehículo</p><strong>${vehicleName}</strong></div>
    <div class="tracking-row"><p>Fecha</p><strong>${formatDateTime(booking.booking_at)}</strong></div>
    <div class="tracking-row"><p>ETA</p><strong>${eta}</strong></div>
    <div class="tracking-row"><p>Ruta</p><strong>${route}</strong></div>
    <div class="tracking-row"><p>Total estimado</p><strong>${total}</strong></div>
  `;

  const timelineItems = [
    {
      title: "Reserva confirmada",
      detail: `Katonah Taxi registró tu servicio para ${formatDateTime(booking.booking_at)}.`
    },
    {
      title: "Asignación de chofer",
      detail: booking.driver_name
        ? `${booking.driver_name} aparece asignado en tu reserva.`
        : "El chofer aparecerá aquí cuando la operación lo asigne."
    },
    {
      title: "Mensajes automáticos",
      detail: notificationPreview?.sms
        || "El sistema enviará confirmación por SMS y email con el teléfono y email oficiales."
    },
    {
      title: "Llegada al pickup",
      detail: "Cuando el chofer marque llegada, el cliente recibirá un aviso automático."
    }
  ];

  clientStatus.innerHTML = timelineItems.map((item) => `
    <article class="timeline-item">
      <p class="eyebrow">${item.title}</p>
      <p>${item.detail}</p>
    </article>
  `).join("");
}

function fillDemoForm() {
  if (!bookingForm) return;

  bookingForm.serviceType.value = "Reserved";
  bookingForm.paymentMethod.value = "Contract";
  bookingForm.pickup.value = "15 Katonah Ave, Katonah, NY";
  bookingForm.dropoff.value = "Westchester Medical Center";
  bookingForm.date.value = "2026-04-21";
  bookingForm.time.value = "08:00";
  bookingForm.stops.value = "1";
  bookingForm.waiting.value = "5";
  bookingForm.notes.value = "Paciente con cita médica. Confirmar por SMS.";

  pickupPoint = { lat: 41.2587, lng: -73.6857 };
  dropoffPoint = { lat: 41.2954, lng: -73.8001 };

  if (map) {
    pickupMarker = updateMarker(pickupMarker, pickupPoint, "Pickup");
    dropoffMarker = updateMarker(dropoffMarker, dropoffPoint, "Destino");
    map.fitBounds([
      [pickupPoint.lat, pickupPoint.lng],
      [dropoffPoint.lat, dropoffPoint.lng]
    ], { padding: [40, 40] });
  }

  toggleReservationFields();
  renderEstimate(Object.fromEntries(new FormData(bookingForm).entries()));
  setMapStatus("Ejemplo cargado. Puedes editar direcciones, fecha o método de pago.");
}

function wireMapModeButtons() {
  pickupModeButton?.addEventListener("click", () => setSelectedMapMode("pickup"));
  dropoffModeButton?.addEventListener("click", () => setSelectedMapMode("dropoff"));
}

function wireBookingForm() {
  if (!bookingForm) return;

  const updateEstimate = () => {
    toggleReservationFields();
    renderEstimate(Object.fromEntries(new FormData(bookingForm).entries()));
  };

  bookingForm.addEventListener("input", updateEstimate);
  bookingForm.addEventListener("change", updateEstimate);

  bookingForm.addEventListener("submit", async (event) => {
    event.preventDefault();

    const formData = Object.fromEntries(new FormData(bookingForm).entries());
    const user = KatonahAuth.getUser();

    submitBookingButton?.setAttribute("disabled", "disabled");
    setMapStatus("Creando reserva y generando confirmación...", "");

    try {
      await ensureRoutePoints(formData);
      const estimate = renderEstimate(formData);

      const response = await KatonahAuth.apiFetch("/api/bookings", {
        method: "POST",
        body: JSON.stringify({
          userId: user.userId,
          serviceType: formData.serviceType,
          paymentMethod: formData.paymentMethod,
          pickup: formData.pickup,
          dropoff: formData.dropoff,
          pickupLat: pickupPoint?.lat || null,
          pickupLng: pickupPoint?.lng || null,
          dropoffLat: dropoffPoint?.lat || null,
          dropoffLng: dropoffPoint?.lng || null,
          date: formData.date,
          time: formData.time,
          stops: formData.stops,
          waiting: formData.waiting,
          notes: formData.notes,
          estimatedTotal: estimate.total
        })
      });

      const booking = {
        ...response.booking,
        driver_name: null,
        vehicle_label: null
      };

      showTrackingPanel();
      renderTrackingState(booking, response.notificationPreview);
      setMapStatus(`Reserva creada con éxito. Código: ${booking.booking_id.slice(0, 8).toUpperCase()}`, "is-success");

      bookingForm.reset();
      pickupPoint = null;
      dropoffPoint = null;

      if (pickupMarker) {
        map.removeLayer(pickupMarker);
        pickupMarker = null;
      }

      if (dropoffMarker) {
        map.removeLayer(dropoffMarker);
        dropoffMarker = null;
      }

      toggleReservationFields();
      renderEstimate(Object.fromEntries(new FormData(bookingForm).entries()));
      setSelectedMapMode("pickup");
    } catch (error) {
      setMapStatus(error.message, "is-error");
    } finally {
      submitBookingButton?.removeAttribute("disabled");
    }
  });

  document.getElementById("fill-demo")?.addEventListener("click", fillDemoForm);
  toggleReservationFields();
  renderEstimate(Object.fromEntries(new FormData(bookingForm).entries()));
}

renderAccountSummary();
wireMapModeButtons();
wireBookingForm();
initializeMap();
