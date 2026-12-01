import type { Context, SessionFlavor } from "grammy";

export interface Env {
  DB: D1Database;
  SESSIONS: KVNamespace;
  BOT_TOKEN: string;
  BOT_INFO: string;
  ALLOWED_USER_ID: string;
}

export interface SessionData {
  step?: string;
  carId?: number;
  pendingData?: Record<string, string | number>;
}

export type MyContext = Context &
  SessionFlavor<SessionData> & { env: Env };

export interface Car {
  id: number;
  user_id: number;
  make: string;
  model: string;
  year: number;
  vin?: string;
  mileage: number;
  created_at: string;
}

export interface MaintenanceItem {
  id: number;
  car_id: number;
  name: string;
  interval_km?: number;
  interval_months?: number;
  last_done_km?: number;
  last_done_date?: string;
  notes?: string;
}

export interface MaintenanceLog {
  id: number;
  car_id: number;
  item_id?: number;
  description: string;
  mileage: number;
  done_at: string;
  cost?: number;
  notes?: string;
}

export interface Part {
  id: number;
  car_id: number;
  name: string;
  installed_km: number;
  installed_at: string;
  removed_km?: number;
  removed_at?: string;
  notes?: string;
}

export interface FuelLog {
  id: number;
  car_id: number;
  mileage: number;
  liters: number;
  price_per_l?: number;
  full_tank: number;
  filled_at: string;
  notes?: string;
}

export interface DueItem {
  item: MaintenanceItem;
  overdue: boolean;
  kmRemaining?: number;
  monthsRemaining?: number;
}
