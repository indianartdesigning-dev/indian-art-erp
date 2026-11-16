export const SURVEY_SIZES = ["3x2 ft", "4x2 ft", "5x3 ft", "6x3 ft", "8x4 ft", "Custom"] as const;
export const MOUNTING_TYPES = ["Wall", "Pole", "Glass Façade"] as const;
export const FLOOR_LEVELS = ["Ground", "1st Floor", "2nd Floor", "3rd Floor", "4th Floor", "5th Floor or above", "Roof"] as const;
export const BRANDING_MATERIALS = ["Sandwich", "Direct Vinyl", "Vinyl with Sunboard", "Flex", "Oneway Vision", "Other"] as const;
export const SCREEN_TYPES = ["Indoor LED", "Outdoor LED", "LCD / Commercial Display", "Video Wall", "Other"] as const;
export const SCREEN_PLACEMENTS = ["Entrance", "Customer lobby", "Cash counter", "Waiting area", "Exterior façade", "Other"] as const;
export const INFRASTRUCTURE_CHECKS = ["Power point", "Dedicated circuit", "Earthing", "Network / LAN", "Wi-Fi / 4G signal", "Mounting structure"] as const;
export const REPAIR_CATEGORIES = ["Display / panel", "Power supply", "Controller / media player", "Wiring", "Mounting / structure", "Other"] as const;

export type SurveySize = (typeof SURVEY_SIZES)[number];
export type SurveyCondition = "New" | "Old";
export type MountingType = (typeof MOUNTING_TYPES)[number];
export type FloorLevel = (typeof FLOOR_LEVELS)[number];
export type BrandingMaterial = (typeof BRANDING_MATERIALS)[number];
export type ScreenType = (typeof SCREEN_TYPES)[number];
export type ScreenPlacement = (typeof SCREEN_PLACEMENTS)[number];
export type InfrastructureCheck = (typeof INFRASTRUCTURE_CHECKS)[number];
export type RepairCategory = (typeof REPAIR_CATEGORIES)[number];

export interface GsbCondition {
  availableSize: SurveySize;
  proposedSize: SurveySize;
  mountingType: MountingType;
  floorLevel: FloorLevel;
  electricalReady: boolean;
  scaffoldingRequired: boolean;
}

export function formatGsbAvailableSize(width: string, height: string, unit: "Feet" | "Inches" | "MM"): string {
  const formattedWidth = width.trim();
  const formattedHeight = height.trim();
  if (!formattedWidth || !formattedHeight) return "";
  const unitLabel = unit === "Feet" ? "ft" : unit === "Inches" ? "in" : "mm";
  return `${formattedWidth}x${formattedHeight} ${unitLabel}`;
}

export interface ScreenCondition {
  screenType: ScreenType;
  proposedPlacement: ScreenPlacement;
  infrastructureChecks: InfrastructureCheck[];
  repairCategories: RepairCategory[];
}

export interface SiteSurveyPhoto {
  id: string;
  caption: string;
  capturedAt: string;
  latitude: string;
  longitude: string;
  itemId?: string;
  url?: string;
  fileName?: string;
  contentType?: string;
}

export interface SurveyorSelfiePhoto {
  fileName: string;
  contentType: "image/jpeg" | "image/png";
  url: string;
}

export interface SurveyorAadhaarCardPhoto {
  fileName: string;
  contentType: "image/jpeg" | "image/png";
  url: string;
}

export interface SurveyItemBase {
  id: string;
  label: string;
  width: string;
  height: string;
  unit: "Feet" | "Inches" | "MM";
  groundLevel: FloorLevel;
  electricalPoints: string;
  scaffoldingRequired: boolean;
}

export type SurveyItem =
  | (SurveyItemBase & {
    category: "gsb";
    condition: SurveyCondition;
    availableSize: string;
    maximumPossibleSize?: string;
    scaffoldingSize?: string;
    mountingType: MountingType;
  })
  | (SurveyItemBase & {
    category: "branding";
    material: BrandingMaterial;
  })
  | (SurveyItemBase & {
    category: "screen";
    condition: SurveyCondition;
    screenType: ScreenType;
    proposedPlacement: ScreenPlacement;
    infrastructureChecks: InfrastructureCheck[];
    repairCategories: RepairCategory[];
  });

export interface SignedSurveyCertificate {
  fileName: string;
  contentType: "application/pdf" | "image/jpeg" | "image/png" | "image/webp";
  uploadedAt: string;
  uploadedBy: string;
  url: string;
}

export interface SiteSurveyRecord {
  id: string;
  createdAt: string;
  updatedAt: string;
  archivedAt?: string;
  archivedPdfUrl?: string;
  surveyDate: string;
  surveyor: {
    name: string;
    companyName: string;
    address: string;
    contactNumber: string;
    aadhaarNumber?: string;
    aadhaarCardPhoto?: SurveyorAadhaarCardPhoto | null;
    selfiePhoto?: SurveyorSelfiePhoto | null;
  };
  bankClientName: string;
  branchName: string;
  branchCode: string;
  location: {
    mode: "auto" | "manual";
    latitude: string;
    longitude: string;
  };
  siteIncharge: {
    name: string;
    phone: string;
    email: string;
  };
  gsb: {
    new: GsbCondition;
    old: GsbCondition;
  };
  branding: {
    width: string;
    height: string;
    unit: "Feet" | "Inches" | "MM";
    material: BrandingMaterial;
  };
  screens: {
    new: ScreenCondition;
    old: ScreenCondition;
  };
  items?: SurveyItem[];
  signedCertificate?: SignedSurveyCertificate;
  photos: SiteSurveyPhoto[];
  createdBy?: { id: string; name: string };
  auditHistory?: Array<{ actorId: string; actorName: string; action: string; at: string; evidenceUrl?: string }>;
}
