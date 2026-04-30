INSERT INTO roles (role_name, description)
VALUES
    ('customer', 'Cliente de la aplicacion web'),
    ('driver', 'Chofer con portal individual'),
    ('dispatcher', 'Operacion interna y despachos'),
    ('admin', 'Administracion del ERP')
ON CONFLICT (role_name) DO NOTHING;

WITH selected_roles AS (
    SELECT role_id, role_name
    FROM roles
    WHERE role_name IN ('customer', 'driver')
),
inserted_users AS (
    INSERT INTO users (role_id, email, password_hash, full_name, phone)
    SELECT role_id,
           CASE role_name
               WHEN 'customer' THEN 'cliente@katonahdemo.com'
               WHEN 'driver' THEN 'luis@katonahdemo.com'
           END,
           'demo-password-hash',
           CASE role_name
               WHEN 'customer' THEN 'Angela Rivera'
               WHEN 'driver' THEN 'Luis Moreno'
           END,
           CASE role_name
               WHEN 'customer' THEN '(914) 555-0191'
               WHEN 'driver' THEN '(914) 555-0112'
           END
    FROM selected_roles
    ON CONFLICT (email) DO NOTHING
    RETURNING user_id, role_id, email, full_name, phone
)
SELECT 1;

INSERT INTO customers (
    user_id,
    customer_type,
    billing_email,
    address_line_1,
    city,
    state_code,
    postal_code,
    notes
)
SELECT
    user_id,
    'medical',
    email,
    '15 Katonah Ave',
    'Katonah',
    'NY',
    '10536',
    'Cliente demo de la app'
FROM users
WHERE email = 'cliente@katonahdemo.com'
ON CONFLICT DO NOTHING;

INSERT INTO drivers (
    user_id,
    license_number,
    commission_type,
    commission_value,
    hire_date,
    emergency_contact_name,
    emergency_contact_phone
)
SELECT
    user_id,
    'DVR-1001',
    'percentage',
    30.00,
    DATE '2025-01-08',
    'Maria Moreno',
    '(914) 555-0881'
FROM users
WHERE email = 'luis@katonahdemo.com'
ON CONFLICT (license_number) DO NOTHING;

INSERT INTO vehicles (
    assigned_driver_id,
    plate_number,
    make,
    model,
    vehicle_year,
    color,
    wheelchair_accessible
)
SELECT
    d.driver_id,
    'KTX-4821',
    'Toyota',
    'Sienna',
    2023,
    'Silver',
    TRUE
FROM drivers d
JOIN users u ON u.user_id = d.user_id
WHERE u.email = 'luis@katonahdemo.com'
ON CONFLICT (plate_number) DO NOTHING;

INSERT INTO payment_terms (term_name, billing_cycle, due_days, description)
VALUES
    ('Immediate Card', 'immediate', 0, 'Pago inmediato con tarjeta'),
    ('Monthly Check', 'monthly', 30, 'Pago mensual mediante cheque'),
    ('Weekly Medical', 'weekly', 7, 'Programa medico recurrente'),
    ('Recurring Contract', 'recurring', 7, 'Cuenta corporativa recurrente')
ON CONFLICT (term_name) DO NOTHING;

INSERT INTO customer_payment_terms (customer_id, term_id, is_default)
SELECT c.customer_id, pt.term_id, TRUE
FROM customers c
JOIN users u ON u.user_id = c.user_id
JOIN payment_terms pt ON pt.term_name = 'Recurring Contract'
WHERE u.email = 'cliente@katonahdemo.com'
ON CONFLICT DO NOTHING;

WITH booking_seed AS (
    INSERT INTO bookings (
        customer_id,
        requested_by_user_id,
        assigned_driver_id,
        pickup_address,
        dropoff_address,
        service_type,
        booking_kind,
        booking_at,
        status,
        payment_method,
        stop_count,
        waiting_minutes,
        notes,
        estimated_total,
        confirmed_at
    )
    SELECT
        c.customer_id,
        u.user_id,
        d.driver_id,
        '15 Katonah Ave, Katonah, NY',
        'Westchester Medical Center',
        'reserved',
        'future',
        TIMESTAMPTZ '2026-04-17 08:00:00-04',
        'confirmed',
        'contract',
        1,
        5,
        'Paciente con cita medica',
        78.25,
        NOW()
    FROM customers c
    JOIN users u ON u.user_id = c.user_id
    JOIN drivers d ON TRUE
    JOIN users du ON du.user_id = d.user_id
    WHERE u.email = 'cliente@katonahdemo.com'
      AND du.email = 'luis@katonahdemo.com'
      AND NOT EXISTS (
          SELECT 1
          FROM bookings existing
          WHERE existing.customer_id = c.customer_id
            AND existing.pickup_address = '15 Katonah Ave, Katonah, NY'
            AND existing.dropoff_address = 'Westchester Medical Center'
            AND existing.booking_at = TIMESTAMPTZ '2026-04-17 08:00:00-04'
      )
    RETURNING booking_id, customer_id, assigned_driver_id
)
INSERT INTO trips (
    booking_id,
    customer_id,
    driver_id,
    vehicle_id,
    service_type,
    status,
    pickup_address,
    dropoff_address,
    start_at,
    pickup_at,
    total_amount,
    payment_method,
    notes
)
SELECT
    b.booking_id,
    b.customer_id,
    b.assigned_driver_id,
    v.vehicle_id,
    'reserved',
    'scheduled',
    '15 Katonah Ave, Katonah, NY',
    'Westchester Medical Center',
    TIMESTAMPTZ '2026-04-17 08:00:00-04',
    NULL,
    78.25,
    'contract',
    'Trip demo generado desde reserva futura'
FROM booking_seed b
LEFT JOIN vehicles v ON v.assigned_driver_id = b.assigned_driver_id;

INSERT INTO trip_details (
    trip_id,
    base_fare,
    tolls,
    tip,
    stops_total,
    taxes,
    waiting_time_total,
    misc_charges,
    total_detail_amount
)
SELECT
    t.trip_id,
    52.00,
    8.50,
    0.00,
    8.00,
    5.75,
    4.00,
    0.00,
    78.25
FROM trips t
WHERE t.notes = 'Trip demo generado desde reserva futura'
ON CONFLICT (trip_id) DO NOTHING;

INSERT INTO driver_expenses (
    driver_id,
    trip_id,
    expense_type,
    description,
    amount,
    expense_date
)
SELECT
    t.driver_id,
    t.trip_id,
    'gas',
    'Carga de gasolina asociada a salida demo',
    18.00,
    NOW()
FROM trips t
WHERE t.notes = 'Trip demo generado desde reserva futura'
  AND NOT EXISTS (
      SELECT 1
      FROM driver_expenses existing
      WHERE existing.trip_id = t.trip_id
        AND existing.expense_type = 'gas'
  );

INSERT INTO driver_balances (
    driver_id,
    period_start,
    period_end,
    period_type,
    gross_total,
    commission_due,
    expense_total,
    net_due_to_company
)
SELECT
    d.driver_id,
    DATE '2026-04-14',
    DATE '2026-04-20',
    'weekly',
    2460.00,
    738.00,
    225.00,
    513.00
FROM drivers d
JOIN users u ON u.user_id = d.user_id
WHERE u.email = 'luis@katonahdemo.com'
ON CONFLICT (driver_id, period_start, period_end, period_type) DO NOTHING;

INSERT INTO invoices (
    customer_id,
    trip_id,
    booking_id,
    invoice_number,
    invoice_date,
    due_date,
    subtotal,
    taxes,
    total_amount,
    status,
    sent_at
)
SELECT
    t.customer_id,
    t.trip_id,
    t.booking_id,
    'INV-24031',
    NOW(),
    NOW() + INTERVAL '7 days',
    72.50,
    5.75,
    78.25,
    'sent',
    NOW()
FROM trips t
WHERE t.notes = 'Trip demo generado desde reserva futura'
ON CONFLICT (invoice_number) DO NOTHING;

INSERT INTO notifications (
    booking_id,
    trip_id,
    customer_id,
    channel,
    template_key,
    message_body,
    status,
    sent_at
)
SELECT
    b.booking_id,
    t.trip_id,
    b.customer_id,
    'sms',
    'booking_confirmed',
    'Su reservacion ha sido confirmada para 2026-04-17 08:00 AM. Katonah Taxi.',
    'sent',
    NOW()
FROM bookings b
LEFT JOIN trips t ON t.booking_id = b.booking_id
WHERE b.notes = 'Paciente con cita medica'
  AND NOT EXISTS (
      SELECT 1
      FROM notifications existing
      WHERE existing.booking_id = b.booking_id
        AND existing.template_key = 'booking_confirmed'
        AND existing.channel = 'sms'
  );
