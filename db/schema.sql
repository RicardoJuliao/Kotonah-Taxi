CREATE EXTENSION IF NOT EXISTS "pgcrypto";

CREATE TABLE roles (
    role_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    role_name VARCHAR(50) NOT NULL UNIQUE,
    description TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE users (
    user_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    role_id UUID NOT NULL REFERENCES roles(role_id),
    email VARCHAR(255) NOT NULL UNIQUE,
    password_hash TEXT NOT NULL,
    full_name VARCHAR(150) NOT NULL,
    phone VARCHAR(30),
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    last_login_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE customers (
    customer_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID UNIQUE REFERENCES users(user_id) ON DELETE SET NULL,
    customer_type VARCHAR(30) NOT NULL DEFAULT 'individual',
    company_name VARCHAR(150),
    billing_email VARCHAR(255),
    address_line_1 VARCHAR(255),
    address_line_2 VARCHAR(255),
    city VARCHAR(100),
    state_code VARCHAR(20),
    postal_code VARCHAR(20),
    notes TEXT,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT customers_type_check CHECK (
        customer_type IN ('individual', 'company', 'government', 'medical')
    )
);

CREATE TABLE drivers (
    driver_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL UNIQUE REFERENCES users(user_id) ON DELETE CASCADE,
    license_number VARCHAR(100) NOT NULL UNIQUE,
    commission_type VARCHAR(30) NOT NULL,
    commission_value NUMERIC(10,2) NOT NULL DEFAULT 0,
    weekly_flat_fee NUMERIC(10,2) NOT NULL DEFAULT 0,
    hire_date DATE,
    emergency_contact_name VARCHAR(150),
    emergency_contact_phone VARCHAR(30),
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT drivers_commission_type_check CHECK (
        commission_type IN ('percentage', 'flat_weekly')
    )
);

CREATE TABLE vehicles (
    vehicle_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    assigned_driver_id UUID REFERENCES drivers(driver_id) ON DELETE SET NULL,
    plate_number VARCHAR(30) NOT NULL UNIQUE,
    make VARCHAR(80) NOT NULL,
    model VARCHAR(80) NOT NULL,
    vehicle_year INTEGER,
    color VARCHAR(50),
    vin VARCHAR(50),
    wheelchair_accessible BOOLEAN NOT NULL DEFAULT FALSE,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE vehicle_maintenance (
    maintenance_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    vehicle_id UUID NOT NULL REFERENCES vehicles(vehicle_id) ON DELETE CASCADE,
    maintenance_type VARCHAR(80) NOT NULL,
    description TEXT,
    cost NUMERIC(10,2) NOT NULL DEFAULT 0,
    maintenance_date TIMESTAMPTZ NOT NULL,
    next_service_date TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE payment_terms (
    term_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    term_name VARCHAR(50) NOT NULL UNIQUE,
    billing_cycle VARCHAR(30) NOT NULL,
    due_days INTEGER,
    description TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT payment_terms_billing_cycle_check CHECK (
        billing_cycle IN ('immediate', 'monthly', 'weekly', 'recurring')
    )
);

CREATE TABLE customer_payment_terms (
    customer_payment_term_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    customer_id UUID NOT NULL REFERENCES customers(customer_id) ON DELETE CASCADE,
    term_id UUID NOT NULL REFERENCES payment_terms(term_id) ON DELETE CASCADE,
    is_default BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (customer_id, term_id)
);

CREATE TABLE bookings (
    booking_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    customer_id UUID NOT NULL REFERENCES customers(customer_id) ON DELETE CASCADE,
    requested_by_user_id UUID REFERENCES users(user_id) ON DELETE SET NULL,
    assigned_driver_id UUID REFERENCES drivers(driver_id) ON DELETE SET NULL,
    pickup_address TEXT NOT NULL,
    dropoff_address TEXT NOT NULL,
    pickup_latitude NUMERIC(9,6),
    pickup_longitude NUMERIC(9,6),
    dropoff_latitude NUMERIC(9,6),
    dropoff_longitude NUMERIC(9,6),
    service_type VARCHAR(30) NOT NULL,
    booking_kind VARCHAR(20) NOT NULL,
    booking_at TIMESTAMPTZ NOT NULL,
    status VARCHAR(30) NOT NULL DEFAULT 'pending',
    payment_method VARCHAR(30) NOT NULL,
    stop_count INTEGER NOT NULL DEFAULT 0,
    waiting_minutes INTEGER NOT NULL DEFAULT 0,
    notes TEXT,
    estimated_total NUMERIC(10,2),
    confirmed_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT bookings_service_type_check CHECK (
        service_type IN ('immediate', 'reserved', 'medical', 'airport', 'corporate')
    ),
    CONSTRAINT bookings_kind_check CHECK (
        booking_kind IN ('on_demand', 'future')
    ),
    CONSTRAINT bookings_status_check CHECK (
        status IN ('pending', 'confirmed', 'assigned', 'arrived', 'completed', 'cancelled')
    ),
    CONSTRAINT bookings_payment_method_check CHECK (
        payment_method IN ('cash', 'card', 'check', 'contract', 'instant')
    )
);

CREATE TABLE trips (
    trip_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    booking_id UUID UNIQUE REFERENCES bookings(booking_id) ON DELETE SET NULL,
    customer_id UUID NOT NULL REFERENCES customers(customer_id) ON DELETE RESTRICT,
    driver_id UUID REFERENCES drivers(driver_id) ON DELETE SET NULL,
    vehicle_id UUID REFERENCES vehicles(vehicle_id) ON DELETE SET NULL,
    service_type VARCHAR(30) NOT NULL,
    status VARCHAR(30) NOT NULL DEFAULT 'scheduled',
    pickup_address TEXT NOT NULL,
    dropoff_address TEXT NOT NULL,
    start_at TIMESTAMPTZ,
    pickup_at TIMESTAMPTZ,
    completed_at TIMESTAMPTZ,
    total_amount NUMERIC(10,2) NOT NULL DEFAULT 0,
    payment_method VARCHAR(30) NOT NULL,
    notes TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT trips_service_type_check CHECK (
        service_type IN ('immediate', 'reserved', 'medical', 'airport', 'corporate')
    ),
    CONSTRAINT trips_status_check CHECK (
        status IN ('scheduled', 'en_route', 'arrived', 'in_progress', 'completed', 'cancelled')
    ),
    CONSTRAINT trips_payment_method_check CHECK (
        payment_method IN ('cash', 'card', 'check', 'contract', 'instant')
    )
);

CREATE TABLE trip_details (
    trip_detail_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    trip_id UUID NOT NULL UNIQUE REFERENCES trips(trip_id) ON DELETE CASCADE,
    base_fare NUMERIC(10,2) NOT NULL DEFAULT 0,
    tolls NUMERIC(10,2) NOT NULL DEFAULT 0,
    tip NUMERIC(10,2) NOT NULL DEFAULT 0,
    stops_total NUMERIC(10,2) NOT NULL DEFAULT 0,
    taxes NUMERIC(10,2) NOT NULL DEFAULT 0,
    waiting_time_total NUMERIC(10,2) NOT NULL DEFAULT 0,
    misc_charges NUMERIC(10,2) NOT NULL DEFAULT 0,
    total_detail_amount NUMERIC(10,2) NOT NULL DEFAULT 0,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE driver_expenses (
    expense_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    driver_id UUID NOT NULL REFERENCES drivers(driver_id) ON DELETE CASCADE,
    trip_id UUID REFERENCES trips(trip_id) ON DELETE SET NULL,
    expense_type VARCHAR(30) NOT NULL,
    description TEXT,
    amount NUMERIC(10,2) NOT NULL,
    expense_date TIMESTAMPTZ NOT NULL,
    created_by_user_id UUID REFERENCES users(user_id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT driver_expenses_type_check CHECK (
        expense_type IN ('gas', 'car_wash', 'other')
    )
);

CREATE TABLE driver_balances (
    driver_balance_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    driver_id UUID NOT NULL REFERENCES drivers(driver_id) ON DELETE CASCADE,
    period_start DATE NOT NULL,
    period_end DATE NOT NULL,
    period_type VARCHAR(20) NOT NULL,
    gross_total NUMERIC(10,2) NOT NULL DEFAULT 0,
    commission_due NUMERIC(10,2) NOT NULL DEFAULT 0,
    expense_total NUMERIC(10,2) NOT NULL DEFAULT 0,
    net_due_to_company NUMERIC(10,2) NOT NULL DEFAULT 0,
    settled_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT driver_balances_period_type_check CHECK (
        period_type IN ('daily', 'weekly')
    ),
    UNIQUE (driver_id, period_start, period_end, period_type)
);

CREATE TABLE invoices (
    invoice_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    customer_id UUID NOT NULL REFERENCES customers(customer_id) ON DELETE RESTRICT,
    trip_id UUID REFERENCES trips(trip_id) ON DELETE SET NULL,
    booking_id UUID REFERENCES bookings(booking_id) ON DELETE SET NULL,
    invoice_number VARCHAR(50) NOT NULL UNIQUE,
    invoice_date TIMESTAMPTZ NOT NULL,
    due_date TIMESTAMPTZ,
    subtotal NUMERIC(10,2) NOT NULL DEFAULT 0,
    taxes NUMERIC(10,2) NOT NULL DEFAULT 0,
    total_amount NUMERIC(10,2) NOT NULL DEFAULT 0,
    status VARCHAR(30) NOT NULL DEFAULT 'draft',
    sent_at TIMESTAMPTZ,
    paid_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT invoices_status_check CHECK (
        status IN ('draft', 'sent', 'partial', 'paid', 'overdue', 'cancelled')
    )
);

CREATE TABLE payments (
    payment_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    invoice_id UUID REFERENCES invoices(invoice_id) ON DELETE SET NULL,
    trip_id UUID REFERENCES trips(trip_id) ON DELETE SET NULL,
    payment_date TIMESTAMPTZ NOT NULL,
    amount NUMERIC(10,2) NOT NULL,
    payment_method VARCHAR(30) NOT NULL,
    reference_number VARCHAR(100),
    notes TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT payments_payment_method_check CHECK (
        payment_method IN ('cash', 'card', 'check', 'contract', 'instant')
    )
);

CREATE TABLE notifications (
    notification_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    booking_id UUID REFERENCES bookings(booking_id) ON DELETE SET NULL,
    trip_id UUID REFERENCES trips(trip_id) ON DELETE SET NULL,
    customer_id UUID REFERENCES customers(customer_id) ON DELETE SET NULL,
    user_id UUID REFERENCES users(user_id) ON DELETE SET NULL,
    channel VARCHAR(20) NOT NULL,
    template_key VARCHAR(60) NOT NULL,
    message_body TEXT NOT NULL,
    status VARCHAR(20) NOT NULL DEFAULT 'pending',
    sent_at TIMESTAMPTZ,
    error_message TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT notifications_channel_check CHECK (
        channel IN ('sms', 'email', 'app')
    ),
    CONSTRAINT notifications_status_check CHECK (
        status IN ('pending', 'sent', 'failed')
    )
);

CREATE INDEX idx_users_role_id ON users(role_id);
CREATE INDEX idx_customers_user_id ON customers(user_id);
CREATE INDEX idx_drivers_user_id ON drivers(user_id);
CREATE INDEX idx_vehicles_assigned_driver_id ON vehicles(assigned_driver_id);
CREATE INDEX idx_bookings_customer_id ON bookings(customer_id);
CREATE INDEX idx_bookings_assigned_driver_id ON bookings(assigned_driver_id);
CREATE INDEX idx_bookings_booking_at ON bookings(booking_at);
CREATE INDEX idx_trips_customer_id ON trips(customer_id);
CREATE INDEX idx_trips_driver_id ON trips(driver_id);
CREATE INDEX idx_trips_start_at ON trips(start_at);
CREATE INDEX idx_driver_expenses_driver_id ON driver_expenses(driver_id);
CREATE INDEX idx_driver_balances_driver_id ON driver_balances(driver_id);
CREATE INDEX idx_invoices_customer_id ON invoices(customer_id);
CREATE INDEX idx_payments_invoice_id ON payments(invoice_id);
CREATE INDEX idx_notifications_customer_id ON notifications(customer_id);
