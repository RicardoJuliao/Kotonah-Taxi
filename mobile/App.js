import React, { useEffect, useMemo, useState } from "react";
import {
  ActivityIndicator,
  Modal,
  Platform,
  Pressable,
  SafeAreaView,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  TextInput,
  View
} from "react-native";
import { StatusBar as ExpoStatusBar } from "expo-status-bar";
import MapView, { Marker, Polyline } from "react-native-maps";

const COLORS = {
  bg: "#f4f8fc",
  surface: "#ffffff",
  surfaceAlt: "#eef4fb",
  border: "#c7d8ea",
  borderStrong: "#90afd0",
  ink: "#0f2744",
  muted: "#5b738d",
  blue: "#12385f",
  blueAlt: "#1f5388",
  blueSoft: "#dce8f5",
  danger: "#9d2f2f"
};

const API_HOST = Platform.OS === "android" ? "10.0.2.2" : "localhost";
const API_BASE_URL = `http://${API_HOST}:3000`;

const SERVICE_TYPES = ["Immediate", "Reserved", "Medical", "Airport"];
const PAYMENT_TYPES = ["Cash", "Card", "Check", "Contract"];

const CUSTOMER_TABS = [
  { id: "book", label: "Reservar" },
  { id: "trips", label: "Viajes" }
];

const DRIVER_TABS = [
  { id: "book", label: "Reservar" },
  { id: "trips", label: "Viajes" },
  { id: "driver", label: "Chofer" }
];

function apiFetch(path, options = {}) {
  return fetch(`${API_BASE_URL}${path}`, {
    headers: {
      "Content-Type": "application/json",
      ...(options.headers || {})
    },
    ...options
  }).then(async (response) => {
    const contentType = response.headers.get("content-type") || "";
    const data = contentType.includes("application/json") ? await response.json() : null;

    if (!response.ok) {
      throw new Error(data?.error || "Request failed.");
    }

    return data;
  });
}

function toTitleCase(value) {
  return String(value || "")
    .replace(/_/g, " ")
    .replace(/\b\w/g, (letter) => letter.toUpperCase());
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

function buildLatDelta(startPoint, endPoint) {
  if (!startPoint || !endPoint) return 0.08;
  return Math.max(Math.abs(startPoint.lat - endPoint.lat) * 1.8, 0.03);
}

function buildLngDelta(startPoint, endPoint) {
  if (!startPoint || !endPoint) return 0.08;
  return Math.max(Math.abs(startPoint.lng - endPoint.lng) * 1.8, 0.03);
}

async function geocodeAddress(address) {
  if (!address) return null;

  const response = await fetch(
    `https://nominatim.openstreetmap.org/search?format=jsonv2&limit=1&q=${encodeURIComponent(address)}`
  );

  if (!response.ok) return null;
  const data = await response.json();
  const match = data[0];

  if (!match) return null;

  return {
    lat: Number(match.lat),
    lng: Number(match.lon)
  };
}

async function reverseGeocodePoint(point) {
  if (!point) return "";

  const response = await fetch(
    `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${point.lat}&lon=${point.lng}`
  );

  if (!response.ok) return "";
  const data = await response.json();
  const address = data.address || {};
  const street = address.road || address.pedestrian || address.cycleway || address.footway;
  const houseNumber = address.house_number ? `${address.house_number} ` : "";
  const area = address.suburb || address.neighbourhood || address.city || address.town || address.village || "";

  if (street && area) {
    return `${houseNumber}${street}, ${area}`;
  }

  if (street) {
    return `${houseNumber}${street}`.trim();
  }

  return data.display_name?.split(",").slice(0, 2).join(",").trim() || "";
}

async function fetchRoadRoute(startPoint, endPoint) {
  if (!startPoint || !endPoint) {
    return {
      coordinates: [],
      distanceMiles: 0
    };
  }

  const response = await fetch(
    `https://router.project-osrm.org/route/v1/driving/${startPoint.lng},${startPoint.lat};${endPoint.lng},${endPoint.lat}?overview=full&geometries=geojson`
  );

  if (!response.ok) {
    throw new Error("No se pudo calcular la ruta por carretera.");
  }

  const data = await response.json();
  const route = data.routes?.[0];

  if (!route) {
    throw new Error("No se encontró una ruta por carretera entre esos puntos.");
  }

  return {
    coordinates: route.geometry.coordinates.map(([lng, lat]) => ({
      latitude: lat,
      longitude: lng
    })),
    distanceMiles: Number(((route.distance || 0) / 1609.34).toFixed(2))
  };
}

function calculateEstimate(serviceType, stops, waiting, pickupPoint, dropoffPoint, routeDistanceMiles = 0) {
  const config = {
    Immediate: { base: 12, perMile: 3.2 },
    Reserved: { base: 16, perMile: 3.6 },
    Medical: { base: 22, perMile: 4.1 },
    Airport: { base: 28, perMile: 4.6 }
  };

  const selected = config[serviceType] || config.Immediate;
  const routeMiles = routeDistanceMiles || calculateDistanceMiles(pickupPoint, dropoffPoint);
  const billableMiles = routeMiles > 0 ? routeMiles : 3;
  const base = Number((selected.base + billableMiles * selected.perMile).toFixed(2));
  const stopsValue = Number(stops || 0) * 8;
  const waitingValue = Number(waiting || 0) * 1.5;
  const taxes = Number(((base + stopsValue + waitingValue) * 0.085).toFixed(2));
  const total = Number((base + stopsValue + waitingValue + taxes).toFixed(2));

  return {
    routeMiles,
    base,
    stops: stopsValue,
    waiting: waitingValue,
    taxes,
    total
  };
}

function SectionCard({ eyebrow, title, children }) {
  return (
    <View style={styles.sectionCard}>
      <View style={styles.sectionHeader}>
        {eyebrow ? <Text style={styles.eyebrowBlue}>{eyebrow}</Text> : null}
        <Text style={styles.sectionTitle}>{title}</Text>
      </View>
      {children}
    </View>
  );
}

function MetricBox({ label, value, detail }) {
  return (
    <View style={styles.metricBox}>
      <Text style={styles.metricLabel}>{label}</Text>
      <Text style={styles.metricValue}>{value}</Text>
      <Text style={styles.metricDetail}>{detail}</Text>
    </View>
  );
}

function Field({
  label,
  value,
  onChangeText,
  placeholder,
  multiline = false,
  keyboardType = "default",
  secureTextEntry = false
}) {
  return (
    <View style={styles.fieldWrap}>
      <Text style={styles.fieldLabel}>{label}</Text>
      <TextInput
        multiline={multiline}
        value={value}
        onChangeText={onChangeText}
        placeholder={placeholder}
        placeholderTextColor={COLORS.muted}
        keyboardType={keyboardType}
        secureTextEntry={secureTextEntry}
        style={[styles.input, multiline && styles.textarea]}
      />
    </View>
  );
}

function OptionBar({ label, options, value, onChange }) {
  return (
    <View style={styles.fieldWrap}>
      <Text style={styles.fieldLabel}>{label}</Text>
      <View style={styles.optionBar}>
        {options.map((option) => {
          const active = option === value;

          return (
            <Pressable
              key={option}
              style={[styles.optionChip, active && styles.optionChipActive]}
              onPress={() => onChange(option)}
            >
              <Text style={[styles.optionChipText, active && styles.optionChipTextActive]}>
                {option}
              </Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

function MenuModal({ visible, onClose, user, activeTab, onSelectTab, onLogout }) {
  const tabs = user?.role === "driver" ? DRIVER_TABS : CUSTOMER_TABS;

  return (
    <Modal animationType="slide" transparent visible={visible} onRequestClose={onClose}>
      <Pressable style={styles.menuOverlay} onPress={onClose} />
      <View style={styles.menuPanel}>
        <View style={styles.menuBrand}>
          <View style={styles.menuMark}>
            <Text style={styles.menuMarkText}>K</Text>
          </View>
          <View>
            <Text style={styles.menuEyebrow}>Android App</Text>
            <Text style={styles.menuTitle}>Katonah Taxi</Text>
          </View>
        </View>

        <View style={styles.menuUser}>
          <Text style={styles.menuEyebrow}>Cuenta activa</Text>
          <Text style={styles.menuUserName}>{user?.fullName}</Text>
          <Text style={styles.menuUserMeta}>{user?.email}</Text>
          <Text style={styles.menuUserMeta}>{user?.phone || "Sin teléfono"}</Text>
        </View>

        <View style={styles.menuLinks}>
          {tabs.map((tab) => (
            <Pressable
              key={tab.id}
              onPress={() => {
                onSelectTab(tab.id);
                onClose();
              }}
              style={[styles.menuLink, activeTab === tab.id && styles.menuLinkActive]}
            >
              <Text style={[styles.menuLinkText, activeTab === tab.id && styles.menuLinkTextActive]}>
                {tab.label}
              </Text>
            </Pressable>
          ))}
        </View>

        <Pressable style={styles.menuLogoutButton} onPress={onLogout}>
          <Text style={styles.menuLogoutButtonText}>Cerrar sesión</Text>
        </Pressable>
      </View>
    </Modal>
  );
}

function LoginScreen({ onLogin }) {
  const [mode, setMode] = useState("login");
  const [status, setStatus] = useState("");
  const [loading, setLoading] = useState(false);
  const [loginForm, setLoginForm] = useState({
    email: "",
    password: ""
  });
  const [registerForm, setRegisterForm] = useState({
    fullName: "",
    phone: "",
    role: "customer",
    email: "",
    password: ""
  });

  async function handleLogin() {
    setLoading(true);
    setStatus("");

    try {
      const response = await apiFetch("/api/auth/login", {
        method: "POST",
        body: JSON.stringify(loginForm)
      });
      onLogin(response.user);
    } catch (error) {
      setStatus(error.message);
    } finally {
      setLoading(false);
    }
  }

  async function handleRegister() {
    setLoading(true);
    setStatus("");

    try {
      const response = await apiFetch("/api/auth/register", {
        method: "POST",
        body: JSON.stringify(registerForm)
      });
      onLogin(response.user);
    } catch (error) {
      setStatus(error.message);
    } finally {
      setLoading(false);
    }
  }

  return (
    <SafeAreaView style={styles.screen}>
      <StatusBar barStyle="dark-content" />
      <ExpoStatusBar style="dark" />
      <ScrollView contentContainerStyle={styles.authScroll}>
        <View style={styles.authCard}>
          <View style={styles.authBrand}>
            <View style={styles.authMark}>
              <Text style={styles.authMarkText}>K</Text>
            </View>
            <View style={styles.authBrandCopy}>
              <Text style={styles.eyebrowBlue}>Android App</Text>
              <Text style={styles.authTitle}>Katonah Taxi</Text>
              <Text style={styles.authSubtitle}>Reserva, consulta tus viajes y accede al portal de chofer desde una app móvil.</Text>
            </View>
          </View>

          <View style={styles.segment}>
            <Pressable
              style={[styles.segmentButton, mode === "login" && styles.segmentButtonActive]}
              onPress={() => setMode("login")}
            >
              <Text style={[styles.segmentText, mode === "login" && styles.segmentTextActive]}>Login</Text>
            </Pressable>
            <Pressable
              style={[styles.segmentButton, mode === "register" && styles.segmentButtonActive]}
              onPress={() => setMode("register")}
            >
              <Text style={[styles.segmentText, mode === "register" && styles.segmentTextActive]}>Crear cuenta</Text>
            </Pressable>
          </View>

          {mode === "login" ? (
            <View style={styles.formBlock}>
              <Field
                label="Email"
                value={loginForm.email}
                onChangeText={(value) => setLoginForm((current) => ({ ...current, email: value }))}
                placeholder="cliente@katonahdemo.com"
              />
              <Field
                label="Contraseña"
                value={loginForm.password}
                onChangeText={(value) => setLoginForm((current) => ({ ...current, password: value }))}
                placeholder="********"
                secureTextEntry
              />
              <Pressable style={styles.primaryButton} onPress={handleLogin} disabled={loading}>
                <Text style={styles.primaryButtonText}>{loading ? "Entrando..." : "Entrar"}</Text>
              </Pressable>
            </View>
          ) : (
            <View style={styles.formBlock}>
              <Field
                label="Nombre completo"
                value={registerForm.fullName}
                onChangeText={(value) => setRegisterForm((current) => ({ ...current, fullName: value }))}
                placeholder="Angela Rivera"
              />
              <Field
                label="Teléfono"
                value={registerForm.phone}
                onChangeText={(value) => setRegisterForm((current) => ({ ...current, phone: value }))}
                placeholder="(914) 555-0191"
              />
              <OptionBar
                label="Tipo de cuenta"
                options={["customer", "driver"]}
                value={registerForm.role}
                onChange={(value) => setRegisterForm((current) => ({ ...current, role: value }))}
              />
              <Field
                label="Email"
                value={registerForm.email}
                onChangeText={(value) => setRegisterForm((current) => ({ ...current, email: value }))}
                placeholder="cliente@katonahdemo.com"
              />
              <Field
                label="Contraseña"
                value={registerForm.password}
                onChangeText={(value) => setRegisterForm((current) => ({ ...current, password: value }))}
                placeholder="********"
                secureTextEntry
              />
              <Pressable style={styles.primaryButton} onPress={handleRegister} disabled={loading}>
                <Text style={styles.primaryButtonText}>{loading ? "Creando..." : "Crear cuenta"}</Text>
              </Pressable>
            </View>
          )}

          {status ? <Text style={styles.errorText}>{status}</Text> : null}
          <Text style={styles.helpText}>
            Esta app es un proyecto móvil separado. Para probarla en Android real puedes usar Expo Go o un emulador.
          </Text>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

function BookingScreen({ user }) {
  const [status, setStatus] = useState("Completa pickup y destino para calcular la distancia del viaje.");
  const [loading, setLoading] = useState(false);
  const [bookingCreated, setBookingCreated] = useState(null);
  const [mapTarget, setMapTarget] = useState("pickup");
  const [routeData, setRouteData] = useState({
    coordinates: [],
    distanceMiles: 0
  });
  const [form, setForm] = useState({
    serviceType: "Immediate",
    paymentMethod: "Cash",
    pickup: "",
    dropoff: "",
    date: "",
    time: "",
    stops: "0",
    waiting: "0",
    notes: ""
  });
  const [routePoints, setRoutePoints] = useState({
    pickup: null,
    dropoff: null
  });

  const mapRegion = useMemo(() => {
    const pickup = routePoints.pickup;
    const dropoff = routePoints.dropoff;

    if (pickup && dropoff) {
      return {
        latitude: (pickup.lat + dropoff.lat) / 2,
        longitude: (pickup.lng + dropoff.lng) / 2,
        latitudeDelta: buildLatDelta(pickup, dropoff),
        longitudeDelta: buildLngDelta(pickup, dropoff)
      };
    }

    if (pickup) {
      return {
        latitude: pickup.lat,
        longitude: pickup.lng,
        latitudeDelta: 0.04,
        longitudeDelta: 0.04
      };
    }

    return {
      latitude: 41.2587,
      longitude: -73.6854,
      latitudeDelta: 0.08,
      longitudeDelta: 0.08
    };
  }, [routePoints]);

  const estimate = useMemo(() => calculateEstimate(
    form.serviceType,
    form.stops,
    form.waiting,
    routePoints.pickup,
    routePoints.dropoff,
    routeData.distanceMiles
  ), [form, routePoints, routeData.distanceMiles]);

  const isFutureReservation = form.serviceType === "Reserved";

  useEffect(() => {
    let cancelled = false;

    async function loadRoadRoute() {
      if (!routePoints.pickup || !routePoints.dropoff) {
        setRouteData({
          coordinates: [],
          distanceMiles: 0
        });
        return;
      }

      try {
        const nextRoute = await fetchRoadRoute(routePoints.pickup, routePoints.dropoff);

        if (!cancelled) {
          setRouteData(nextRoute);
        }
      } catch (error) {
        if (!cancelled) {
          setRouteData({
            coordinates: [],
            distanceMiles: calculateDistanceMiles(routePoints.pickup, routePoints.dropoff)
          });
          setStatus(error.message);
        }
      }
    }

    loadRoadRoute();

    return () => {
      cancelled = true;
    };
  }, [routePoints.pickup, routePoints.dropoff]);

  async function handleMapPress(event) {
    const coordinate = event.nativeEvent.coordinate;
    const selectedPoint = {
      lat: Number(coordinate.latitude.toFixed(6)),
      lng: Number(coordinate.longitude.toFixed(6))
    };

    if (mapTarget === "pickup") {
      setRoutePoints((current) => ({ ...current, pickup: selectedPoint }));
      setStatus("Buscando dirección del pickup...");

      const address = await reverseGeocodePoint(selectedPoint);

      setForm((current) => ({
        ...current,
        pickup: address || `${selectedPoint.lat}, ${selectedPoint.lng}`
      }));
      setMapTarget("dropoff");
      setStatus("Pickup fijado en el mapa. Ahora selecciona el destino.");
      return;
    }

    setRoutePoints((current) => ({ ...current, dropoff: selectedPoint }));
    setStatus("Buscando dirección del destino...");

    const address = await reverseGeocodePoint(selectedPoint);

    setForm((current) => ({
      ...current,
      dropoff: address || `${selectedPoint.lat}, ${selectedPoint.lng}`
    }));
    setStatus("Destino fijado en el mapa. Ya puedes revisar el estimate o confirmar la reserva.");
  }

  async function refreshEstimateFromAddresses() {
    setStatus("Calculando distancia...");

    const pickup = await geocodeAddress(form.pickup);
    const dropoff = await geocodeAddress(form.dropoff);

    setRoutePoints({ pickup, dropoff });

    if (pickup && dropoff) {
      try {
        const nextRoute = await fetchRoadRoute(pickup, dropoff);
        setRouteData(nextRoute);
        setStatus(`Distancia por carretera calculada: ${nextRoute.distanceMiles} mi.`);
      } catch (error) {
        setRouteData({
          coordinates: [],
          distanceMiles: calculateDistanceMiles(pickup, dropoff)
        });
        setStatus("Se calculó la distancia base, pero no la ruta por carretera.");
      }
    } else {
      setStatus("No se pudieron ubicar ambas direcciones. Revisa las direcciones e inténtalo otra vez.");
    }
  }

  async function submitBooking() {
    setLoading(true);
    setStatus("Creando reserva...");

    try {
      let pickup = routePoints.pickup;
      let dropoff = routePoints.dropoff;
      let currentRouteData = routeData;

      if (!pickup || !dropoff) {
        pickup = await geocodeAddress(form.pickup);
        dropoff = await geocodeAddress(form.dropoff);
        setRoutePoints({ pickup, dropoff });
      }

      if (pickup && dropoff && !currentRouteData.distanceMiles) {
        try {
          currentRouteData = await fetchRoadRoute(pickup, dropoff);
          setRouteData(currentRouteData);
        } catch (error) {
          currentRouteData = {
            coordinates: [],
            distanceMiles: calculateDistanceMiles(pickup, dropoff)
          };
        }
      }

      const currentEstimate = calculateEstimate(
        form.serviceType,
        form.stops,
        form.waiting,
        pickup,
        dropoff,
        currentRouteData.distanceMiles
      );

      const response = await apiFetch("/api/bookings", {
        method: "POST",
        body: JSON.stringify({
          userId: user.userId,
          serviceType: form.serviceType,
          paymentMethod: form.paymentMethod,
          pickup: form.pickup,
          dropoff: form.dropoff,
          pickupLat: pickup?.lat || null,
          pickupLng: pickup?.lng || null,
          dropoffLat: dropoff?.lat || null,
          dropoffLng: dropoff?.lng || null,
          date: form.date,
          time: form.time,
          stops: form.stops,
          waiting: form.waiting,
          notes: form.notes,
          estimatedTotal: currentEstimate.total
        })
      });

      setBookingCreated(response.booking);
      setStatus(`Reserva creada: ${response.booking.booking_id.slice(0, 8).toUpperCase()}. ${response.notificationPreview.sms}`);
    } catch (error) {
      setStatus(error.message);
    } finally {
      setLoading(false);
    }
  }

  return (
    <ScrollView contentContainerStyle={styles.contentScroll}>
      <SectionCard eyebrow="Nueva reserva" title="Pedir taxi">
        <View style={styles.accountBanner}>
          <Text style={styles.accountBannerEyebrow}>Cuenta activa</Text>
          <Text style={styles.accountBannerName}>{user.fullName}</Text>
          <Text style={styles.accountBannerMeta}>{user.phone || "Sin teléfono"} · {user.email}</Text>
        </View>

        <View style={styles.mapCard}>
          <View style={styles.mapToolbar}>
            <Pressable
              style={[styles.mapTargetButton, mapTarget === "pickup" && styles.mapTargetButtonActive]}
              onPress={() => setMapTarget("pickup")}
            >
              <Text style={[styles.mapTargetButtonText, mapTarget === "pickup" && styles.mapTargetButtonTextActive]}>
                Elegir pickup
              </Text>
            </Pressable>
            <Pressable
              style={[styles.mapTargetButton, mapTarget === "dropoff" && styles.mapTargetButtonActive]}
              onPress={() => setMapTarget("dropoff")}
            >
              <Text style={[styles.mapTargetButtonText, mapTarget === "dropoff" && styles.mapTargetButtonTextActive]}>
                Elegir destino
              </Text>
            </Pressable>
            <Pressable
              style={styles.mapResetButton}
              onPress={() => {
                setRoutePoints({ pickup: null, dropoff: null });
                setRouteData({ coordinates: [], distanceMiles: 0 });
                setForm((current) => ({ ...current, pickup: "", dropoff: "" }));
                setMapTarget("pickup");
                setStatus("Ruta reiniciada. Toca el mapa para volver a marcar pickup y destino.");
              }}
            >
              <Text style={styles.mapResetButtonText}>Limpiar</Text>
            </Pressable>
          </View>

          <Text style={styles.mapHelperText}>
            Toca el mapa para marcar {mapTarget === "pickup" ? "el pickup" : "el destino"}.
          </Text>

          {Platform.OS === "web" ? (
            <View style={styles.mapFallback}>
              <Text style={styles.mapFallbackTitle}>Mapa nativo disponible en Android</Text>
              <Text style={styles.mapFallbackText}>
                En web puedes seguir escribiendo las direcciones manualmente. En Android verás el mapa interactivo para seleccionar pickup y destino tocando la pantalla.
              </Text>
            </View>
          ) : (
            <MapView
              style={styles.mapView}
              initialRegion={mapRegion}
              region={mapRegion}
              onPress={handleMapPress}
            >
              {routePoints.pickup ? (
                <Marker
                  coordinate={{ latitude: routePoints.pickup.lat, longitude: routePoints.pickup.lng }}
                  title="Pickup"
                  description={form.pickup || "Punto de recogida"}
                  pinColor={COLORS.blue}
                />
              ) : null}
              {routePoints.dropoff ? (
                <Marker
                  coordinate={{ latitude: routePoints.dropoff.lat, longitude: routePoints.dropoff.lng }}
                  title="Destino"
                  description={form.dropoff || "Punto de destino"}
                  pinColor={COLORS.blueAlt}
                />
              ) : null}
              {routeData.coordinates.length ? (
                <Polyline
                  coordinates={routeData.coordinates}
                  strokeColor={COLORS.blue}
                  strokeWidth={4}
                />
              ) : null}
            </MapView>
          )}
        </View>

        <OptionBar
          label="Tipo de servicio"
          options={SERVICE_TYPES}
          value={form.serviceType}
          onChange={(value) => setForm((current) => ({
            ...current,
            serviceType: value,
            ...(value === "Reserved" ? {} : { date: "", time: "" })
          }))}
        />

        <OptionBar
          label="Método de pago"
          options={PAYMENT_TYPES}
          value={form.paymentMethod}
          onChange={(value) => setForm((current) => ({ ...current, paymentMethod: value }))}
        />

        <View style={styles.formGrid}>
          <Field
            label="Pickup"
            value={form.pickup}
            onChangeText={(value) => setForm((current) => ({ ...current, pickup: value }))}
            placeholder="15 Katonah Ave, Katonah, NY"
          />
          <Field
            label="Destino"
            value={form.dropoff}
            onChangeText={(value) => setForm((current) => ({ ...current, dropoff: value }))}
            placeholder="Westchester Medical Center"
          />
          {isFutureReservation ? (
            <>
              <Field
                label="Fecha"
                value={form.date}
                onChangeText={(value) => setForm((current) => ({ ...current, date: value }))}
                placeholder="2026-04-30"
              />
              <Field
                label="Hora"
                value={form.time}
                onChangeText={(value) => setForm((current) => ({ ...current, time: value }))}
                placeholder="08:00"
              />
            </>
          ) : null}
          <Field
            label="Paradas extra"
            value={form.stops}
            onChangeText={(value) => setForm((current) => ({ ...current, stops: value }))}
            placeholder="0"
            keyboardType="numeric"
          />
          <Field
            label="Waiting time"
            value={form.waiting}
            onChangeText={(value) => setForm((current) => ({ ...current, waiting: value }))}
            placeholder="0"
            keyboardType="numeric"
          />
          <Field
            label="Notas"
            value={form.notes}
            onChangeText={(value) => setForm((current) => ({ ...current, notes: value }))}
            placeholder="Instrucciones especiales"
            multiline
          />
        </View>

        <View style={styles.actionsRow}>
          <Pressable style={styles.secondaryButton} onPress={refreshEstimateFromAddresses}>
            <Text style={styles.secondaryButtonText}>Calcular ruta</Text>
          </Pressable>
          <Pressable style={styles.primaryButton} onPress={submitBooking} disabled={loading}>
            <Text style={styles.primaryButtonText}>{loading ? "Enviando..." : "Confirmar reserva"}</Text>
          </Pressable>
        </View>
      </SectionCard>

      <SectionCard eyebrow="Estimate" title="Precio dinámico">
        <View style={styles.summaryList}>
          <View style={styles.summaryRow}><Text style={styles.summaryLabel}>Distancia</Text><Text style={styles.summaryValue}>{estimate.routeMiles ? `${estimate.routeMiles} mi` : "Pendiente"}</Text></View>
          <View style={styles.summaryRow}><Text style={styles.summaryLabel}>Costo base</Text><Text style={styles.summaryValue}>{formatCurrency(estimate.base)}</Text></View>
          <View style={styles.summaryRow}><Text style={styles.summaryLabel}>Paradas</Text><Text style={styles.summaryValue}>{formatCurrency(estimate.stops)}</Text></View>
          <View style={styles.summaryRow}><Text style={styles.summaryLabel}>Waiting time</Text><Text style={styles.summaryValue}>{formatCurrency(estimate.waiting)}</Text></View>
          <View style={styles.summaryRow}><Text style={styles.summaryLabel}>Impuestos</Text><Text style={styles.summaryValue}>{formatCurrency(estimate.taxes)}</Text></View>
          <View style={[styles.summaryRow, styles.summaryTotal]}><Text style={styles.summaryTotalLabel}>Total</Text><Text style={styles.summaryTotalValue}>{formatCurrency(estimate.total)}</Text></View>
        </View>
      </SectionCard>

      <SectionCard eyebrow="Estado" title="Seguimiento de la solicitud">
        <Text style={styles.statusMessage}>{status}</Text>
        {bookingCreated ? (
          <View style={styles.timelineCard}>
            <View style={styles.timelineItem}>
              <View style={styles.timelineDot} />
              <View style={styles.timelineCopy}>
                <Text style={styles.timelineTitle}>Reserva confirmada</Text>
                <Text style={styles.timelineMeta}>{bookingCreated.pickup_address || form.pickup}</Text>
              </View>
            </View>
            <View style={styles.timelineItem}>
              <View style={styles.timelineDot} />
              <View style={styles.timelineCopy}>
                <Text style={styles.timelineTitle}>Destino registrado</Text>
                <Text style={styles.timelineMeta}>{bookingCreated.dropoff_address || form.dropoff}</Text>
              </View>
            </View>
            <View style={styles.timelineItem}>
              <View style={styles.timelineDot} />
              <View style={styles.timelineCopy}>
                <Text style={styles.timelineTitle}>Confirmación enviada</Text>
                <Text style={styles.timelineMeta}>SMS y email preparados desde el backend.</Text>
              </View>
            </View>
          </View>
        ) : null}
      </SectionCard>
    </ScrollView>
  );
}

function TripsScreen({ user }) {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [dashboard, setDashboard] = useState(null);

  useEffect(() => {
    let cancelled = false;

    async function load() {
      try {
        const response = await apiFetch(`/api/customers/${user.userId}/dashboard`);

        if (!cancelled) {
          setDashboard(response);
          setError("");
        }
      } catch (loadError) {
        if (!cancelled) {
          setError(loadError.message);
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    }

    load();

    return () => {
      cancelled = true;
    };
  }, [user.userId]);

  if (loading) {
    return <ActivityPanel label="Cargando viajes..." />;
  }

  if (error) {
    return <MessagePanel title="No se pudieron cargar los viajes" body={error} />;
  }

  return (
    <ScrollView contentContainerStyle={styles.contentScroll}>
      <SectionCard eyebrow="Resumen" title="Actividad del cliente">
        <View style={styles.metricGrid}>
          <MetricBox label="Reservas" value={String(dashboard.metrics.totalBookings)} detail="Historial total" />
          <MetricBox label="Activas" value={String(dashboard.metrics.activeBookings)} detail="En curso o confirmadas" />
          <MetricBox label="Futuras" value={String(dashboard.metrics.futureBookings)} detail="Programadas" />
          <MetricBox label="Saldo" value={formatCurrency(dashboard.metrics.outstandingBalance)} detail="Facturas pendientes" />
        </View>
      </SectionCard>

      <SectionCard eyebrow="Mis viajes" title="Reservaciones recientes">
        <View style={styles.stack}>
          {dashboard.bookings.length ? dashboard.bookings.map((booking) => (
            <View key={booking.booking_id} style={styles.dataCard}>
              <View style={styles.dataCardHeader}>
                <View style={styles.dataCardHeaderCopy}>
                  <Text style={styles.eyebrowBlue}>{toTitleCase(booking.service_type)}</Text>
                  <Text style={styles.dataCardTitle}>{booking.pickup_address} → {booking.dropoff_address}</Text>
                </View>
                <Text style={styles.badge}>{toTitleCase(booking.status)}</Text>
              </View>
              <Text style={styles.dataCardMeta}>{formatDateTime(booking.booking_at)}</Text>
              <Text style={styles.dataCardMeta}>{booking.driver_name || "Chofer pendiente"}</Text>
              <Text style={styles.dataCardMeta}>Total estimado: {formatCurrency(booking.estimated_total)}</Text>
            </View>
          )) : <EmptyBox text="Todavía no hay viajes registrados." />}
        </View>
      </SectionCard>

      <SectionCard eyebrow="Mensajería" title="Confirmaciones enviadas">
        <View style={styles.stack}>
          {dashboard.notifications.length ? dashboard.notifications.map((message) => (
            <View key={message.notification_id} style={styles.dataCard}>
              <Text style={styles.eyebrowBlue}>{message.channel.toUpperCase()}</Text>
              <Text style={styles.dataCardTitle}>{toTitleCase(message.template_key)}</Text>
              <Text style={styles.dataCardMeta}>{message.message_body}</Text>
            </View>
          )) : <EmptyBox text="Aún no hay mensajes enviados." />}
        </View>
      </SectionCard>
    </ScrollView>
  );
}

function DriverScreen({ user }) {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [dashboard, setDashboard] = useState(null);

  useEffect(() => {
    let cancelled = false;

    async function load() {
      try {
        const response = await apiFetch(`/api/drivers/${user.userId}/dashboard`);

        if (!cancelled) {
          setDashboard(response);
          setError("");
        }
      } catch (loadError) {
        if (!cancelled) {
          setError(loadError.message);
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    }

    load();

    return () => {
      cancelled = true;
    };
  }, [user.userId]);

  if (loading) {
    return <ActivityPanel label="Cargando portal chofer..." />;
  }

  if (error) {
    return <MessagePanel title="No se pudo cargar el portal chofer" body={error} />;
  }

  return (
    <ScrollView contentContainerStyle={styles.contentScroll}>
      <SectionCard eyebrow="Chofer" title="Resumen operativo">
        <View style={styles.metricGrid}>
          <MetricBox label="Viajes" value={String(dashboard.metrics.totalTrips)} detail="Historial total" />
          <MetricBox label="Activos" value={String(dashboard.metrics.activeTrips)} detail="Pendientes o en progreso" />
          <MetricBox label="Generado" value={formatCurrency(dashboard.metrics.generatedTotal)} detail="Ingresos cargados" />
          <MetricBox label="Balance" value={formatCurrency(dashboard.metrics.latestBalance?.net_due_to_company || 0)} detail="Debe a la compañía" />
        </View>
      </SectionCard>

      <SectionCard eyebrow="Cuenta" title="Datos del conductor">
        <View style={styles.stack}>
          <InfoLine label="Nombre" value={dashboard.account.fullName} />
          <InfoLine label="Email" value={dashboard.account.email} />
          <InfoLine label="Teléfono" value={dashboard.account.phone || "-"} />
          <InfoLine label="Licencia" value={dashboard.account.licenseNumber} />
          <InfoLine
            label="Comisión"
            value={dashboard.account.commissionType === "percentage"
              ? `${dashboard.account.commissionValue}%`
              : formatCurrency(dashboard.account.weeklyFlatFee)}
          />
          <InfoLine
            label="Vehículo"
            value={dashboard.vehicle ? `${dashboard.vehicle.make} ${dashboard.vehicle.model}` : "No asignado"}
          />
        </View>
      </SectionCard>

      <SectionCard eyebrow="Historial" title="Viajes del chofer">
        <View style={styles.stack}>
          {dashboard.trips.length ? dashboard.trips.map((trip) => (
            <View key={trip.trip_id} style={styles.dataCard}>
              <View style={styles.dataCardHeader}>
                <Text style={styles.dataCardTitle}>{trip.pickup_address} → {trip.dropoff_address}</Text>
                <Text style={styles.badge}>{toTitleCase(trip.status)}</Text>
              </View>
              <Text style={styles.dataCardMeta}>{formatDateTime(trip.start_at || trip.pickup_at)}</Text>
              <Text style={styles.dataCardMeta}>Total: {formatCurrency(trip.total_amount)}</Text>
            </View>
          )) : <EmptyBox text="No hay viajes cargados para este chofer." />}
        </View>
      </SectionCard>
    </ScrollView>
  );
}

function ActivityPanel({ label }) {
  return (
    <View style={styles.centerPanel}>
      <ActivityIndicator color={COLORS.blue} />
      <Text style={styles.centerPanelText}>{label}</Text>
    </View>
  );
}

function MessagePanel({ title, body }) {
  return (
    <View style={styles.centerPanel}>
      <Text style={styles.sectionTitle}>{title}</Text>
      <Text style={styles.centerPanelText}>{body}</Text>
    </View>
  );
}

function EmptyBox({ text }) {
  return (
    <View style={styles.emptyBox}>
      <Text style={styles.emptyText}>{text}</Text>
    </View>
  );
}

function InfoLine({ label, value }) {
  return (
    <View style={styles.infoLine}>
      <Text style={styles.infoLineLabel}>{label}</Text>
      <Text style={styles.infoLineValue}>{value}</Text>
    </View>
  );
}

function BottomTabs({ user, activeTab, onChange }) {
  const tabs = user.role === "driver" ? DRIVER_TABS : CUSTOMER_TABS;

  return (
    <View style={styles.bottomTabs}>
      {tabs.map((tab) => {
        const active = activeTab === tab.id;

        return (
          <Pressable
            key={tab.id}
            style={[styles.bottomTab, active && styles.bottomTabActive]}
            onPress={() => onChange(tab.id)}
          >
            <Text style={[styles.bottomTabText, active && styles.bottomTabTextActive]}>
              {tab.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

function MobileApp({ user, onLogout }) {
  const [activeTab, setActiveTab] = useState("book");
  const [menuVisible, setMenuVisible] = useState(false);

  useEffect(() => {
    if (user.role !== "driver" && activeTab === "driver") {
      setActiveTab("book");
    }
  }, [activeTab, user.role]);

  return (
    <SafeAreaView style={styles.screen}>
      <StatusBar barStyle="dark-content" />
      <ExpoStatusBar style="dark" />
      <MenuModal
        visible={menuVisible}
        onClose={() => setMenuVisible(false)}
        user={user}
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        onLogout={onLogout}
      />

      <View style={styles.mobileHeader}>
        <Pressable style={styles.menuButton} onPress={() => setMenuVisible(true)}>
          <Text style={styles.menuButtonText}>Menu</Text>
        </Pressable>
        <View style={styles.mobileHeaderCopy}>
          <Text style={styles.eyebrowBlue}>{user.role === "driver" ? "Portal móvil de chofer" : "App móvil del cliente"}</Text>
          <Text style={styles.mobileHeaderTitle}>{user.fullName}</Text>
        </View>
        <Pressable style={styles.headerActionButton} onPress={onLogout}>
          <Text style={styles.headerActionText}>Salir</Text>
        </Pressable>
      </View>

      <View style={styles.contentArea}>
        {activeTab === "book" ? <BookingScreen user={user} /> : null}
        {activeTab === "trips" ? <TripsScreen user={user} /> : null}
        {activeTab === "driver" && user.role === "driver" ? <DriverScreen user={user} /> : null}
      </View>

      <BottomTabs user={user} activeTab={activeTab} onChange={setActiveTab} />
    </SafeAreaView>
  );
}

export default function App() {
  const [user, setUser] = useState(null);

  return user ? <MobileApp user={user} onLogout={() => setUser(null)} /> : <LoginScreen onLogin={setUser} />;
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: COLORS.bg
  },
  authScroll: {
    flexGrow: 1,
    justifyContent: "center",
    padding: 18
  },
  authCard: {
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: 22,
    gap: 20
  },
  authBrand: {
    gap: 16
  },
  authBrandCopy: {
    gap: 6
  },
  authMark: {
    width: 58,
    height: 58,
    borderWidth: 1,
    borderColor: COLORS.borderStrong,
    backgroundColor: COLORS.blue,
    justifyContent: "center",
    alignItems: "center"
  },
  authMarkText: {
    color: "#fff",
    fontSize: 22,
    fontWeight: "800"
  },
  authTitle: {
    fontSize: 30,
    color: COLORS.ink,
    fontWeight: "800"
  },
  authSubtitle: {
    color: COLORS.muted,
    lineHeight: 21
  },
  segment: {
    flexDirection: "row",
    borderWidth: 1,
    borderColor: COLORS.borderStrong
  },
  segmentButton: {
    flex: 1,
    paddingVertical: 14,
    alignItems: "center",
    backgroundColor: COLORS.surface
  },
  segmentButtonActive: {
    backgroundColor: COLORS.blue
  },
  segmentText: {
    color: COLORS.ink,
    fontWeight: "700"
  },
  segmentTextActive: {
    color: "#fff"
  },
  formBlock: {
    gap: 14
  },
  formGrid: {
    gap: 14
  },
  fieldWrap: {
    gap: 7
  },
  fieldLabel: {
    color: COLORS.ink,
    fontWeight: "700"
  },
  input: {
    borderWidth: 1,
    borderColor: COLORS.borderStrong,
    backgroundColor: COLORS.surface,
    color: COLORS.ink,
    paddingHorizontal: 14,
    paddingVertical: 14
  },
  textarea: {
    minHeight: 92,
    textAlignVertical: "top"
  },
  optionBar: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8
  },
  optionChip: {
    borderWidth: 1,
    borderColor: COLORS.borderStrong,
    backgroundColor: COLORS.surface,
    paddingHorizontal: 12,
    paddingVertical: 10
  },
  optionChipActive: {
    backgroundColor: COLORS.blue,
    borderColor: COLORS.blue
  },
  optionChipText: {
    color: COLORS.ink,
    fontWeight: "700"
  },
  optionChipTextActive: {
    color: "#fff"
  },
  primaryButton: {
    backgroundColor: COLORS.blue,
    borderWidth: 1,
    borderColor: COLORS.blue,
    paddingVertical: 14,
    alignItems: "center"
  },
  primaryButtonText: {
    color: "#fff",
    fontWeight: "800"
  },
  secondaryButton: {
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.borderStrong,
    paddingVertical: 14,
    paddingHorizontal: 16,
    alignItems: "center"
  },
  secondaryButtonText: {
    color: COLORS.ink,
    fontWeight: "700"
  },
  errorText: {
    color: COLORS.danger,
    lineHeight: 20
  },
  helpText: {
    color: COLORS.muted,
    lineHeight: 20
  },
  mobileHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 16,
    paddingVertical: 14,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
    backgroundColor: COLORS.surface
  },
  mobileHeaderCopy: {
    flex: 1,
    paddingHorizontal: 12,
    gap: 4
  },
  mobileHeaderTitle: {
    color: COLORS.ink,
    fontSize: 16,
    fontWeight: "800"
  },
  menuButton: {
    borderWidth: 1,
    borderColor: COLORS.borderStrong,
    backgroundColor: COLORS.surface,
    paddingHorizontal: 14,
    paddingVertical: 10
  },
  menuButtonText: {
    color: COLORS.ink,
    fontWeight: "700"
  },
  headerActionButton: {
    borderWidth: 1,
    borderColor: COLORS.borderStrong,
    backgroundColor: COLORS.surfaceAlt,
    paddingHorizontal: 14,
    paddingVertical: 10
  },
  headerActionText: {
    color: COLORS.ink,
    fontWeight: "700"
  },
  contentArea: {
    flex: 1
  },
  contentScroll: {
    padding: 16,
    gap: 16
  },
  sectionCard: {
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: 18,
    gap: 16
  },
  sectionHeader: {
    gap: 4
  },
  eyebrowBlue: {
    color: COLORS.blueAlt,
    fontSize: 12,
    letterSpacing: 1,
    textTransform: "uppercase",
    fontWeight: "700"
  },
  sectionTitle: {
    fontSize: 20,
    color: COLORS.ink,
    fontWeight: "800"
  },
  metricGrid: {
    gap: 12
  },
  metricBox: {
    padding: 16,
    backgroundColor: COLORS.surfaceAlt,
    borderWidth: 1,
    borderColor: COLORS.border
  },
  metricLabel: {
    color: COLORS.blueAlt,
    fontWeight: "700",
    textTransform: "uppercase",
    fontSize: 12,
    letterSpacing: 1
  },
  metricValue: {
    color: COLORS.ink,
    fontSize: 24,
    fontWeight: "800",
    marginTop: 8
  },
  metricDetail: {
    color: COLORS.muted,
    marginTop: 6
  },
  mapCard: {
    gap: 12
  },
  mapToolbar: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8
  },
  mapTargetButton: {
    borderWidth: 1,
    borderColor: COLORS.borderStrong,
    backgroundColor: COLORS.surface,
    paddingHorizontal: 12,
    paddingVertical: 10
  },
  mapTargetButtonActive: {
    backgroundColor: COLORS.blue,
    borderColor: COLORS.blue
  },
  mapTargetButtonText: {
    color: COLORS.ink,
    fontWeight: "700"
  },
  mapTargetButtonTextActive: {
    color: "#fff"
  },
  mapResetButton: {
    borderWidth: 1,
    borderColor: COLORS.borderStrong,
    backgroundColor: COLORS.surfaceAlt,
    paddingHorizontal: 12,
    paddingVertical: 10
  },
  mapResetButtonText: {
    color: COLORS.ink,
    fontWeight: "700"
  },
  mapHelperText: {
    color: COLORS.muted,
    lineHeight: 20
  },
  mapView: {
    height: 280,
    borderWidth: 1,
    borderColor: COLORS.borderStrong
  },
  mapFallback: {
    padding: 18,
    borderWidth: 1,
    borderColor: COLORS.borderStrong,
    backgroundColor: COLORS.surfaceAlt,
    gap: 8
  },
  mapFallbackTitle: {
    color: COLORS.ink,
    fontWeight: "800"
  },
  mapFallbackText: {
    color: COLORS.muted,
    lineHeight: 20
  },
  accountBanner: {
    padding: 16,
    backgroundColor: COLORS.blue,
    borderWidth: 1,
    borderColor: COLORS.blue
  },
  accountBannerEyebrow: {
    color: "rgba(255,255,255,0.72)",
    textTransform: "uppercase",
    letterSpacing: 1,
    fontSize: 12,
    fontWeight: "700"
  },
  accountBannerName: {
    color: "#fff",
    fontSize: 20,
    fontWeight: "800",
    marginTop: 8
  },
  accountBannerMeta: {
    color: "#fff",
    marginTop: 6
  },
  actionsRow: {
    gap: 12
  },
  summaryList: {
    gap: 10
  },
  summaryRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    gap: 12,
    paddingBottom: 10,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border
  },
  summaryLabel: {
    color: COLORS.muted
  },
  summaryValue: {
    color: COLORS.ink,
    fontWeight: "700"
  },
  summaryTotal: {
    borderBottomWidth: 0,
    paddingTop: 6
  },
  summaryTotalLabel: {
    color: COLORS.ink,
    fontWeight: "800"
  },
  summaryTotalValue: {
    color: COLORS.blue,
    fontWeight: "800",
    fontSize: 20
  },
  statusMessage: {
    color: COLORS.ink,
    lineHeight: 22
  },
  timelineCard: {
    marginTop: 10,
    paddingTop: 6,
    gap: 14
  },
  timelineItem: {
    flexDirection: "row",
    gap: 12,
    alignItems: "flex-start"
  },
  timelineDot: {
    width: 12,
    height: 12,
    marginTop: 5,
    backgroundColor: COLORS.blue
  },
  timelineCopy: {
    flex: 1,
    gap: 4
  },
  timelineTitle: {
    color: COLORS.ink,
    fontWeight: "800"
  },
  timelineMeta: {
    color: COLORS.muted,
    lineHeight: 20
  },
  stack: {
    gap: 12
  },
  dataCard: {
    padding: 16,
    backgroundColor: COLORS.surfaceAlt,
    borderWidth: 1,
    borderColor: COLORS.border,
    gap: 8
  },
  dataCardHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    gap: 12
  },
  dataCardHeaderCopy: {
    flex: 1,
    gap: 4
  },
  dataCardTitle: {
    color: COLORS.ink,
    fontSize: 16,
    fontWeight: "800",
    flex: 1
  },
  dataCardMeta: {
    color: COLORS.muted,
    lineHeight: 20
  },
  badge: {
    alignSelf: "flex-start",
    backgroundColor: COLORS.blueSoft,
    color: COLORS.blue,
    borderWidth: 1,
    borderColor: COLORS.borderStrong,
    paddingHorizontal: 10,
    paddingVertical: 6,
    fontWeight: "700"
  },
  centerPanel: {
    flex: 1,
    justifyContent: "center",
    alignItems: "center",
    padding: 24,
    gap: 12
  },
  centerPanelText: {
    color: COLORS.muted,
    textAlign: "center",
    lineHeight: 20
  },
  emptyBox: {
    padding: 18,
    backgroundColor: COLORS.surfaceAlt,
    borderWidth: 1,
    borderStyle: "dashed",
    borderColor: COLORS.borderStrong
  },
  emptyText: {
    color: COLORS.muted
  },
  infoLine: {
    paddingBottom: 10,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
    gap: 4
  },
  infoLineLabel: {
    color: COLORS.muted,
    fontSize: 12,
    textTransform: "uppercase",
    letterSpacing: 1
  },
  infoLineValue: {
    color: COLORS.ink,
    fontWeight: "700"
  },
  menuOverlay: {
    flex: 1,
    backgroundColor: "rgba(15,39,68,0.35)"
  },
  menuPanel: {
    position: "absolute",
    top: 0,
    left: 0,
    bottom: 0,
    width: 300,
    backgroundColor: COLORS.blue,
    paddingTop: 56,
    paddingHorizontal: 20,
    gap: 22
  },
  menuBrand: {
    flexDirection: "row",
    alignItems: "center",
    gap: 14
  },
  menuMark: {
    width: 56,
    height: 56,
    backgroundColor: "#fff",
    alignItems: "center",
    justifyContent: "center"
  },
  menuMarkText: {
    color: COLORS.blue,
    fontWeight: "800",
    fontSize: 22
  },
  menuEyebrow: {
    color: "rgba(255,255,255,0.72)",
    textTransform: "uppercase",
    letterSpacing: 1,
    fontSize: 12,
    fontWeight: "700"
  },
  menuTitle: {
    color: "#fff",
    fontWeight: "800",
    fontSize: 28
  },
  menuUser: {
    padding: 16,
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.14)",
    backgroundColor: "rgba(255,255,255,0.06)",
    gap: 6
  },
  menuUserName: {
    color: "#fff",
    fontWeight: "800",
    fontSize: 18
  },
  menuUserMeta: {
    color: "#fff"
  },
  menuLinks: {
    gap: 10
  },
  menuLink: {
    paddingVertical: 14,
    paddingHorizontal: 14,
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.1)",
    backgroundColor: "rgba(255,255,255,0.04)"
  },
  menuLinkActive: {
    backgroundColor: "rgba(255,255,255,0.14)",
    borderColor: "rgba(255,255,255,0.22)"
  },
  menuLinkText: {
    color: "#fff",
    fontWeight: "700"
  },
  menuLinkTextActive: {
    color: "#fff"
  },
  menuLogoutButton: {
    marginTop: "auto",
    marginBottom: 26,
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.24)",
    paddingVertical: 14,
    alignItems: "center"
  },
  menuLogoutButtonText: {
    color: "#fff",
    fontWeight: "800"
  },
  bottomTabs: {
    flexDirection: "row",
    borderTopWidth: 1,
    borderTopColor: COLORS.border,
    backgroundColor: COLORS.surface
  },
  bottomTab: {
    flex: 1,
    paddingVertical: 14,
    alignItems: "center",
    borderRightWidth: 1,
    borderRightColor: COLORS.border
  },
  bottomTabActive: {
    backgroundColor: COLORS.blue
  },
  bottomTabText: {
    color: COLORS.ink,
    fontWeight: "700"
  },
  bottomTabTextActive: {
    color: "#fff"
  }
});
