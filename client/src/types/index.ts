export interface User {
  id: number;
  username: string;
  email?: string | null;
  fullName: string;
  role: 'owner' | 'driver';
  phone?: string | null;
  preferredLanguage: 'en' | 'te';
  driverId: number | null;
  driverCode?: string | null;
  vehicleId: number | null;
  vehicleReg: string | null;
  vehicleLabel?: string | null;
}

export interface Vehicle {
  id: number;
  registration_number: string;
  label: string;
  make_model?: string | null;
  capacity_tons?: number | null;
  manufacture_year?: number | null;
  current_odometer: number;
  assigned_driver_id?: number | null;
  monthly_emi_principal?: number;
  monthly_depreciation?: number;
  status: string;
  driver_name?: string | null;
  driver_code?: string | null;
  driver_phone?: string | null;
  total_trips?: number;
  completed_trips?: number;
  is_demo?: boolean;
}

export interface Driver {
  id: number;
  user_id?: number;
  username?: string;
  driver_code: string;
  full_name: string;
  phone?: string | null;
  license_number?: string | null;
  license_expiry?: string | null;
  assigned_vehicle_id?: number | null;
  default_monthly_salary?: number;
  status: string;
  vehicle_reg?: string | null;
  vehicle_label?: string | null;
  total_trips?: number;
  account_active?: boolean;
  is_demo?: boolean;
}

export interface Trip {
  id: number;
  trip_code: string;
  trip_date: string;
  vehicle_id: number;
  vehicle_reg: string;
  vehicle_label: string;
  driver_id: number;
  driver_name: string;
  trip_type: 'own_load' | 'company_trip';
  customer_id?: number | null;
  customer_name: string;
  company_name?: string | null;
  customer_contact?: string | null;
  loading_location: string;
  unloading_location: string;
  material: string;
  quantity: number;
  quantity_unit: string;
  freight_amount: number;
  advance_amount: number;
  remaining_payment: number;
  trip_allowance: number;
  start_odometer?: number | null;
  end_odometer?: number | null;
  distance_km?: number | null;
  status: string;
  notes?: string | null;
  receipt_count?: number;
  is_demo?: boolean;
}

export interface TripReceipt {
  id: number;
  trip_id: number;
  trip_code: string;
  vehicle_id: number;
  vehicle_reg: string;
  driver_id: number;
  driver_name: string;
  category: string;
  original_filename: string;
  mime_type: string;
  file_size_bytes: number;
  notes?: string | null;
  uploader_name: string;
  uploader_role?: string;
  uploaded_at: string;
  loading_location?: string;
  unloading_location?: string;
  customer_name?: string;
  is_demo?: boolean;
}

export interface DateFilterValue {
  preset: 'today' | 'this_week' | 'this_month' | 'previous_month' | 'custom' | 'financial_year' | 'all_time';
  startDate?: string;
  endDate?: string;
}
