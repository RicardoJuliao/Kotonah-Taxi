const express = require("express");
const path = require("path");
const cors = require("cors");
const dotenv = require("dotenv");
const db = require("./db");

dotenv.config();

const app = express();
const PORT = process.env.PORT || 3000;

app.use(cors());
app.use(express.json());
app.use(express.static(path.resolve(__dirname, "..")));

function mapUserRow(row) {
  return {
    userId: row.user_id,
    role: row.role_name,
    email: row.email,
    fullName: row.full_name,
    phone: row.phone
  };
}

function getCustomerBookingMetrics(bookings, notifications, invoices) {
  const activeStatuses = new Set(["pending", "confirmed", "assigned", "arrived"]);
  const activeBooking = bookings.find((booking) => activeStatuses.has(booking.status)) || null;
  const futureCount = bookings.filter((booking) => booking.booking_kind === "future").length;
  const completedCount = bookings.filter((booking) => booking.status === "completed").length;
  const pendingInvoices = invoices.filter((invoice) => ["sent", "partial", "overdue"].includes(invoice.status));
  const outstandingBalance = pendingInvoices.reduce((sum, invoice) => sum + Number(invoice.total_amount || 0), 0);

  return {
    totalBookings: bookings.length,
    activeBookings: activeStatuses.has(activeBooking?.status) ? 1 : 0,
    futureBookings: futureCount,
    completedTrips: completedCount,
    notificationsSent: notifications.length,
    invoicesPending: pendingInvoices.length,
    outstandingBalance: Number(outstandingBalance.toFixed(2))
  };
}

function getDriverMetrics(trips, balances, expenses) {
  const latestBalance = balances[0] || null;
  const completedTrips = trips.filter((trip) => trip.status === "completed").length;
  const activeTrips = trips.filter((trip) => ["scheduled", "en_route", "arrived", "in_progress"].includes(trip.status)).length;
  const generatedTotal = trips.reduce((sum, trip) => sum + Number(trip.total_amount || 0), 0);
  const expenseTotal = expenses.reduce((sum, expense) => sum + Number(expense.amount || 0), 0);

  return {
    totalTrips: trips.length,
    activeTrips,
    completedTrips,
    generatedTotal: Number(generatedTotal.toFixed(2)),
    expenseTotal: Number(expenseTotal.toFixed(2)),
    latestBalance
  };
}

app.get("/api/health", async (_req, res) => {
  try {
    await db.query("SELECT 1");
    res.json({ ok: true });
  } catch (error) {
    res.status(500).json({ ok: false, error: "Database connection failed." });
  }
});

app.post("/api/auth/login", async (req, res) => {
  const { email, password } = req.body;

  if (!email || !password) {
    return res.status(400).json({ error: "Email y contraseña son requeridos." });
  }

  try {
    const result = await db.query(
      `SELECT u.user_id, u.email, u.password_hash, u.full_name, u.phone, r.role_name
       FROM users u
       JOIN roles r ON r.role_id = u.role_id
       WHERE LOWER(u.email) = LOWER($1)
         AND u.is_active = TRUE`,
      [email]
    );

    const user = result.rows[0];
    if (!user || user.password_hash !== password) {
      return res.status(401).json({ error: "Credenciales inválidas." });
    }

    await db.query(
      `UPDATE users
       SET last_login_at = NOW(), updated_at = NOW()
       WHERE user_id = $1`,
      [user.user_id]
    );

    return res.json({ user: mapUserRow(user) });
  } catch (error) {
    return res.status(500).json({ error: "No se pudo iniciar sesión." });
  }
});

app.post("/api/auth/register", async (req, res) => {
  const { fullName, phone, email, password, role } = req.body;

  if (!fullName || !email || !password || !role) {
    return res.status(400).json({ error: "Faltan campos obligatorios." });
  }

  const normalizedRole = String(role).toLowerCase();
  const client = await db.getClient();

  try {
    await client.query("BEGIN");

    const roleResult = await client.query(
      "SELECT role_id, role_name FROM roles WHERE role_name = $1",
      [normalizedRole]
    );

    const selectedRole = roleResult.rows[0];
    if (!selectedRole) {
      await client.query("ROLLBACK");
      return res.status(400).json({ error: "Rol inválido." });
    }

    const userInsert = await client.query(
      `INSERT INTO users (role_id, email, password_hash, full_name, phone)
       VALUES ($1, LOWER($2), $3, $4, $5)
       RETURNING user_id, email, full_name, phone`,
      [selectedRole.role_id, email, password, fullName, phone || null]
    );

    const user = userInsert.rows[0];

    if (normalizedRole === "customer") {
      await client.query(
        `INSERT INTO customers (
          user_id, customer_type, billing_email, city, state_code, notes
        ) VALUES ($1, 'individual', $2, 'Katonah', 'NY', 'Cliente creado desde la web')`,
        [user.user_id, user.email]
      );
    }

    if (normalizedRole === "driver") {
      const licenseNumber = `DRV-${Date.now()}`;
      await client.query(
        `INSERT INTO drivers (
          user_id, license_number, commission_type, commission_value, hire_date
        ) VALUES ($1, $2, 'percentage', 30.00, CURRENT_DATE)`,
        [user.user_id, licenseNumber]
      );
    }

    await client.query("COMMIT");

    return res.status(201).json({
      user: {
        userId: user.user_id,
        role: normalizedRole,
        email: user.email,
        fullName: user.full_name,
        phone: user.phone
      }
    });
  } catch (error) {
    await client.query("ROLLBACK");
    if (error.code === "23505") {
      return res.status(409).json({ error: "Ese email ya está registrado." });
    }
    return res.status(500).json({ error: "No se pudo crear la cuenta." });
  } finally {
    client.release();
  }
});

app.get("/api/customers/:userId/dashboard", async (req, res) => {
  const { userId } = req.params;

  try {
    const customerResult = await db.query(
      `SELECT c.customer_id, c.customer_type, c.company_name, c.billing_email, c.notes,
              u.user_id, u.full_name, u.email, u.phone
       FROM customers c
       JOIN users u ON u.user_id = c.user_id
       WHERE u.user_id = $1`,
      [userId]
    );

    const customer = customerResult.rows[0];
    if (!customer) {
      return res.status(404).json({ error: "Cliente no encontrado." });
    }

    const bookingsResult = await db.query(
      `SELECT b.booking_id, b.service_type, b.booking_kind, b.booking_at, b.pickup_address, b.dropoff_address,
              b.status, b.payment_method, b.stop_count, b.waiting_minutes, b.notes, b.estimated_total,
              d.driver_id, u.full_name AS driver_name, v.make, v.model, v.plate_number,
              t.trip_id, t.status AS trip_status, t.start_at, t.pickup_at, t.completed_at, t.total_amount
       FROM bookings b
       LEFT JOIN drivers d ON d.driver_id = b.assigned_driver_id
       LEFT JOIN users u ON u.user_id = d.user_id
       LEFT JOIN vehicles v ON v.assigned_driver_id = d.driver_id AND v.is_active = TRUE
       LEFT JOIN trips t ON t.booking_id = b.booking_id
       WHERE b.customer_id = $1
       ORDER BY b.booking_at DESC`,
      [customer.customer_id]
    );

    const notificationsResult = await db.query(
      `SELECT notification_id, channel, template_key, message_body, status, sent_at, created_at
       FROM notifications
       WHERE customer_id = $1
       ORDER BY created_at DESC
       LIMIT 12`,
      [customer.customer_id]
    );

    const invoicesResult = await db.query(
      `SELECT invoice_id, invoice_number, invoice_date, due_date, total_amount, status
       FROM invoices
       WHERE customer_id = $1
       ORDER BY invoice_date DESC`,
      [customer.customer_id]
    );

    const bookings = bookingsResult.rows;
    const notifications = notificationsResult.rows;
    const invoices = invoicesResult.rows;
    const metrics = getCustomerBookingMetrics(bookings, notifications, invoices);

    res.json({
      account: {
        userId: customer.user_id,
        fullName: customer.full_name,
        email: customer.email,
        phone: customer.phone,
        customerType: customer.customer_type,
        companyName: customer.company_name,
        billingEmail: customer.billing_email,
        notes: customer.notes
      },
      bookings,
      notifications,
      invoices,
      activeBooking: bookings.find((booking) => ["pending", "confirmed", "assigned", "arrived"].includes(booking.status)) || null,
      metrics
    });
  } catch (error) {
    res.status(500).json({ error: "No se pudo cargar el dashboard del cliente." });
  }
});

app.post("/api/bookings", async (req, res) => {
  const {
    userId,
    serviceType,
    paymentMethod,
    pickup,
    dropoff,
    pickupLat,
    pickupLng,
    dropoffLat,
    dropoffLng,
    date,
    time,
    stops,
    waiting,
    notes,
    estimatedTotal
  } = req.body;

  if (!userId || !serviceType || !paymentMethod || !pickup || !dropoff) {
    return res.status(400).json({ error: "Faltan datos para crear la reserva." });
  }

  try {
    const customerResult = await db.query(
      `SELECT customer_id
       FROM customers
       WHERE user_id = $1`,
      [userId]
    );

    const customer = customerResult.rows[0];
    if (!customer) {
      return res.status(404).json({ error: "Cliente no encontrado." });
    }

    const normalizedServiceType = String(serviceType).toLowerCase();
    const isFuture = normalizedServiceType === "reserved";
    const bookingAt = isFuture && date && time
      ? new Date(`${date}T${time}:00`).toISOString()
      : new Date().toISOString();

    const bookingInsert = await db.query(
      `INSERT INTO bookings (
        customer_id, requested_by_user_id, pickup_address, dropoff_address, pickup_latitude,
        pickup_longitude, dropoff_latitude, dropoff_longitude, service_type, booking_kind,
        booking_at, status, payment_method, stop_count, waiting_minutes, notes, estimated_total,
        confirmed_at
      ) VALUES (
        $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, 'confirmed', $12, $13, $14, $15, $16, NOW()
      )
      RETURNING booking_id, service_type, booking_kind, booking_at, pickup_address, dropoff_address,
                status, payment_method, stop_count, waiting_minutes, notes, estimated_total`,
      [
        customer.customer_id,
        userId,
        pickup,
        dropoff,
        pickupLat || null,
        pickupLng || null,
        dropoffLat || null,
        dropoffLng || null,
        normalizedServiceType,
        isFuture ? "future" : "on_demand",
        bookingAt,
        String(paymentMethod).toLowerCase(),
        Number(stops || 0),
        Number(waiting || 0),
        notes || null,
        Number(estimatedTotal || 0)
      ]
    );

    const booking = bookingInsert.rows[0];
    const formattedDate = new Date(booking.booking_at).toLocaleString("en-US", {
      month: "2-digit",
      day: "2-digit",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit"
    });

    await db.query(
      `INSERT INTO notifications (
        booking_id, customer_id, user_id, channel, template_key, message_body, status, sent_at
      ) VALUES
      ($1, $2, $3, 'sms', 'booking_confirmed', $4, 'sent', NOW()),
      ($1, $2, $3, 'email', 'booking_confirmed', $5, 'sent', NOW())`,
      [
        booking.booking_id,
        customer.customer_id,
        userId,
        `Su reservación ha sido confirmada para ${formattedDate}. Katonah Taxi. Tel: (914) XXX-XXXX. Email: dispatch@katonahtaxi.com`,
        `Reservación confirmada. Katonah Taxi. Fecha: ${formattedDate}. Tel: (914) XXX-XXXX. Email: dispatch@katonahtaxi.com`
      ]
    );

    res.status(201).json({
      booking,
      notificationPreview: {
        sms: `Su reservación ha sido confirmada para ${formattedDate}. Katonah Taxi.`,
        email: `Reservación confirmada para ${formattedDate}.`
      }
    });
  } catch (error) {
    res.status(500).json({ error: "No se pudo crear la reserva." });
  }
});

app.get("/api/drivers/:userId/dashboard", async (req, res) => {
  const { userId } = req.params;

  try {
    const driverResult = await db.query(
      `SELECT d.driver_id, d.license_number, d.commission_type, d.commission_value, d.weekly_flat_fee,
              d.hire_date, u.full_name, u.email, u.phone
       FROM drivers d
       JOIN users u ON u.user_id = d.user_id
       WHERE u.user_id = $1`,
      [userId]
    );

    const driver = driverResult.rows[0];
    if (!driver) {
      return res.status(404).json({ error: "Chofer no encontrado." });
    }

    const tripsResult = await db.query(
      `SELECT t.trip_id, t.booking_id, t.service_type, t.status, t.start_at, t.pickup_at, t.completed_at,
              t.pickup_address, t.dropoff_address, t.total_amount, t.payment_method, t.notes,
              c.customer_type, u.full_name AS customer_name
       FROM trips t
       JOIN customers c ON c.customer_id = t.customer_id
       LEFT JOIN users u ON u.user_id = c.user_id
       WHERE t.driver_id = $1
       ORDER BY t.start_at DESC NULLS LAST, t.created_at DESC`,
      [driver.driver_id]
    );

    const balancesResult = await db.query(
      `SELECT period_start, period_end, period_type, gross_total, commission_due, expense_total, net_due_to_company, settled_at
       FROM driver_balances
       WHERE driver_id = $1
       ORDER BY period_end DESC`,
      [driver.driver_id]
    );

    const tripDetailResult = await db.query(
      `SELECT td.base_fare, td.tolls, td.tip, td.stops_total, td.taxes, td.waiting_time_total,
              td.misc_charges, td.total_detail_amount, t.start_at, t.pickup_at, t.completed_at,
              t.pickup_address, t.dropoff_address, t.status
       FROM trip_details td
       JOIN trips t ON t.trip_id = td.trip_id
       WHERE t.driver_id = $1
       ORDER BY t.start_at DESC NULLS LAST, t.created_at DESC
       LIMIT 1`,
      [driver.driver_id]
    );

    const expensesResult = await db.query(
      `SELECT expense_id, expense_type, description, amount, expense_date
       FROM driver_expenses
       WHERE driver_id = $1
       ORDER BY expense_date DESC, created_at DESC
       LIMIT 12`,
      [driver.driver_id]
    );

    const vehicleResult = await db.query(
      `SELECT plate_number, make, model, vehicle_year, color, wheelchair_accessible
       FROM vehicles
       WHERE assigned_driver_id = $1
         AND is_active = TRUE
       ORDER BY created_at DESC
       LIMIT 1`,
      [driver.driver_id]
    );

    const trips = tripsResult.rows;
    const balances = balancesResult.rows;
    const expenses = expensesResult.rows;
    const metrics = getDriverMetrics(trips, balances, expenses);

    res.json({
      account: {
        userId,
        fullName: driver.full_name,
        email: driver.email,
        phone: driver.phone,
        licenseNumber: driver.license_number,
        commissionType: driver.commission_type,
        commissionValue: driver.commission_value,
        weeklyFlatFee: driver.weekly_flat_fee,
        hireDate: driver.hire_date
      },
      vehicle: vehicleResult.rows[0] || null,
      trips,
      balances,
      expenses,
      latestTripDetail: tripDetailResult.rows[0] || null,
      activeTrip: trips.find((trip) => ["scheduled", "en_route", "arrived", "in_progress"].includes(trip.status)) || null,
      metrics
    });
  } catch (error) {
    res.status(500).json({ error: "No se pudo cargar el dashboard del chofer." });
  }
});

app.get(["/", "/index.html"], (_req, res) => {
  res.sendFile(path.resolve(__dirname, "..", "index.html"));
});

app.listen(PORT, () => {
  console.log(`Katonah Taxi app running on http://localhost:${PORT}`);
});
