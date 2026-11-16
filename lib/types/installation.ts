export type InstallationScreenType = "Outdoor Waterproof" | "Indoor" | "Standee Kiosk";
export type InstallationPixelPitch = "P2" | "P2.5" | "P3" | "P4" | "P5" | "P10";
export type InstallationServiceAccess = "Front Serviceable (Magnetic)" | "Rear Serviceable";
export type InstallationConnectivity = "4G SIM" | "Wi-Fi";
export type InstallationOperationalStatus = "Planned" | "Scheduled" | "In Progress" | "Commissioned" | "Handed Over";

export interface InstallationMedia {
  fileName: string;
  url: string;
  contentType: string;
  uploadedAt: string;
}

export interface ScreenInstallationRecord {
  id: string;
  screenUniqueId: string;
  bankClientName: string;
  branchName: string;
  installationLocation: string;
  contactPersonName: string;
  contactPersonDesignation: string;
  contactPersonMobile: string;
  googleMapsLink: string;
  screenType: InstallationScreenType;
  pixelPitch: InstallationPixelPitch;
  dimensionsHeight: string;
  dimensionsWidth: string;
  cabinetCount: number;
  totalModulesCount: number;
  smpsMakeModel: string;
  totalSmpsCount: number;
  loadMappingDetails: string;
  mainAcMcbRating: string;
  earthNeutralVoltage: string;
  sendingCardCloudPlayerModel: string;
  receivingCardsModel: string;
  receivingCardsCount: number;
  cloudTerminalIdIp: string;
  connectivityType: InstallationConnectivity;
  connectivityDetails: string;
  serviceAccessType: InstallationServiceAccess;
  mountingHeight: string;
  lockKeyLocation: string;
  ledModuleBatchLotNumber: string;
  onSiteSparesSummary: string;
  scheduledDate?: string;
  assignedEngineer?: string;
  operationalStatus?: InstallationOperationalStatus;
  dayViewPhoto?: InstallationMedia;
  nightViewPhoto?: InstallationMedia;
  wiringSmpsBoxPhoto?: InstallationMedia;
  signedHandoverCertificate?: InstallationMedia;
  createdBy?: { id: string; name: string };
  createdAt: string;
  updatedAt: string;
}

export type InstallationMediaField =
  | "dayViewPhoto"
  | "nightViewPhoto"
  | "wiringSmpsBoxPhoto"
  | "signedHandoverCertificate";

export const INSTALLATION_MEDIA_FIELDS: InstallationMediaField[] = [
  "dayViewPhoto",
  "nightViewPhoto",
  "wiringSmpsBoxPhoto",
  "signedHandoverCertificate",
];
