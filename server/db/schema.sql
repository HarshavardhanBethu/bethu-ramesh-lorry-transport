-- =====================================================================
-- Bethu Ramesh Lorry Transport - Complete PostgreSQL Database Schema
-- 16 Core Tables with Foreign Keys, Constraints & Performance Indexes
-- =====================================================================

-- 1. users
CREATE TABLE IF NOT EXISTS users (
  id SERIAL PRIMARY KEY,
  username VARCHAR(60) UNIQUE NOT NULL,
  email VARCHAR(160) UNIQUE,
  password_hash TEXT NOT NULL,
  full_name VARCHAR(120) NOT NULL,
  role VARCHAR(20) NOT NULL CHECK (role IN ('owner', 'driver')),
  phone VARCHAR(30),
  preferred_language VARCHAR(5) NOT NULL DEFAULT 'en' CHECK (preferred_language IN ('en', 'te')),
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  token_version INTEGER NOT NULL DEFAULT 1,
  last_login_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 2. vehicles
CREATE TABLE IF NOT EXISTS vehicles (
  id SERIAL PRIMARY KEY,
  registration_number VARCHAR(30) UNIQUE NOT NULL,
  label VARCHAR(60) NOT NULL,
  make_model VARCHAR(120),
  capacity_tons NUMERIC(10, 2),
  manufacture_year INTEGER,
  current_odometer NUMERIC(12, 2) NOT NULL DEFAULT 0,
  assigned_driver_id INTEGER,
  monthly_emi_principal NUMERIC(12, 2) NOT NULL DEFAULT 0,
  monthly_depreciation NUMERIC(12, 2) NOT NULL DEFAULT 0,
  status VARCHAR(20) NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'maintenance', 'inactive')),
  is_demo BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 3. drivers
CREATE TABLE IF NOT EXISTS drivers (
  id SERIAL PRIMARY KEY,
  user_id INTEGER UNIQUE NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  driver_code VARCHAR(30) UNIQUE NOT NULL,
  full_name VARCHAR(120) NOT NULL,
  phone VARCHAR(30),
  license_number VARCHAR(60),
  license_expiry DATE,
  assigned_vehicle_id INTEGER REFERENCES vehicles(id) ON DELETE SET NULL,
  default_monthly_salary NUMERIC(12, 2) NOT NULL DEFAULT 0,
  joining_date DATE,
  address TEXT,
  emergency_contact VARCHAR(30),
  status VARCHAR(20) NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'on_leave', 'inactive')),
  is_demo BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Add FK from vehicles.assigned_driver_id -> drivers.id safely
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'fk_vehicles_assigned_driver'
  ) THEN
    ALTER TABLE vehicles
      ADD CONSTRAINT fk_vehicles_assigned_driver
      FOREIGN KEY (assigned_driver_id) REFERENCES drivers(id) ON DELETE SET NULL;
  END IF;
END $$;

-- 4. customers (referenced by trips)
CREATE TABLE IF NOT EXISTS customers (
  id SERIAL PRIMARY KEY,
  customer_name VARCHAR(140) NOT NULL,
  company_name VARCHAR(160),
  contact_number VARCHAR(30),
  email VARCHAR(160),
  address TEXT,
  gst_number VARCHAR(30),
  notes TEXT,
  is_demo BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 5. trips
CREATE TABLE IF NOT EXISTS trips (
  id SERIAL PRIMARY KEY,
  trip_code VARCHAR(32) UNIQUE NOT NULL,
  trip_date DATE NOT NULL,
  vehicle_id INTEGER NOT NULL REFERENCES vehicles(id) ON DELETE RESTRICT,
  driver_id INTEGER NOT NULL REFERENCES drivers(id) ON DELETE RESTRICT,
  trip_type VARCHAR(20) NOT NULL CHECK (trip_type IN ('own_load', 'company_trip')),
  customer_id INTEGER REFERENCES customers(id) ON DELETE SET NULL,
  customer_name VARCHAR(140) NOT NULL,
  company_name VARCHAR(160),
  customer_contact VARCHAR(30),
  loading_location VARCHAR(200) NOT NULL,
  unloading_location VARCHAR(200) NOT NULL,
  material VARCHAR(160) NOT NULL,
  quantity NUMERIC(12, 2) NOT NULL DEFAULT 0,
  quantity_unit VARCHAR(30) NOT NULL DEFAULT 'Tons',
  freight_amount NUMERIC(12, 2) NOT NULL DEFAULT 0,
  advance_amount NUMERIC(12, 2) NOT NULL DEFAULT 0,
  remaining_payment NUMERIC(12, 2) NOT NULL DEFAULT 0,
  trip_allowance NUMERIC(12, 2) NOT NULL DEFAULT 0,
  start_odometer NUMERIC(12, 2),
  end_odometer NUMERIC(12, 2),
  distance_km NUMERIC(12, 2),
  status VARCHAR(25) NOT NULL DEFAULT 'planned' CHECK (
    status IN (
      'planned', 'loading', 'loaded', 'in_transit',
      'delivered', 'payment_pending', 'completed', 'cancelled'
    )
  ),
  notes TEXT,
  is_demo BOOLEAN NOT NULL DEFAULT FALSE,
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  updated_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 6. trip_receipts
CREATE TABLE IF NOT EXISTS trip_receipts (
  id SERIAL PRIMARY KEY,
  trip_id INTEGER NOT NULL REFERENCES trips(id) ON DELETE CASCADE,
  vehicle_id INTEGER NOT NULL REFERENCES vehicles(id) ON DELETE RESTRICT,
  driver_id INTEGER NOT NULL REFERENCES drivers(id) ON DELETE RESTRICT,
  category VARCHAR(40) NOT NULL CHECK (
    category IN (
      'diesel_bill', 'fastag_receipt', 'toll_receipt',
      'loading_receipt', 'unloading_receipt', 'customer_payment_receipt',
      'repair_bill', 'other_expenses'
    )
  ),
  original_filename VARCHAR(255) NOT NULL,
  storage_key VARCHAR(255) UNIQUE NOT NULL,
  storage_driver VARCHAR(16) NOT NULL DEFAULT 'local' CHECK (storage_driver IN ('local', 's3')),
  mime_type VARCHAR(100) NOT NULL,
  file_size_bytes INTEGER NOT NULL,
  sha256_hash VARCHAR(64),
  notes TEXT,
  uploaded_by INTEGER NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  is_demo BOOLEAN NOT NULL DEFAULT FALSE,
  uploaded_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 7. expenses
CREATE TABLE IF NOT EXISTS expenses (
  id SERIAL PRIMARY KEY,
  expense_date DATE NOT NULL,
  vehicle_id INTEGER NOT NULL REFERENCES vehicles(id) ON DELETE RESTRICT,
  driver_id INTEGER REFERENCES drivers(id) ON DELETE SET NULL,
  category VARCHAR(40) NOT NULL CHECK (
    category IN (
      'diesel', 'fastag', 'driver_salary', 'trip_allowance',
      'vehicle_maintenance', 'engine_repairs', 'tyre_replacement',
      'insurance', 'road_tax', 'permit', 'fitness_certificate',
      'puc', 'emi', 'emi_principal', 'depreciation',
      'accounting_adjustment', 'parking', 'food_allowance',
      'traffic_challans', 'other_expenses'
    )
  ),
  amount NUMERIC(12, 2) NOT NULL CHECK (amount >= 0),
  payment_method VARCHAR(30) NOT NULL DEFAULT 'cash' CHECK (
    payment_method IN ('cash', 'upi', 'bank_transfer', 'fastag_wallet', 'fuel_card', 'cheque', 'other')
  ),
  description TEXT,
  trip_id INTEGER REFERENCES trips(id) ON DELETE SET NULL,
  receipt_id INTEGER REFERENCES trip_receipts(id) ON DELETE SET NULL,
  is_operating BOOLEAN NOT NULL DEFAULT TRUE,
  entered_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  is_demo BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 8. fastag_transactions
CREATE TABLE IF NOT EXISTS fastag_transactions (
  id SERIAL PRIMARY KEY,
  transaction_date DATE NOT NULL,
  vehicle_id INTEGER NOT NULL REFERENCES vehicles(id) ON DELETE RESTRICT,
  driver_id INTEGER REFERENCES drivers(id) ON DELETE SET NULL,
  toll_plaza_name VARCHAR(180) NOT NULL,
  route VARCHAR(200),
  amount NUMERIC(12, 2) NOT NULL CHECK (amount >= 0),
  transaction_id VARCHAR(120) UNIQUE,
  trip_id INTEGER REFERENCES trips(id) ON DELETE SET NULL,
  receipt_id INTEGER REFERENCES trip_receipts(id) ON DELETE SET NULL,
  reconciliation_status VARCHAR(25) NOT NULL DEFAULT 'unreconciled' CHECK (
    reconciliation_status IN ('unreconciled', 'matched', 'discrepancy')
  ),
  import_batch VARCHAR(80),
  notes TEXT,
  entered_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  is_demo BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 9. fuel_records
CREATE TABLE IF NOT EXISTS fuel_records (
  id SERIAL PRIMARY KEY,
  fuel_date DATE NOT NULL,
  vehicle_id INTEGER NOT NULL REFERENCES vehicles(id) ON DELETE RESTRICT,
  driver_id INTEGER REFERENCES drivers(id) ON DELETE SET NULL,
  fuel_station VARCHAR(180) NOT NULL,
  litres NUMERIC(10, 2) NOT NULL CHECK (litres > 0),
  price_per_litre NUMERIC(10, 2) NOT NULL CHECK (price_per_litre > 0),
  total_amount NUMERIC(12, 2) NOT NULL,
  odometer_reading NUMERIC(12, 2),
  previous_odometer NUMERIC(12, 2),
  km_travelled NUMERIC(12, 2),
  mileage_kmpl NUMERIC(10, 2),
  cost_per_km NUMERIC(10, 2),
  trip_id INTEGER REFERENCES trips(id) ON DELETE SET NULL,
  receipt_id INTEGER REFERENCES trip_receipts(id) ON DELETE SET NULL,
  notes TEXT,
  entered_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  is_demo BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 10. salary_records
CREATE TABLE IF NOT EXISTS salary_records (
  id SERIAL PRIMARY KEY,
  driver_id INTEGER NOT NULL REFERENCES drivers(id) ON DELETE RESTRICT,
  vehicle_id INTEGER REFERENCES vehicles(id) ON DELETE SET NULL,
  salary_month VARCHAR(7) NOT NULL, -- YYYY-MM
  fixed_salary NUMERIC(12, 2) NOT NULL DEFAULT 0,
  trip_allowances NUMERIC(12, 2) NOT NULL DEFAULT 0,
  incentives NUMERIC(12, 2) NOT NULL DEFAULT 0,
  deductions NUMERIC(12, 2) NOT NULL DEFAULT 0,
  total_salary NUMERIC(12, 2) NOT NULL DEFAULT 0,
  advance_payments NUMERIC(12, 2) NOT NULL DEFAULT 0,
  amount_paid NUMERIC(12, 2) NOT NULL DEFAULT 0,
  outstanding_balance NUMERIC(12, 2) NOT NULL DEFAULT 0,
  status VARCHAR(20) NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'partial', 'paid')),
  notes TEXT,
  is_demo BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (driver_id, salary_month)
);

-- 11. salary_payments
CREATE TABLE IF NOT EXISTS salary_payments (
  id SERIAL PRIMARY KEY,
  salary_record_id INTEGER NOT NULL REFERENCES salary_records(id) ON DELETE CASCADE,
  driver_id INTEGER NOT NULL REFERENCES drivers(id) ON DELETE RESTRICT,
  payment_date DATE NOT NULL,
  payment_type VARCHAR(25) NOT NULL CHECK (payment_type IN ('advance', 'salary', 'incentive', 'allowance')),
  amount NUMERIC(12, 2) NOT NULL CHECK (amount > 0),
  payment_method VARCHAR(30) NOT NULL DEFAULT 'upi',
  reference_number VARCHAR(100),
  notes TEXT,
  paid_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  is_demo BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 12. customer_payments
CREATE TABLE IF NOT EXISTS customer_payments (
  id SERIAL PRIMARY KEY,
  customer_id INTEGER NOT NULL REFERENCES customers(id) ON DELETE RESTRICT,
  trip_id INTEGER REFERENCES trips(id) ON DELETE SET NULL,
  payment_date DATE NOT NULL,
  payment_type VARCHAR(20) NOT NULL CHECK (payment_type IN ('advance', 'partial', 'full')),
  amount NUMERIC(12, 2) NOT NULL CHECK (amount > 0),
  payment_method VARCHAR(30) NOT NULL DEFAULT 'bank_transfer',
  reference_number VARCHAR(100),
  storage_key VARCHAR(255),
  storage_driver VARCHAR(16),
  original_filename VARCHAR(255),
  mime_type VARCHAR(100),
  notes TEXT,
  recorded_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  is_demo BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 13. vehicle_documents
CREATE TABLE IF NOT EXISTS vehicle_documents (
  id SERIAL PRIMARY KEY,
  vehicle_id INTEGER NOT NULL REFERENCES vehicles(id) ON DELETE RESTRICT,
  doc_type VARCHAR(40) NOT NULL CHECK (
    doc_type IN (
      'rc', 'insurance', 'fitness_certificate', 'puc',
      'national_permit', 'state_permit', 'road_tax', 'other'
    )
  ),
  document_name VARCHAR(160) NOT NULL,
  document_number VARCHAR(100),
  issue_date DATE,
  expiry_date DATE,
  storage_key VARCHAR(255),
  storage_driver VARCHAR(16),
  original_filename VARCHAR(255),
  mime_type VARCHAR(100),
  file_size_bytes INTEGER,
  notes TEXT,
  uploaded_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  is_demo BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 14. maintenance_records
CREATE TABLE IF NOT EXISTS maintenance_records (
  id SERIAL PRIMARY KEY,
  vehicle_id INTEGER NOT NULL REFERENCES vehicles(id) ON DELETE RESTRICT,
  service_date DATE NOT NULL,
  odometer_reading NUMERIC(12, 2),
  work_performed TEXT NOT NULL,
  garage_name VARCHAR(160),
  garage_contact VARCHAR(40),
  repair_cost NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (repair_cost >= 0),
  next_service_date DATE,
  next_service_odometer NUMERIC(12, 2),
  storage_key VARCHAR(255),
  storage_driver VARCHAR(16),
  original_filename VARCHAR(255),
  mime_type VARCHAR(100),
  file_size_bytes INTEGER,
  notes TEXT,
  entered_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  is_demo BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 15. notifications
CREATE TABLE IF NOT EXISTS notifications (
  id SERIAL PRIMARY KEY,
  recipient_user_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
  type VARCHAR(50) NOT NULL,
  title_en VARCHAR(200) NOT NULL,
  title_te VARCHAR(200) NOT NULL,
  message_en TEXT NOT NULL,
  message_te TEXT NOT NULL,
  severity VARCHAR(20) NOT NULL DEFAULT 'info' CHECK (severity IN ('info', 'warning', 'critical', 'success')),
  entity_type VARCHAR(40),
  entity_id INTEGER,
  dedupe_key VARCHAR(160) UNIQUE,
  is_read BOOLEAN NOT NULL DEFAULT FALSE,
  read_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 16. audit_logs
CREATE TABLE IF NOT EXISTS audit_logs (
  id SERIAL PRIMARY KEY,
  user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  username VARCHAR(60),
  role VARCHAR(20),
  action VARCHAR(80) NOT NULL,
  entity_type VARCHAR(50) NOT NULL,
  entity_id INTEGER,
  summary TEXT,
  metadata_json JSONB,
  ip_address VARCHAR(80),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Indexes for fast querying and dashboard aggregations
CREATE INDEX IF NOT EXISTS idx_trips_date ON trips(trip_date DESC);
CREATE INDEX IF NOT EXISTS idx_trips_vehicle ON trips(vehicle_id);
CREATE INDEX IF NOT EXISTS idx_trips_driver ON trips(driver_id);
CREATE INDEX IF NOT EXISTS idx_trips_status ON trips(status);
CREATE INDEX IF NOT EXISTS idx_trips_customer ON trips(customer_id);
CREATE INDEX IF NOT EXISTS idx_receipts_trip ON trip_receipts(trip_id);
CREATE INDEX IF NOT EXISTS idx_receipts_driver ON trip_receipts(driver_id);
CREATE INDEX IF NOT EXISTS idx_receipts_category ON trip_receipts(category);
CREATE INDEX IF NOT EXISTS idx_expenses_date ON expenses(expense_date DESC);
CREATE INDEX IF NOT EXISTS idx_expenses_vehicle ON expenses(vehicle_id);
CREATE INDEX IF NOT EXISTS idx_expenses_category ON expenses(category);
CREATE INDEX IF NOT EXISTS idx_fastag_date ON fastag_transactions(transaction_date DESC);
CREATE INDEX IF NOT EXISTS idx_fastag_vehicle ON fastag_transactions(vehicle_id);
CREATE INDEX IF NOT EXISTS idx_fuel_date ON fuel_records(fuel_date DESC);
CREATE INDEX IF NOT EXISTS idx_fuel_vehicle ON fuel_records(vehicle_id);
CREATE INDEX IF NOT EXISTS idx_salary_records_month ON salary_records(salary_month DESC);
CREATE INDEX IF NOT EXISTS idx_salary_payments_record ON salary_payments(salary_record_id);
CREATE INDEX IF NOT EXISTS idx_customer_payments_customer ON customer_payments(customer_id);
CREATE INDEX IF NOT EXISTS idx_vehicle_docs_expiry ON vehicle_documents(expiry_date);
CREATE INDEX IF NOT EXISTS idx_maintenance_vehicle ON maintenance_records(vehicle_id);
CREATE INDEX IF NOT EXISTS idx_notifications_unread ON notifications(is_read, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_audit_logs_created ON audit_logs(created_at DESC);

-- Runtime system settings (e.g. require_driver_approval toggle)
CREATE TABLE IF NOT EXISTS system_settings (
  key VARCHAR(80) PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
INSERT INTO system_settings (key, value)
VALUES ('require_driver_approval', 'false')
ON CONFLICT (key) DO NOTHING;
