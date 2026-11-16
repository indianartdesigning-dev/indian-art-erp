export type PowerRoleType = 
  | 'Decision Maker' 
  | 'Recommender' 
  | 'Influencer' 
  | 'Evaluator' 
  | 'Gatekeeper' 
  | 'Other';

export type RelationshipWarmth = 
  | 'Strong Advocate' 
  | 'Warm' 
  | 'Neutral' 
  | 'Cold' 
  | 'Blocked / Hostile';

export type OfficeType = 
  | 'Circle Office (CO)' 
  | 'Zonal Office (ZO)' 
  | 'Regional Office (RO)'
  | 'Head Office (HO)'
  | 'Branch Office (BO)';

export interface OfficerProfile {
  officer_id: string;
  parent_lead_id?: string;
  lead_name?: string;
  state_name: string;             // e.g., 'Chhattisgarh', 'Madhya Pradesh', 'Maharashtra'
  bank_organisation: string;      // e.g., 'Canara Bank', 'SBI', 'PNB'
  office_type: OfficeType;        // e.g., 'Circle Office (CO)'
  circle_zone_branch: string;     // e.g., 'Raipur Circle Office'
  officer_name: string;
  designation: string;
  department_section: string;
  contact_mobile: string;
  official_email?: string;
  office_address_cabin?: string;
  power_level: number;
  power_role_type: PowerRoleType;
  relationship_warmth: RelationshipWarmth;
  key_responsibilities?: string[];
  meeting_summary: string;
  pain_points_flags?: string;
  next_action_item: string;
  target_action_date: string;
  assigned_internal_user: string;
  created_at?: string;
  updated_at?: string;
}