export type AmcYearStatus = "Upcoming" | "Due / Pending" | "Billed" | "Paid";
export type ScreenAccessType = "Front Magnetic" | "Rear Door";
export type GsbBillingKind = "Monthly Cleaning" | "Quarterly AMC";
export type GsbSlaPriority = "Critical" | "Standard";

export const GSB_SLA_RESPONSE_MATRIX: Array<{ priority: GsbSlaPriority; response_hours: 24 | 48 }> = [
  { priority: "Critical", response_hours: 24 },
  { priority: "Standard", response_hours: 48 },
];

export interface GsbRate {
  id: string;
  service: string;
  unit: "Sq. Ft." | "Piece";
  rate: number;
  billing_frequency: "Monthly" | "Quarterly" | "As required";
}

export const GSB_RATE_MASTER: GsbRate[] = [
  { id: "backlit-cleaning", service: "Backlit Board - Cleaning Charges", unit: "Sq. Ft.", rate: 15, billing_frequency: "Monthly" },
  { id: "backlit-amc", service: "Backlit Board - AMC", unit: "Sq. Ft.", rate: 10, billing_frequency: "Quarterly" },
  { id: "fascia-change", service: "Fascia Change", unit: "Sq. Ft.", rate: 300, billing_frequency: "As required" },
  { id: "led-modules", service: "LED Modules installed in GSB", unit: "Sq. Ft.", rate: 200, billing_frequency: "As required" },
  { id: "power-supply", service: "Power Supply Installation/Replacement", unit: "Piece", rate: 4500, billing_frequency: "As required" },
  { id: "framing-structure", service: "Framing Structure Replacement", unit: "Sq. Ft.", rate: 175, billing_frequency: "As required" },
  { id: "angles-clamps", service: "Angles & Clamps for Support", unit: "Piece", rate: 2500, billing_frequency: "As required" },
  { id: "scaffolding", service: "Scaffolding Charges", unit: "Sq. Ft.", rate: 50, billing_frequency: "As required" },
  { id: "timer", service: "Timer", unit: "Piece", rate: 5500, billing_frequency: "As required" },
];

export interface AmcYearEntry {
  due_date: string;
  status: AmcYearStatus;
  manual_invoice_no: string;
  billed_date: string;
  billed_amount_base: number;
  billed_amount_with_gst: number;
  payment_received_date?: string;
  remarks?: string;
}

export interface AmcDocument {
  name: string;
  dataUrl: string;
  uploadedAt: string;
}

export interface HardwareReplacementLog {
  date: string;
  technician: string;
  part_replaced: string;
  old_sn: string;
  new_sn: string;
}

export interface ScreenAmcRecord {
  id: string;
  record_type?: "screen";
  bank_name: string;
  branch_name: string;
  screen_location: string;
  contact_no: string;
  email: string;
  second_contact_no: string;
  sanction_date: string;
  sanction_gem_no: string;
  bank_section_no: string;
  original_bill_no: string;
  screen_amount_without_gst: number;
  original_invoice_amount: number;
  warranty_start_date: string;
  amc_tenure: string;
  amc_base_10_percent: number;
  amc_total_with_gst: number;
  year_2: AmcYearEntry;
  year_3: AmcYearEntry;
  year_4: AmcYearEntry;
  year_5: AmcYearEntry;
  work_order_file?: AmcDocument;
  sanction_letter_file?: AmcDocument;
  installation_report_file?: AmcDocument;
  pixel_pitch_size: string;
  access_type: ScreenAccessType;
  controller_model_sn: string;
  receiving_card_model_sn: string;
  smps_power_supply_details: string;
  led_module_batch_no: string;
  on_site_spares_available: string;
  receiving_card_serials?: string[];
  smps_batch_no?: string;
  module_lot_number?: string;
  on_site_spares?: HardwareSpare[];
  replacement_logs: HardwareReplacementLog[];
}

export interface HardwareSpare {
  part_name: string;
  quantity: number;
  serial_or_batch_no: string;
}

export interface GsbBillingEntry {
  id: string;
  kind: GsbBillingKind;
  due_date: string;
  status: AmcYearStatus;
  manual_invoice_no: string;
  billed_date: string;
  billed_amount_base: number;
  billed_amount_with_gst: number;
  payment_received_date?: string;
  remarks?: string;
  field_status?: "Pending" | "Completed";
  field_worker_id?: string;
  field_worker_name?: string;
  field_completed_at?: string;
  field_latitude?: string;
  field_longitude?: string;
  field_accuracy_meters?: number;
  field_before_photo?: GsbMediaFile;
  field_action_photo?: GsbMediaFile;
  field_after_photo?: GsbMediaFile;
  field_signed_certificate?: GsbMediaFile;
  field_repair_checks?: string[];
}

export interface GsbMediaFile {
  file_name: string;
  content_type: string;
  uploaded_at: string;
  url: string;
}

export interface GsbFieldWorkAudit {
  id: string;
  record_id: string;
  cycle_id: string;
  cycle_kind: GsbBillingKind;
  worker_id: string;
  worker_name: string;
  action: "submitted" | "updated";
  latitude: string;
  longitude: string;
  accuracy_meters: number;
  occurred_at: string;
  evidence_urls?: string[];
}

export interface GsbMaintenanceRecord {
  id: string;
  record_type: "gsb";
  bank_name: string;
  branch_name: string;
  branch_code?: string;
  branch_address?: string;
  screen_location: string;
  contact_no: string;
  assigned_worker_ids?: string[];
  bank_section_no: string;
  sanction_gem_no: string;
  contract_start_date: string;
  contract_end_date: string;
  board_area_sq_ft: number;
  sla_response_matrix?: Array<{ priority: GsbSlaPriority; response_hours: 24 | 48 }>;
  monthly_cleaning_cycles: GsbBillingEntry[];
  quarterly_amc_cycles: GsbBillingEntry[];
  work_order_file?: AmcDocument;
  sanction_note_file?: AmcDocument;
  service_visit_reports: AmcDocument[];
  field_work_audit?: GsbFieldWorkAudit[];
}

export type AmcRecord = ScreenAmcRecord | GsbMaintenanceRecord;
